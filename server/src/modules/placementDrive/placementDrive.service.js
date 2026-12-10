import mongoose from "mongoose";
import PlacementDrive from "./placementDrive.model.js";
import {
  validateCreatePlacementDrivePayload,
  validateUpdatePlacementDrivePayload,
} from "./placementDrive.validation.js";
import tbl_company from "../company/company.model.js";
import tbl_company_recruiter from "../companyRecruiters/companyRecruiter.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_student from "../student/student.model.js";
import tbl_application from "../application/application.model.js";
import EligibilityRuleSet from "../eligibility/eligibilityRule.model.js";
import { evaluateEligibilityRuleSet } from "../eligibility/eligibilityRule.engine.js";
import { loadBatchStudentEligibilityContexts } from "../eligibility/eligibilityContext.service.js";
import { evaluateJobApplicationEligibility } from "../eligibility/eligibilityRule.service.js";
import { recordAuditLog } from "../audit/audit.service.js";
import {
  cancelPendingDriveReminders,
  dispatchDriveNotification,
} from "../notifications/notification.service.js";
import { buildIcsCalendar, zonedDateTimeToUtcDate } from "../../utils/calendarIcs.js";
import {
  doesJobMatchInstitute,
  resolveCanonicalStudentInstituteId,
  resolveCanonicalTpoInstituteId,
} from "../../utils/instituteScope.js";
import {
  COMPANY_MASTER_STATUS,
  JOB_LIFECYCLE_STATUS,
  PLACEMENT_DRIVE_MODES,
  PLACEMENT_DRIVE_STATUS,
  STATUS,
} from "../../utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";

const DRIVE_CREATOR_ROLES = new Set(["Admin", "College", "TPO"]);
const DRIVE_READER_ROLES = new Set(["Admin", "College", "TPO", "Student"]);
const ELIGIBLE_VIRTUAL_PARTICIPATION_STATUSES = new Set([
  "REGISTERED",
  "INVITED",
  "JOINED",
  "PARTICIPATED",
  "COMPLETED",
  "SHORTLISTED",
  "SELECTED",
]);
const CANDIDATE_OUTCOMES = new Set(["PENDING", "SELECTED", "REJECTED", "WITHDRAWN"]);
const ACTIVE_REGISTRATION_STATUSES = new Set([
  "REGISTERED",
  "JOINED",
  "PARTICIPATED",
  "COMPLETED",
  "SHORTLISTED",
  "SELECTED",
]);
const ATTENDANCE_STATUSES = new Set([
  "PRESENT",
  "ABSENT",
  "LATE",
  "EXCUSED",
  "PARTICIPATED",
]);
const ATTENDANCE_ALLOWED_DRIVE_STATUSES = new Set([
  PLACEMENT_DRIVE_STATUS.PUBLISHED,
  PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
  PLACEMENT_DRIVE_STATUS.COMPLETED,
]);
const ATTENDANCE_ELIGIBLE_REG_STATUSES = ACTIVE_REGISTRATION_STATUSES;
const STAGE_TYPES = new Set([
  "REGISTRATION",
  "SCREENING",
  "ASSESSMENT",
  "TECHNICAL_INTERVIEW",
  "HR_INTERVIEW",
  "GROUP_DISCUSSION",
  "DOCUMENT_VERIFICATION",
  "FINAL_SELECTION",
  "OFFER",
  "JOINING",
  "CUSTOM",
]);
const STAGE_OUTCOMES = new Set([
  "PENDING",
  "PASSED",
  "FAILED",
  "REJECTED",
  "SELECTED",
  "WITHDRAWN",
  "SKIPPED",
]);
const ATTENDED_STATUSES_FOR_STAGE = new Set(["PRESENT", "LATE", "PARTICIPATED"]);
const NON_LINKABLE_JOB_STATUSES = new Set([
  JOB_LIFECYCLE_STATUS.CLOSED,
  JOB_LIFECYCLE_STATUS.EXPIRED,
  JOB_LIFECYCLE_STATUS.CANCELLED,
  JOB_LIFECYCLE_STATUS.ARCHIVED,
]);
const LINK_LOCKED_DRIVE_STATUSES = new Set([
  PLACEMENT_DRIVE_STATUS.PUBLISHED,
  PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
  PLACEMENT_DRIVE_STATUS.COMPLETED,
  PLACEMENT_DRIVE_STATUS.CANCELLED,
  PLACEMENT_DRIVE_STATUS.ARCHIVED,
]);
const IMMUTABLE_DRIVE_STATUSES = new Set([
  PLACEMENT_DRIVE_STATUS.COMPLETED,
  PLACEMENT_DRIVE_STATUS.CANCELLED,
  PLACEMENT_DRIVE_STATUS.ARCHIVED,
]);

function canExecuteModelOp(model, methodName) {
  if (mongoose.connection.readyState === 1) return true;
  return model[methodName] !== mongoose.Model[methodName];
}

export function authorizePlacementDriveCreator(actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!DRIVE_CREATOR_ROLES.has(actor.role)) {
    throw new UnauthorizedError(`Role ${actor.role} is not authorized to manage placement drives`);
  }
}

async function resolveActorInstituteId(actor) {
  if (!actor || !actor.role) return null;
  if (actor.role === "College") {
    return actor.instituteId || actor.userId || null;
  }
  if (actor.role === "TPO") {
    if (actor.instituteId) return actor.instituteId;
    if (!canExecuteModelOp(tbl_tpo, "findById")) return null;
    const tpo = await tbl_tpo.findById(actor.userId).select("institute_id tpo_college_id").lean();
    return resolveCanonicalTpoInstituteId(tpo);
  }
  if (actor.role === "Student") {
    if (actor.instituteId) return actor.instituteId;
    if (!canExecuteModelOp(tbl_student, "findById")) return null;
    const stu = await tbl_student
      .findById(actor.userId)
      .select("institute_id college_id")
      .lean();
    return resolveCanonicalStudentInstituteId(stu);
  }
  if (actor.role === "Admin") {
    return actor.instituteId || null;
  }
  return null;
}

function companyBelongsToInstitute(company, instituteId) {
  if (!company || !instituteId) return false;
  const target = String(instituteId);
  if (company.institute_id && String(company.institute_id) === target) {
    return true;
  }
  if (
    Array.isArray(company.institute_ids) &&
    company.institute_ids.some((id) => String(id) === target)
  ) {
    return true;
  }
  const isUnscopedApprovedPlatformCompany =
    !company.institute_id &&
    (!Array.isArray(company.institute_ids) || company.institute_ids.length === 0) &&
    company.company_verified === "Approved";
  if (isUnscopedApprovedPlatformCompany) {
    return true;
  }
  return false;
}

function assertCompanyUsable(company) {
  if (!company || company.is_deleted === true) {
    throw new NotFoundError("Selected company does not exist");
  }
  if (company.lifecycle_status) {
    if (company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE) {
      throw new BadRequestError(
        `Selected company is ${company.lifecycle_status} and cannot be used for a drive`,
      );
    }
    return;
  }
  if (company.company_status === STATUS.DEACTIVE || company.company_status === "Inactive") {
    throw new BadRequestError("Selected company is inactive and cannot be used for a drive");
  }
}

function assertJobLinkable(job, companyId, resolvedInstituteId, requestedId = "") {
  if (!job || job.is_deleted === true) {
    throw new NotFoundError(
      requestedId ? `Selected job '${requestedId}' does not exist` : "Selected job does not exist",
    );
  }
  if (!doesJobMatchInstitute(job, resolvedInstituteId)) {
    throw new UnauthorizedError("Selected job does not belong to your institute");
  }
  if (job.job_company_id && String(job.job_company_id) !== String(companyId)) {
    throw new BadRequestError("Selected job does not belong to the selected company");
  }
  if (job.job_status === STATUS.DEACTIVE) {
    throw new BadRequestError("Selected job is inactive and cannot be linked to a drive");
  }
  if (job.lifecycle_status && NON_LINKABLE_JOB_STATUSES.has(job.lifecycle_status)) {
    throw new BadRequestError(
      `Selected job is ${job.lifecycle_status} and cannot be linked to a drive`,
    );
  }
}

async function validateCompanyAndJobReferences({
  companyId,
  jobIds = [],
  recruiterId = null,
  instituteId,
}) {
  const company = canExecuteModelOp(tbl_company, "findById")
    ? await tbl_company
        .findById(companyId)
        .select(
          "_id company_name display_name lifecycle_status company_status company_verified is_deleted institute_id institute_ids",
        )
        .lean()
    : null;

  assertCompanyUsable(company);

  let resolvedInstituteId = instituteId;
  if (resolvedInstituteId) {
    if (!companyBelongsToInstitute(company, resolvedInstituteId)) {
      throw new UnauthorizedError("Selected company does not belong to your institute");
    }
  } else {
    resolvedInstituteId =
      company.institute_id ||
      (Array.isArray(company.institute_ids) && company.institute_ids[0]) ||
      null;
    if (!resolvedInstituteId) {
      throw new BadRequestError("Institute ownership could not be determined for this drive");
    }
  }

  if (recruiterId && canExecuteModelOp(tbl_company_recruiter, "findById")) {
    const recruiter = await tbl_company_recruiter
      .findById(recruiterId)
      .select("_id company_id institute_id status is_deleted")
      .lean();
    if (!recruiter || recruiter.is_deleted === true) {
      throw new NotFoundError("Selected recruiter does not exist");
    }
    if (recruiter.status && recruiter.status !== "ACTIVE") {
      throw new BadRequestError(
        `Selected recruiter is ${recruiter.status} and cannot be linked to a drive`,
      );
    }
    if (String(recruiter.company_id) !== String(companyId)) {
      throw new BadRequestError("Selected recruiter does not belong to the selected company");
    }
    if (
      recruiter.institute_id &&
      String(recruiter.institute_id) !== String(resolvedInstituteId)
    ) {
      throw new UnauthorizedError("Selected recruiter does not belong to your institute");
    }
  }

  const uniqueJobIds = [...new Set((jobIds || []).filter(Boolean).map(String))];
  if (uniqueJobIds.length === 1) {
    const job = canExecuteModelOp(tbl_jobpost, "findById")
      ? await tbl_jobpost
          .findById(uniqueJobIds[0])
          .select(
            "_id job_title job_type job_work_mode job_company_id institute_id approved_colleges lifecycle_status job_status is_deleted",
          )
          .lean()
      : null;

    assertJobLinkable(job, companyId, resolvedInstituteId);
  } else if (uniqueJobIds.length > 1) {
    const jobs = canExecuteModelOp(tbl_jobpost, "find")
      ? await tbl_jobpost
          .find({ _id: { $in: uniqueJobIds } })
          .select(
            "_id job_title job_type job_work_mode job_company_id institute_id approved_colleges lifecycle_status job_status is_deleted",
          )
          .lean()
      : [];

    const byId = new Map(jobs.map((j) => [String(j._id), j]));
    for (const jId of uniqueJobIds) {
      const job = byId.get(jId);
      assertJobLinkable(job, companyId, resolvedInstituteId, jId);
    }
  }

  return resolvedInstituteId;
}

export function sanitizeDriveForStudent(drive, studentId = null) {
  if (!drive || typeof drive !== "object") return drive;
  const plain = typeof drive.toObject === "function" ? drive.toObject() : { ...drive };
  const regs = Array.isArray(plain.registrations) ? plain.registrations : [];
  const myReg = studentId
    ? regs.find((r) => String(r.student_id) === String(studentId)) || null
    : null;

  const {
    meeting_link: _ml,
    assessment_link: _al,
    joining_instructions: _ji,
    registrations: _regs,
    recruiter_id: _ri,
    created_by: _cb,
    updated_by: _ub,
    published_by: _pb,
    ...publicFields
  } = plain;

  const activeCount = regs.filter((r) => ACTIVE_REGISTRATION_STATUSES.has(r.status)).length;
  const deadlinePassed = isRegistrationDeadlinePassed(plain);
  const statusAccepting = [
    PLACEMENT_DRIVE_STATUS.PUBLISHED,
    PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
  ].includes(plain.status);
  const capacityAvailable =
    !plain.maximum_candidates || activeCount < plain.maximum_candidates;

  return {
    ...publicFields,
    registration_count: activeCount,
    registration_open: Boolean(statusAccepting && !deadlinePassed && capacityAvailable),
    registration_deadline_passed: deadlinePassed,
    my_registration: myReg
      ? {
          status: myReg.status,
          invitation_status:
            myReg.invitation_status || (myReg.status === "INVITED" ? "SENT" : ""),
          invited_at: myReg.invited_at || null,
          invitation_responded_at: myReg.invitation_responded_at || null,
          invitation_expires_at: myReg.invitation_expires_at || null,
          registered_at: myReg.registered_at || null,
          withdrawn_at: myReg.withdrawn_at || null,
          withdrawal_reason: myReg.withdrawal_reason || "",
          joined_at: myReg.joined_at || null,
          attendance_status: myReg.attendance_status || "",
          attendance_marked_at: myReg.attendance_marked_at || null,
          current_stage: myReg.current_stage || "",
          stage_outcome: myReg.stage_outcome || "PENDING",
          stage_history: Array.isArray(myReg.stage_history)
            ? myReg.stage_history.map((h) => ({
                stage_name: h.stage_name || "",
                stage_key: h.stage_key || "",
                previous_stage: h.previous_stage || "",
                outcome: h.outcome || "PENDING",
                timestamp: h.timestamp || null,
              }))
            : [],
          outcome: myReg.outcome || "PENDING",
          applied_job_ids: myReg.applied_job_ids || [],
        }
      : null,
    has_virtual_access: Boolean(
      myReg && ELIGIBLE_VIRTUAL_PARTICIPATION_STATUSES.has(myReg.status),
    ),
  };
}

function resolveDriveLinkedJobIds(drive) {
  const set = new Set();
  if (drive?.job_id) set.add(String(drive.job_id));
  if (Array.isArray(drive?.job_ids)) {
    for (const id of drive.job_ids) {
      if (id) set.add(String(id));
    }
  }
  return [...set];
}

export async function createPlacementDrive(payload, actor) {
  authorizePlacementDriveCreator(actor);

  let instituteId = await resolveActorInstituteId(actor);
  if (actor.role !== "Admin" && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope for authenticated user");
  }

  const validated = validateCreatePlacementDrivePayload(payload);
  instituteId = await validateCompanyAndJobReferences({
    companyId: validated.company_id,
    jobIds: validated.job_ids,
    recruiterId: validated.recruiter_id,
    instituteId,
  });

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  if (!actorObjectId) {
    throw new UnauthorizedError("Valid authenticated actor ID is required");
  }

  const docToCreate = {
    ...validated,
    institute_id: new mongoose.Types.ObjectId(instituteId),
    company_id: new mongoose.Types.ObjectId(validated.company_id),
    job_id: validated.job_id ? new mongoose.Types.ObjectId(validated.job_id) : null,
    job_ids: validated.job_ids.map((id) => new mongoose.Types.ObjectId(id)),
    recruiter_id: validated.recruiter_id
      ? new mongoose.Types.ObjectId(validated.recruiter_id)
      : null,
    status: PLACEMENT_DRIVE_STATUS.DRAFT,
    created_by: actorObjectId,
    created_by_role: actor.role,
    is_deleted: false,
  };

  let created;
  try {
    created = await PlacementDrive.create(docToCreate);
  } catch (err) {
    if (err?.code === 11000) {
      throw new ConflictError(
        "A placement drive with this drive_code already exists in your institute",
      );
    }
    throw err;
  }

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId,
    targetModel: "PlacementDrive",
    targetId: created?._id || docToCreate.company_id,
    companyId: docToCreate.company_id,
    instituteId: docToCreate.institute_id,
    action: "PLACEMENT_DRIVE_CREATED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: created?._id || null,
    newValues: {
      name: docToCreate.name,
      drive_code: docToCreate.drive_code,
      drive_type: docToCreate.drive_type,
      status: PLACEMENT_DRIVE_STATUS.DRAFT,
      company_id: String(docToCreate.company_id),
      job_id: docToCreate.job_id ? String(docToCreate.job_id) : null,
      job_ids: docToCreate.job_ids.map(String),
    },
  }).catch(() => {});

  return typeof created?.toObject === "function" ? created.toObject() : created;
}

export async function updatePlacementDrive(driveId, payload, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const existing = await PlacementDrive.findOne(filter).lean();
  if (!existing) {
    throw new NotFoundError("Placement drive not found");
  }
  if (IMMUTABLE_DRIVE_STATUSES.has(existing.status)) {
    throw new BadRequestError(`Placement drive in ${existing.status} state cannot be modified`);
  }

  const validated = validateUpdatePlacementDrivePayload(payload, existing);

  const prevJobIds = resolveDriveLinkedJobIds(existing).sort();
  const nextJobIds = [...new Set((validated.job_ids || []).filter(Boolean).map(String))].sort();
  const companyChanged = String(existing.company_id || "") !== String(validated.company_id || "");
  const jobChanged =
    String(existing.job_id || "") !== String(validated.job_id || "") ||
    prevJobIds.join(",") !== nextJobIds.join(",");
  const recruiterChanged =
    String(existing.recruiter_id || "") !== String(validated.recruiter_id || "");
  const linksChanged = companyChanged || jobChanged || recruiterChanged;

  if (linksChanged) {
    if (LINK_LOCKED_DRIVE_STATUSES.has(existing.status)) {
      throw new BadRequestError(
        `Cannot modify company or job links when drive is in ${existing.status} state`,
      );
    }
    if (Array.isArray(existing.registrations) && existing.registrations.length > 0) {
      throw new BadRequestError(
        "Cannot modify company or job links after students have registered or been invited",
      );
    }
  }

  await validateCompanyAndJobReferences({
    companyId: validated.company_id,
    jobIds: validated.job_ids,
    recruiterId: validated.recruiter_id,
    instituteId: existing.institute_id,
  });

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  const syncedCalendarEvents =
    Array.isArray(existing.calendar_events) && existing.calendar_events.length > 0
      ? buildCalendarEventsForDrive({ ...existing, ...validated }, actorObjectId)
      : undefined;

  let updated;
  try {
    updated = await PlacementDrive.findOneAndUpdate(
      filter,
      {
        $set: {
          ...validated,
          company_id: new mongoose.Types.ObjectId(validated.company_id),
          job_id: validated.job_id ? new mongoose.Types.ObjectId(validated.job_id) : null,
          job_ids: validated.job_ids.map((id) => new mongoose.Types.ObjectId(id)),
          recruiter_id: validated.recruiter_id
            ? new mongoose.Types.ObjectId(validated.recruiter_id)
            : null,
          ...(syncedCalendarEvents ? { calendar_events: syncedCalendarEvents } : {}),
          updated_by: actorObjectId,
        },
      },
      { new: true },
    ).lean();
  } catch (err) {
    if (err?.code === 11000) {
      throw new ConflictError(
        "A placement drive with this drive_code already exists in your institute",
      );
    }
    throw err;
  }

  const linkChanged =
    existing.meeting_link !== validated.meeting_link ||
    existing.assessment_link !== validated.assessment_link;

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || existing.created_by,
    targetModel: "PlacementDrive",
    targetId: existing._id,
    companyId: validated.company_id,
    instituteId: existing.institute_id,
    action: linksChanged
      ? "PLACEMENT_DRIVE_COMPANY_JOB_UPDATED"
      : linkChanged
        ? "PLACEMENT_DRIVE_VIRTUAL_LINK_UPDATED"
        : "PLACEMENT_DRIVE_UPDATED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: existing._id,
    previousValues: {
      name: existing.name,
      drive_type: existing.drive_type,
      mode: existing.mode,
      company_id: existing.company_id ? String(existing.company_id) : null,
      job_id: existing.job_id ? String(existing.job_id) : null,
      job_ids: prevJobIds,
      recruiter_id: existing.recruiter_id ? String(existing.recruiter_id) : null,
    },
    newValues: {
      name: validated.name,
      drive_type: validated.drive_type,
      mode: validated.mode,
      company_id: String(validated.company_id),
      job_id: validated.job_id ? String(validated.job_id) : null,
      job_ids: nextJobIds,
      recruiter_id: validated.recruiter_id ? String(validated.recruiter_id) : null,
    },
  }).catch(() => {});

  const scheduleChanged =
    String(existing.start_date || "") !== String(validated.start_date || "") ||
    String(existing.end_date || "") !== String(validated.end_date || "") ||
    existing.start_time !== validated.start_time ||
    existing.end_time !== validated.end_time;
  if (scheduleChanged && Array.isArray(existing.registrations) && existing.registrations.length > 0) {
    cancelPendingDriveReminders(existing._id, existing.institute_id).catch(() => {});
    dispatchDriveNotification({
      instituteId: existing.institute_id,
      driveId: existing._id,
      eventType: "DRIVE_RESCHEDULED",
      recipients: existing.registrations.map((r) => ({ userId: String(r.student_id), role: "Student" })),
      context: {
        driveName: validated.name,
        whenText: `${String(validated.start_date).slice(0, 10)} ${validated.start_time}`,
      },
      idempotencySuffix: new Date().toISOString(),
    }).catch(() => {});
  }

  return updated;
}

export async function publishPlacementDrive(driveId, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const existing = await PlacementDrive.findOne(filter).lean();
  if (!existing) {
    throw new NotFoundError("Placement drive not found");
  }
  if (
    ![PLACEMENT_DRIVE_STATUS.DRAFT, PLACEMENT_DRIVE_STATUS.SCHEDULED].includes(existing.status)
  ) {
    throw new BadRequestError(`Cannot publish drive from ${existing.status} state`);
  }

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  const now = new Date();

  const updated = await PlacementDrive.findOneAndUpdate(
    filter,
    {
      $set: {
        status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
        published_at: now,
        published_by: actorObjectId,
        updated_by: actorObjectId,
      },
    },
    { new: true },
  ).lean();

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || existing.created_by,
    targetModel: "PlacementDrive",
    targetId: existing._id,
    companyId: existing.company_id,
    instituteId: existing.institute_id,
    action: "PLACEMENT_DRIVE_PUBLISHED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: existing._id,
    previousValues: { status: existing.status },
    newValues: { status: PLACEMENT_DRIVE_STATUS.PUBLISHED },
  }).catch(() => {});

  if (Array.isArray(existing.registrations) && existing.registrations.length > 0) {
    dispatchDriveNotification({
      instituteId: existing.institute_id,
      driveId: existing._id,
      eventType: "DRIVE_PUBLISHED",
      recipients: existing.registrations.map((r) => ({ userId: String(r.student_id), role: "Student" })),
      context: { driveName: existing.name },
      idempotencySuffix: now.toISOString(),
    }).catch(() => {});
  }

  return updated;
}

export async function listPlacementDrives(actor, query = {}) {
  if (!actor || !actor.role || !DRIVE_READER_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to view placement drives");
  }

  const instituteId = await resolveActorInstituteId(actor);
  if (actor.role !== "Admin" && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  const filter = { is_deleted: { $ne: true } };
  if (instituteId) {
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }
  if (actor.role === "Student") {
    filter.status = {
      $in: [PLACEMENT_DRIVE_STATUS.PUBLISHED, PLACEMENT_DRIVE_STATUS.IN_PROGRESS],
    };
  } else if (query.status) {
    filter.status = String(query.status).trim().toUpperCase();
  }
  if (query.drive_type) {
    filter.drive_type = String(query.drive_type).trim().toUpperCase();
  }

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);

  if (!canExecuteModelOp(PlacementDrive, "find")) {
    return { drives: [], total: 0, page: safePage, limit: safeLimit };
  }

  const [rawDrives, total] = await Promise.all([
    (() => {
      let q = PlacementDrive.find(filter)
        .populate(
          "company_id",
          "company_name display_name industry company_website company_logo city state",
        )
        .populate(
          "job_id",
          "job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status resume_config resume_required",
        );
      if (typeof q?.populate === "function") {
        q = q.populate(
          "job_ids",
          "job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status resume_config resume_required",
        );
      }
      return q.sort({ createdAt: -1, _id: -1 }).skip((safePage - 1) * safeLimit).limit(safeLimit).lean();
    })(),
    canExecuteModelOp(PlacementDrive, "countDocuments")
      ? PlacementDrive.countDocuments(filter)
      : Promise.resolve(0),
  ]);

  let drives =
    actor.role === "Student"
      ? rawDrives.map((d) => sanitizeDriveForStudent(d, actor.userId))
      : rawDrives;

  if (actor.role === "Student" && drives.length > 0 && canExecuteModelOp(tbl_application, "find")) {
    const linkedJobIds = drives
      .map((d) => (typeof d.job_id === "object" ? d.job_id?._id : d.job_id))
      .filter(Boolean);
    if (linkedJobIds.length > 0) {
      const existingApps = await tbl_application
        .find({ student_id: actor.userId, job_id: { $in: linkedJobIds } })
        .select("_id job_id")
        .lean();
      const appByJobId = new Map(
        (existingApps || []).map((a) => [String(a.job_id), String(a._id)]),
      );
      drives = drives.map((d) => {
        const jid = typeof d.job_id === "object" ? d.job_id?._id : d.job_id;
        const appId = jid ? appByJobId.get(String(jid)) || null : null;
        return { ...d, has_applied: Boolean(appId), my_application_id: appId };
      });
    }
  }

  return { drives, total, page: safePage, limit: safeLimit };
}

export async function getPlacementDriveById(driveId, actor) {
  if (!actor || !actor.role || !DRIVE_READER_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to view placement drive");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }
  if (actor.role === "Student") {
    filter.status = {
      $in: [PLACEMENT_DRIVE_STATUS.PUBLISHED, PLACEMENT_DRIVE_STATUS.IN_PROGRESS],
    };
  }

  let driveQuery = PlacementDrive.findOne(filter)
    .populate("company_id", "company_name display_name industry company_website company_logo city state")
    .populate(
      "job_id",
      "job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status resume_config resume_required",
    );
  if (typeof driveQuery?.populate === "function") {
    driveQuery = driveQuery.populate(
      "job_ids",
      "job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status resume_config resume_required",
    );
  }
  const drive = await driveQuery.lean();

  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  return actor.role === "Student" ? sanitizeDriveForStudent(drive, actor.userId) : drive;
}

function isRegistrationDeadlinePassed(drive) {
  if (!drive?.registration_deadline) return false;
  const deadlineEnd = new Date(drive.registration_deadline);
  deadlineEnd.setUTCHours(23, 59, 59, 999);
  return Date.now() > deadlineEnd.getTime();
}

function buildAtomicCapacityFilter(maximumCandidates) {
  if (!maximumCandidates) return {};
  return {
    $expr: {
      $lt: [
        {
          $size: {
            $filter: {
              input: { $ifNull: ["$registrations", []] },
              as: "r",
              cond: { $in: ["$$r.status", [...ACTIVE_REGISTRATION_STATUSES]] },
            },
          },
        },
        maximumCandidates,
      ],
    },
  };
}

export async function registerForPlacementDrive(driveId, actor, payload = {}) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only authenticated students can register for placement drives");
  }
  const requestedStudentId = payload?.student_id || payload?.studentId;
  if (requestedStudentId && String(requestedStudentId) !== String(actor.userId)) {
    throw new UnauthorizedError("Students cannot register on behalf of another student");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  if (!instituteId) {
    throw new UnauthorizedError("Unable to resolve student institute");
  }

  const drive = await PlacementDrive.findOne({
    _id: new mongoose.Types.ObjectId(driveId),
    institute_id: new mongoose.Types.ObjectId(instituteId),
    is_deleted: { $ne: true },
  }).lean();

  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (
    ![PLACEMENT_DRIVE_STATUS.PUBLISHED, PLACEMENT_DRIVE_STATUS.IN_PROGRESS].includes(drive.status)
  ) {
    throw new BadRequestError("Registration is only open for published placement drives");
  }

  if (isRegistrationDeadlinePassed(drive)) {
    throw new BadRequestError("Registration deadline for this placement drive has passed");
  }

  const regs = Array.isArray(drive.registrations) ? drive.registrations : [];
  const activeCount = regs.filter((r) => ACTIVE_REGISTRATION_STATUSES.has(r.status)).length;
  const existingReg = regs.find((r) => String(r.student_id) === String(actor.userId));
  if (existingReg && !["INVITED", "WITHDRAWN"].includes(existingReg.status)) {
    throw new ConflictError("You are already registered for this placement drive");
  }
  if (drive.maximum_candidates && activeCount >= drive.maximum_candidates) {
    throw new BadRequestError("Placement drive has reached its maximum candidate capacity");
  }

  const linkedJobIds = resolveDriveLinkedJobIds(drive);
  const eligibleJobIds = [];
  if (linkedJobIds.length > 0) {
    for (const jId of linkedJobIds) {
      const eligibility = await evaluateJobApplicationEligibility(
        { _id: new mongoose.Types.ObjectId(jId), institute_id: drive.institute_id },
        actor.userId,
      );
      if (eligibility?.eligible) {
        eligibleJobIds.push(new mongoose.Types.ObjectId(jId));
      }
    }
    if (eligibleJobIds.length === 0) {
      throw new UnauthorizedError(
        "You do not meet the eligibility criteria for this placement drive",
      );
    }
  }

  const now = new Date();
  const studentObjId = new mongoose.Types.ObjectId(actor.userId);
  const capacityFilter = buildAtomicCapacityFilter(drive.maximum_candidates);
  let updated;

  if (existingReg && ["INVITED", "WITHDRAWN"].includes(existingReg.status)) {
    if (existingReg.status === "INVITED") {
      if (existingReg.invitation_status === "REVOKED") {
        throw new UnauthorizedError("This invitation has been revoked");
      }
      if (
        existingReg.invitation_status === "EXPIRED" ||
        (existingReg.invitation_expires_at &&
          Date.now() > new Date(existingReg.invitation_expires_at).getTime())
      ) {
        throw new BadRequestError("This invitation has expired");
      }
    }
    updated = await PlacementDrive.findOneAndUpdate(
      {
        _id: drive._id,
        institute_id: drive.institute_id,
        registrations: {
          $elemMatch: { student_id: studentObjId, status: existingReg.status },
        },
        ...capacityFilter,
      },
      {
        $set: {
          "registrations.$.status": "REGISTERED",
          "registrations.$.registered_at": now,
          "registrations.$.withdrawn_at": null,
          "registrations.$.withdrawal_reason": "",
          "registrations.$.outcome": "PENDING",
          "registrations.$.applied_job_ids": eligibleJobIds,
          ...(existingReg.status === "INVITED"
            ? {
                "registrations.$.invitation_status": "ACCEPTED",
                "registrations.$.invitation_responded_at": now,
              }
            : {}),
        },
      },
      { new: true },
    );
    if (!updated) {
      throw new BadRequestError("Placement drive has reached capacity or registration state changed");
    }
  } else {
    updated = await PlacementDrive.findOneAndUpdate(
      {
        _id: drive._id,
        institute_id: drive.institute_id,
        "registrations.student_id": { $ne: studentObjId },
        ...capacityFilter,
      },
      {
        $push: {
          registrations: {
            student_id: studentObjId,
            status: "REGISTERED",
            registered_at: now,
            withdrawn_at: null,
            withdrawal_reason: "",
            joined_at: null,
            current_stage: drive.recruitment_stages?.[0]?.name || "",
            outcome: "PENDING",
            applied_job_ids: eligibleJobIds,
          },
        },
      },
      { new: true },
    );
    if (!updated) {
      throw new BadRequestError("Placement drive has reached capacity or you are already registered");
    }
  }

  await recordAuditLog({
    actorId: studentObjId,
    actorRole: "Student",
    targetUserId: studentObjId,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_STUDENT_REGISTERED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    newValues: {
      student_id: String(actor.userId),
      drive_type: drive.drive_type,
      eligible_job_ids: eligibleJobIds.map(String),
    },
  }).catch(() => {});

  dispatchDriveNotification({
    instituteId: drive.institute_id,
    driveId: drive._id,
    eventType: "DRIVE_REGISTRATION_CONFIRMED",
    recipients: [{ userId: actor.userId, role: "Student" }],
    context: { driveName: drive.name },
    idempotencySuffix: now.toISOString(),
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    student_id: String(actor.userId),
    status: "REGISTERED",
    registered_at: now,
    applied_job_ids: eligibleJobIds.map(String),
  };
}

export async function getVirtualDriveAccess(driveId, actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot invite students when drive is in ${drive.status} state`);
  }
  if (drive.mode === PLACEMENT_DRIVE_MODES.PHYSICAL) {
    throw new BadRequestError("Virtual participation is not enabled for a PHYSICAL drive");
  }

  if (actor.role === "Student") {
    if (
      ![PLACEMENT_DRIVE_STATUS.PUBLISHED, PLACEMENT_DRIVE_STATUS.IN_PROGRESS].includes(drive.status)
    ) {
      throw new UnauthorizedError("Virtual drive access is not available before publication");
    }
    const regs = Array.isArray(drive.registrations) ? drive.registrations : [];
    const myReg = regs.find((r) => String(r.student_id) === String(actor.userId));
    if (!myReg || !ELIGIBLE_VIRTUAL_PARTICIPATION_STATUSES.has(myReg.status)) {
      throw new UnauthorizedError(
        "Registration or invitation is required to access virtual drive links",
      );
    }
    const linkedJobIds = resolveDriveLinkedJobIds(drive);
    if (linkedJobIds.length > 0) {
      let anyEligible = false;
      for (const jId of linkedJobIds) {
        const eligibility = await evaluateJobApplicationEligibility(
          { _id: new mongoose.Types.ObjectId(jId), institute_id: drive.institute_id },
          actor.userId,
        );
        if (eligibility?.eligible) {
          anyEligible = true;
          break;
        }
      }
      if (!anyEligible) {
        throw new UnauthorizedError(
          "You do not meet the eligibility criteria for this virtual drive",
        );
      }
    }

    return {
      drive_id: String(drive._id),
      name: drive.name,
      drive_type: drive.drive_type,
      mode: drive.mode,
      virtual_platform: drive.virtual_platform || "",
      meeting_link: drive.meeting_link || "",
      assessment_link: drive.assessment_link || "",
      joining_instructions: drive.joining_instructions || "",
      start_date: drive.start_date,
      end_date: drive.end_date,
      start_time: drive.start_time,
      end_time: drive.end_time,
      timezone: drive.timezone,
      participation_status: myReg.status,
    };
  }

  return {
    drive_id: String(drive._id),
    name: drive.name,
    drive_type: drive.drive_type,
    mode: drive.mode,
    virtual_platform: drive.virtual_platform || "",
    meeting_link: drive.meeting_link || "",
    assessment_link: drive.assessment_link || "",
    joining_instructions: drive.joining_instructions || "",
    start_date: drive.start_date,
    end_date: drive.end_date,
    start_time: drive.start_time,
    end_time: drive.end_time,
    timezone: drive.timezone,
  };
}

export async function recordVirtualParticipation(driveId, actor) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only authenticated students can join a virtual drive");
  }
  const access = await getVirtualDriveAccess(driveId, actor);
  const now = new Date();

  await PlacementDrive.findOneAndUpdate(
    {
      _id: new mongoose.Types.ObjectId(driveId),
      "registrations.student_id": new mongoose.Types.ObjectId(actor.userId),
    },
    {
      $set: {
        "registrations.$.status": "JOINED",
        "registrations.$.joined_at": now,
        "registrations.$.attendance_status": "PARTICIPATED",
        "registrations.$.attendance_marked_at": now,
      },
    },
    { new: true },
  );

  await recordAuditLog({
    actorId: new mongoose.Types.ObjectId(actor.userId),
    actorRole: "Student",
    targetUserId: new mongoose.Types.ObjectId(actor.userId),
    targetModel: "PlacementDrive",
    targetId: new mongoose.Types.ObjectId(driveId),
    instituteId: await resolveActorInstituteId(actor),
    action: "PLACEMENT_DRIVE_VIRTUAL_JOINED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: new mongoose.Types.ObjectId(driveId),
    newValues: { participation_status: "JOINED" },
  }).catch(() => {});

  return {
    ...access,
    participation_status: "JOINED",
    joined_at: now,
  };
}

/**
 * S5-05 — Computes the institute-scoped eligible candidate pool for a Placement Drive
 * using the canonical S4 eligibility engine across all linked jobs.
 */
export async function getDriveCandidatePool(driveId, actor, query = {}) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot invite students when drive is in ${drive.status} state`);
  }

  const linkedJobIds = resolveDriveLinkedJobIds(drive);
  const [studentContexts, ruleSets] = await Promise.all([
    loadBatchStudentEligibilityContexts({ instituteId: drive.institute_id }),
    linkedJobIds.length > 0 && canExecuteModelOp(EligibilityRuleSet, "find")
      ? EligibilityRuleSet.find({
          job_id: { $in: linkedJobIds.map((id) => new mongoose.Types.ObjectId(id)) },
          active: true,
        }).lean()
      : Promise.resolve([]),
  ]);

  const ruleSetByJobId = new Map((ruleSets || []).map((rs) => [String(rs.job_id), rs]));
  const regByStudentId = new Map(
    (drive.registrations || []).map((r) => [String(r.student_id), r]),
  );

  const now = new Date();
  let pool = studentContexts.map((ctx) => {
    const eligibleJobIds = [];
    if (linkedJobIds.length === 0) {
      // No job linked yet -> drive has no job-specific eligibility filter
    } else {
      for (const jId of linkedJobIds) {
        const rs = ruleSetByJobId.get(jId) || null;
        const evalRes = evaluateEligibilityRuleSet(rs, ctx, { now });
        if (evalRes.eligible) {
          eligibleJobIds.push(jId);
        }
      }
    }
    const eligible = linkedJobIds.length === 0 ? true : eligibleJobIds.length > 0;
    const reg = regByStudentId.get(String(ctx.studentId)) || null;

    return {
      student_id: String(ctx.studentId),
      department: ctx.department?.name || null,
      course: ctx.course?.name || null,
      batch: ctx.batch?.value || null,
      eligible,
      eligible_job_ids: eligibleJobIds,
      registration_status: reg?.status || "NOT_REGISTERED",
      invitation_status: reg?.invitation_status || (reg?.status === "INVITED" ? "SENT" : ""),
      attendance_status: reg?.attendance_status || "",
      attendance_marked_at: reg?.attendance_marked_at || null,
      current_stage: reg?.current_stage || "",
      outcome: reg?.outcome || "PENDING",
      registered_at: reg?.registered_at || null,
      invited_at: reg?.invited_at || null,
    };
  });

  if (query.eligible === "true" || query.eligible === true) {
    pool = pool.filter((c) => c.eligible);
  } else if (query.eligible === "false" || query.eligible === false) {
    pool = pool.filter((c) => !c.eligible);
  }
  if (query.registration_status) {
    const targetReg = String(query.registration_status).trim().toUpperCase();
    pool = pool.filter((c) => c.registration_status === targetReg);
  }
  if (query.invitation_status) {
    const targetInv = String(query.invitation_status).trim().toUpperCase();
    pool = pool.filter((c) => c.invitation_status === targetInv);
  }
  if (query.attendance_status) {
    const targetAtt = String(query.attendance_status).trim().toUpperCase();
    pool = pool.filter((c) => c.attendance_status === targetAtt);
  }
  if (query.outcome) {
    const targetOutcome = String(query.outcome).trim().toUpperCase();
    pool = pool.filter((c) => c.outcome === targetOutcome);
  }
  if (query.stage) {
    const targetStage = String(query.stage).trim().toLowerCase();
    pool = pool.filter((c) => String(c.current_stage || "").toLowerCase() === targetStage);
  }

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);
  const total = pool.length;
  const startIdx = (safePage - 1) * safeLimit;

  return {
    drive_id: String(drive._id),
    drive_type: drive.drive_type,
    linked_job_ids: linkedJobIds,
    total,
    eligible_count: pool.filter((c) => c.eligible).length,
    page: safePage,
    limit: safeLimit,
    candidates: pool.slice(startIdx, startIdx + safeLimit),
  };
}

/**
 * S5-05 — Invites eligible institute students to a Placement Drive (blocks ineligible
 * or cross-institute students, prevents duplicate invitations, respects capacity).
 */
export async function inviteStudentsToDrive(driveId, studentIds = [], actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    throw new BadRequestError("studentIds array is required");
  }

  const uniqueStudentIds = [...new Set(studentIds.map(String))];
  for (const sId of uniqueStudentIds) {
    if (!mongoose.Types.ObjectId.isValid(sId)) {
      throw new BadRequestError(`Invalid student ID: '${sId}'`);
    }
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot invite students when drive is in ${drive.status} state`);
  }

  const students = canExecuteModelOp(tbl_student, "find")
    ? await tbl_student
        .find({
          _id: { $in: uniqueStudentIds.map((id) => new mongoose.Types.ObjectId(id)) },
          institute_id: drive.institute_id,
          is_deleted: { $ne: true },
        })
        .select("_id institute_id")
        .lean()
    : [];

  if (students.length !== uniqueStudentIds.length) {
    throw new UnauthorizedError("One or more students do not exist or belong to another institute");
  }

  const linkedJobIds = resolveDriveLinkedJobIds(drive);
  const existingRegs = new Map(
    (drive.registrations || []).map((r) => [String(r.student_id), r]),
  );

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  const now = new Date();
  const toInvite = [];

  for (const sId of uniqueStudentIds) {
    if (existingRegs.has(sId)) continue; // Prevent duplicate invitation/registration

    const eligibleJobIds = [];
    if (linkedJobIds.length > 0) {
      for (const jId of linkedJobIds) {
        const eligibility = await evaluateJobApplicationEligibility(
          { _id: new mongoose.Types.ObjectId(jId), institute_id: drive.institute_id },
          sId,
        );
        if (eligibility?.eligible) {
          eligibleJobIds.push(new mongoose.Types.ObjectId(jId));
        }
      }
      if (eligibleJobIds.length === 0) {
        throw new UnauthorizedError(
          `Student '${sId}' is not eligible and cannot be invited to this drive`,
        );
      }
    }

    toInvite.push({
      student_id: new mongoose.Types.ObjectId(sId),
      status: "INVITED",
      invited_at: now,
      invited_by: actorObjectId,
      invitation_status: "SENT",
      invitation_expires_at: drive.registration_deadline || null,
      registered_at: null,
      joined_at: null,
      current_stage: drive.recruitment_stages?.[0]?.name || "",
      outcome: "PENDING",
      applied_job_ids: eligibleJobIds,
    });
  }

  if (
    drive.maximum_candidates &&
    (drive.registrations?.length || 0) + toInvite.length > drive.maximum_candidates
  ) {
    throw new BadRequestError("Inviting these students would exceed maximum drive capacity");
  }

  if (toInvite.length > 0) {
    await PlacementDrive.findOneAndUpdate(
      { _id: drive._id, institute_id: drive.institute_id },
      { $push: { registrations: { $each: toInvite } } },
      { new: true },
    );

    await recordAuditLog({
      actorId: actorObjectId,
      actorRole: actor.role,
      targetUserId: actorObjectId || drive.created_by,
      targetModel: "PlacementDrive",
      targetId: drive._id,
      companyId: drive.company_id,
      instituteId: drive.institute_id,
      action: "PLACEMENT_DRIVE_STUDENTS_INVITED",
      relatedEntityType: "PlacementDrive",
      relatedEntityId: drive._id,
      newValues: { invited_student_ids: toInvite.map((x) => String(x.student_id)) },
    }).catch(() => {});

    dispatchDriveNotification({
      instituteId: drive.institute_id,
      driveId: drive._id,
      eventType: "DRIVE_INVITATION_SENT",
      recipients: toInvite.map((x) => ({ userId: String(x.student_id), role: "Student" })),
      context: { driveName: drive.name },
      idempotencySuffix: now.toISOString(),
    }).catch(() => {});
  }

  return {
    drive_id: String(drive._id),
    invited_count: toInvite.length,
    skipped_existing_count: uniqueStudentIds.length - toInvite.length,
  };
}

/**
 * S5-05 — Updates an individual candidate's recruitment stage/outcome within a Placement Drive.
 */
export async function updateDriveCandidateStage(
  driveId,
  studentId,
  {
    stage = null,
    stage_id = null,
    outcome = null,
    stage_outcome = null,
    reason = "",
    override = false,
  } = {},
  actor,
) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }

  let normalizedOutcome = null;
  if (outcome !== null && outcome !== undefined && String(outcome).trim() !== "") {
    normalizedOutcome = String(outcome).trim().toUpperCase();
    if (!CANDIDATE_OUTCOMES.has(normalizedOutcome)) {
      throw new BadRequestError(
        `outcome must be one of: ${[...CANDIDATE_OUTCOMES].join(", ")}`,
      );
    }
  }
  let normalizedStageOutcome = null;
  if (
    stage_outcome !== null &&
    stage_outcome !== undefined &&
    String(stage_outcome).trim() !== ""
  ) {
    normalizedStageOutcome = String(stage_outcome).trim().toUpperCase();
    if (!STAGE_OUTCOMES.has(normalizedStageOutcome)) {
      throw new BadRequestError(
        `stage_outcome must be one of: ${[...STAGE_OUTCOMES].join(", ")}`,
      );
    }
  }
  const cleanStage = typeof stage === "string" ? stage.trim() : null;
  if (!cleanStage && !stage_id && !normalizedOutcome && !normalizedStageOutcome) {
    throw new BadRequestError("stage, stage_id, or outcome is required");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = {
    _id: new mongoose.Types.ObjectId(driveId),
    "registrations.student_id": new mongoose.Types.ObjectId(studentId),
    is_deleted: { $ne: true },
  };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const existingDrive = canExecuteModelOp(PlacementDrive, "findOne")
    ? await PlacementDrive.findOne(filter).lean()
    : null;
  const existingReg = existingDrive?.registrations?.find(
    (r) => String(r.student_id) === String(studentId),
  );

  if (existingReg) {
    if (
      (existingReg.outcome === "REJECTED" || existingReg.status === "WITHDRAWN") &&
      !override
    ) {
      throw new BadRequestError(
        `Candidate is ${existingReg.outcome === "REJECTED" ? "REJECTED" : "WITHDRAWN"} and cannot progress without explicit override`,
      );
    }
  }

  let matchedStage = null;
  const configuredStages = Array.isArray(existingDrive?.recruitment_stages)
    ? existingDrive.recruitment_stages
    : [];

  if ((cleanStage || stage_id) && configuredStages.length > 0) {
    matchedStage = configuredStages.find((s) => {
      if (stage_id && s.stage_id && String(s.stage_id) === String(stage_id)) return true;
      if (cleanStage && String(s.name).toLowerCase() === cleanStage.toLowerCase()) return true;
      if (cleanStage && s.key && String(s.key).toLowerCase() === cleanStage.toLowerCase()) return true;
      return false;
    });
    if (!matchedStage) {
      throw new BadRequestError("Target recruitment stage is not configured for this drive");
    }
    if (matchedStage.active === false) {
      throw new BadRequestError(`Recruitment stage '${matchedStage.name}' is inactive`);
    }
    if (
      matchedStage.requires_attendance &&
      existingReg &&
      !ATTENDED_STATUSES_FOR_STAGE.has(existingReg.attendance_status)
    ) {
      throw new BadRequestError(
        `Attendance (PRESENT/LATE/PARTICIPATED) is required before advancing to '${matchedStage.name}'`,
      );
    }
  }

  const resolvedStageName = matchedStage ? matchedStage.name : cleanStage;
  const setFields = {};
  if (resolvedStageName !== null && resolvedStageName !== undefined) {
    setFields["registrations.$.current_stage"] = resolvedStageName;
  }
  if (matchedStage?.stage_id) {
    setFields["registrations.$.current_stage_id"] = matchedStage.stage_id;
  }
  if (normalizedStageOutcome) {
    setFields["registrations.$.stage_outcome"] = normalizedStageOutcome;
    if (["SELECTED", "REJECTED", "WITHDRAWN"].includes(normalizedStageOutcome) && !normalizedOutcome) {
      normalizedOutcome = normalizedStageOutcome;
    } else if (normalizedStageOutcome === "FAILED" && !normalizedOutcome) {
      normalizedOutcome = "REJECTED";
    }
  }
  if (normalizedOutcome) {
    setFields["registrations.$.outcome"] = normalizedOutcome;
    if (!normalizedStageOutcome && STAGE_OUTCOMES.has(normalizedOutcome)) {
      setFields["registrations.$.stage_outcome"] = normalizedOutcome;
    }
    if (["SELECTED", "REJECTED", "WITHDRAWN"].includes(normalizedOutcome)) {
      setFields["registrations.$.status"] = normalizedOutcome;
    }
  }

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  const now = new Date();
  const cleanReason = typeof reason === "string" ? reason.trim().slice(0, 500) : "";

  const updatePayload = {
    $set: setFields,
    $push: {
      "registrations.$.stage_history": {
        stage_id: matchedStage?.stage_id || existingReg?.current_stage_id || null,
        stage_name: resolvedStageName || existingReg?.current_stage || "",
        stage_key: matchedStage?.key || "",
        previous_stage: existingReg?.current_stage || "",
        outcome: normalizedStageOutcome || normalizedOutcome || "PENDING",
        actor_id: actorObjectId,
        actor_role: actor.role,
        reason: cleanReason,
        timestamp: now,
      },
    },
  };

  const updated = await PlacementDrive.findOneAndUpdate(filter, updatePayload, { new: true });

  if (!updated) {
    throw new NotFoundError("Candidate registration not found for this placement drive");
  }

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: new mongoose.Types.ObjectId(studentId),
    targetModel: "PlacementDrive",
    targetId: updated._id,
    companyId: updated.company_id,
    instituteId: updated.institute_id,
    action: "PLACEMENT_DRIVE_CANDIDATE_STAGE_UPDATED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: updated._id,
    previousValues: {
      current_stage: existingReg?.current_stage || "",
      outcome: existingReg?.outcome || "PENDING",
    },
    newValues: {
      student_id: String(studentId),
      ...(resolvedStageName !== null ? { current_stage: resolvedStageName } : {}),
      ...(normalizedOutcome ? { outcome: normalizedOutcome } : {}),
      ...(normalizedStageOutcome ? { stage_outcome: normalizedStageOutcome } : {}),
    },
  }).catch(() => {});

  const stageNotifEvent =
    normalizedOutcome === "SELECTED"
      ? "DRIVE_CANDIDATE_SELECTED"
      : normalizedOutcome === "REJECTED"
        ? "DRIVE_CANDIDATE_REJECTED"
        : "DRIVE_STAGE_UPDATED";
  dispatchDriveNotification({
    instituteId: updated.institute_id,
    driveId: updated._id,
    eventType: stageNotifEvent,
    recipients: [{ userId: String(studentId), role: "Student" }],
    context: { driveName: updated.name || "Placement Drive", stageName: resolvedStageName || "" },
    idempotencySuffix: now.toISOString(),
  }).catch(() => {});

  return {
    drive_id: String(updated._id),
    student_id: String(studentId),
    ...(resolvedStageName !== null ? { current_stage: resolvedStageName } : {}),
    ...(normalizedOutcome ? { outcome: normalizedOutcome } : {}),
    ...(normalizedStageOutcome ? { stage_outcome: normalizedStageOutcome } : {}),
  };
}

export async function listLinkableJobsForCompany(companyId, actor, query = {}) {
  authorizePlacementDriveCreator(actor);
  if (!companyId || !mongoose.Types.ObjectId.isValid(companyId)) {
    throw new BadRequestError("Valid companyId is required");
  }

  let instituteId = await resolveActorInstituteId(actor);
  if (actor.role !== "Admin" && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  const company = canExecuteModelOp(tbl_company, "findById")
    ? await tbl_company
        .findById(companyId)
        .select(
          "_id company_name display_name industry lifecycle_status company_status is_deleted institute_id institute_ids",
        )
        .lean()
    : null;

  assertCompanyUsable(company);
  if (instituteId) {
    if (!companyBelongsToInstitute(company, instituteId)) {
      throw new UnauthorizedError("Selected company does not belong to your institute");
    }
  } else {
    instituteId =
      company.institute_id ||
      (Array.isArray(company.institute_ids) && company.institute_ids[0]) ||
      null;
  }

  const filter = {
    job_company_id: new mongoose.Types.ObjectId(companyId),
    is_deleted: { $ne: true },
    job_status: { $ne: STATUS.DEACTIVE },
    lifecycle_status: { $nin: [...NON_LINKABLE_JOB_STATUSES] },
  };
  if (instituteId) {
    const instObjId = new mongoose.Types.ObjectId(instituteId);
    filter.$or = [{ institute_id: instObjId }, { approved_colleges: instObjId }];
  }
  if (query.job_type) {
    filter.job_type = String(query.job_type).trim();
  }
  if (query.q && String(query.q).trim()) {
    const escaped = String(query.q).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.job_title = { $regex: escaped, $options: "i" };
  }

  const jobs = canExecuteModelOp(tbl_jobpost, "find")
    ? await tbl_jobpost
        .find(filter)
        .select(
          "_id job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status job_company_id institute_id approved_colleges resume_config resume_required",
        )
        .sort({ createdAt: -1, _id: -1 })
        .limit(100)
        .lean()
    : [];

  return {
    company: {
      _id: company._id,
      company_name: company.company_name,
      display_name: company.display_name,
      industry: company.industry || "",
      lifecycle_status: company.lifecycle_status || "Active",
    },
    jobs: jobs.filter((j) => !instituteId || doesJobMatchInstitute(j, instituteId)),
  };
}

export async function withdrawFromPlacementDrive(driveId, actor, payload = {}) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only authenticated students can withdraw drive registrations");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  if (!instituteId) {
    throw new UnauthorizedError("Unable to resolve student institute");
  }

  const drive = await PlacementDrive.findOne({
    _id: new mongoose.Types.ObjectId(driveId),
    institute_id: new mongoose.Types.ObjectId(instituteId),
    is_deleted: { $ne: true },
  }).lean();

  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (drive.status !== PLACEMENT_DRIVE_STATUS.PUBLISHED) {
    throw new BadRequestError(
      `Cannot withdraw registration when drive is in ${drive.status} state`,
    );
  }
  if (isRegistrationDeadlinePassed(drive)) {
    throw new BadRequestError("Cannot withdraw after the registration deadline has passed");
  }

  const regs = Array.isArray(drive.registrations) ? drive.registrations : [];
  const myReg = regs.find((r) => String(r.student_id) === String(actor.userId));
  if (!myReg || myReg.status !== "REGISTERED") {
    throw new BadRequestError(
      myReg
        ? `Cannot withdraw from registration in ${myReg.status} state`
        : "You are not registered for this placement drive",
    );
  }

  const reason =
    typeof payload?.reason === "string"
      ? payload.reason.trim().slice(0, 500)
      : typeof payload?.withdrawal_reason === "string"
        ? payload.withdrawal_reason.trim().slice(0, 500)
        : "";
  const now = new Date();
  const studentObjId = new mongoose.Types.ObjectId(actor.userId);

  const updated = await PlacementDrive.findOneAndUpdate(
    {
      _id: drive._id,
      institute_id: drive.institute_id,
      registrations: { $elemMatch: { student_id: studentObjId, status: "REGISTERED" } },
    },
    {
      $set: {
        "registrations.$.status": "WITHDRAWN",
        "registrations.$.withdrawn_at": now,
        "registrations.$.withdrawal_reason": reason,
        "registrations.$.outcome": "WITHDRAWN",
      },
    },
    { new: true },
  );

  if (!updated) {
    throw new BadRequestError("Unable to withdraw registration in current state");
  }

  await recordAuditLog({
    actorId: studentObjId,
    actorRole: "Student",
    targetUserId: studentObjId,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_STUDENT_WITHDRAWN",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    previousValues: { status: "REGISTERED" },
    newValues: { status: "WITHDRAWN", withdrawal_reason: reason },
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    student_id: String(actor.userId),
    status: "WITHDRAWN",
    withdrawn_at: now,
    withdrawal_reason: reason,
  };
}

export async function getStudentDriveRegistration(driveId, actor) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only authenticated students can view their drive registration");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  if (!instituteId) {
    throw new UnauthorizedError("Unable to resolve student institute");
  }

  const drive = await PlacementDrive.findOne({
    _id: new mongoose.Types.ObjectId(driveId),
    institute_id: new mongoose.Types.ObjectId(instituteId),
    is_deleted: { $ne: true },
    status: {
      $in: [
        PLACEMENT_DRIVE_STATUS.PUBLISHED,
        PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
        PLACEMENT_DRIVE_STATUS.COMPLETED,
      ],
    },
  }).lean();

  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }

  const regs = Array.isArray(drive.registrations) ? drive.registrations : [];
  const activeCount = regs.filter((r) => ACTIVE_REGISTRATION_STATUSES.has(r.status)).length;
  const myReg = regs.find((r) => String(r.student_id) === String(actor.userId)) || null;
  const deadlinePassed = isRegistrationDeadlinePassed(drive);
  const statusAccepting = [
    PLACEMENT_DRIVE_STATUS.PUBLISHED,
    PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
  ].includes(drive.status);
  const capacityRemaining = drive.maximum_candidates
    ? Math.max(drive.maximum_candidates - activeCount, 0)
    : null;

  return {
    drive_id: String(drive._id),
    student_id: String(actor.userId),
    drive_status: drive.status,
    registration_deadline: drive.registration_deadline || null,
    registration_deadline_passed: deadlinePassed,
    registration_open: Boolean(
      statusAccepting &&
        !deadlinePassed &&
        (capacityRemaining === null || capacityRemaining > 0),
    ),
    capacity_remaining: capacityRemaining,
    registration: myReg
      ? {
          status: myReg.status,
          registered_at: myReg.registered_at || null,
          withdrawn_at: myReg.withdrawn_at || null,
          withdrawal_reason: myReg.withdrawal_reason || "",
          joined_at: myReg.joined_at || null,
          attendance_status: myReg.attendance_status || "",
          attendance_marked_at: myReg.attendance_marked_at || null,
          current_stage: myReg.current_stage || "",
          stage_outcome: myReg.stage_outcome || "PENDING",
          stage_history: Array.isArray(myReg.stage_history)
            ? myReg.stage_history.map((h) => ({
                stage_name: h.stage_name || "",
                stage_key: h.stage_key || "",
                previous_stage: h.previous_stage || "",
                outcome: h.outcome || "PENDING",
                timestamp: h.timestamp || null,
              }))
            : [],
          outcome: myReg.outcome || "PENDING",
          applied_job_ids: (myReg.applied_job_ids || []).map(String),
        }
      : null,
  };
}

export async function listStudentDriveRegistrations(actor, query = {}) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only authenticated students can view their drive registrations");
  }

  const instituteId = await resolveActorInstituteId(actor);
  if (!instituteId) {
    throw new UnauthorizedError("Unable to resolve student institute");
  }

  const studentObjId = new mongoose.Types.ObjectId(actor.userId);
  const filter = {
    institute_id: new mongoose.Types.ObjectId(instituteId),
    is_deleted: { $ne: true },
    "registrations.student_id": studentObjId,
  };
  if (query.drive_type) {
    filter.drive_type = String(query.drive_type).trim().toUpperCase();
  }

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);

  if (!canExecuteModelOp(PlacementDrive, "find")) {
    return { registrations: [], total: 0, page: safePage, limit: safeLimit };
  }

  let q = PlacementDrive.find(filter)
    .populate(
      "company_id",
      "company_name display_name industry company_website company_logo city state",
    )
    .populate(
      "job_id",
      "job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status",
    );
  if (typeof q?.populate === "function") {
    q = q.populate(
      "job_ids",
      "job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status",
    );
  }

  const rawDrives = await q.sort({ start_date: -1, _id: -1 }).lean();
  const statusFilter = query.status ? String(query.status).trim().toUpperCase() : null;

  const items = rawDrives
    .map((d) => sanitizeDriveForStudent(d, actor.userId))
    .filter((d) => {
      if (!d.my_registration) return false;
      if (statusFilter && d.my_registration.status !== statusFilter) return false;
      return true;
    });

  const total = items.length;
  const paged = items.slice((safePage - 1) * safeLimit, safePage * safeLimit);

  return {
    registrations: paged,
    total,
    page: safePage,
    limit: safeLimit,
  };
}

export async function bulkInviteStudentsToDrive(driveId, studentIds = [], actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!Array.isArray(studentIds) || studentIds.length === 0) {
    throw new BadRequestError("studentIds array is required");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot invite students when drive is in ${drive.status} state`);
  }

  const uniqueInput = [...new Set(studentIds.map(String))];
  const validObjectIds = [];
  const skipped = {
    invalid: [],
    unauthorized: [],
    already_invited: [],
    ineligible: [],
    capacity_exceeded: [],
  };

  for (const rawId of uniqueInput) {
    if (!mongoose.Types.ObjectId.isValid(rawId)) {
      skipped.invalid.push(rawId);
    } else {
      validObjectIds.push(rawId);
    }
  }

  const students =
    validObjectIds.length > 0 && canExecuteModelOp(tbl_student, "find")
      ? await tbl_student
          .find({
            _id: { $in: validObjectIds.map((id) => new mongoose.Types.ObjectId(id)) },
            institute_id: drive.institute_id,
            is_deleted: { $ne: true },
          })
          .select("_id institute_id")
          .lean()
      : [];
  const authorizedSet = new Set(students.map((s) => String(s._id)));

  const existingRegs = new Map(
    (drive.registrations || []).map((r) => [String(r.student_id), r]),
  );
  const linkedJobIds = resolveDriveLinkedJobIds(drive);
  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  const now = new Date();
  const toInvite = [];

  for (const sId of validObjectIds) {
    if (!authorizedSet.has(sId)) {
      skipped.unauthorized.push(sId);
      continue;
    }
    const existing = existingRegs.get(sId);
    if (existing && existing.invitation_status !== "REVOKED") {
      skipped.already_invited.push(sId);
      continue;
    }

    const eligibleJobIds = [];
    if (linkedJobIds.length > 0) {
      for (const jId of linkedJobIds) {
        const eligibility = await evaluateJobApplicationEligibility(
          { _id: new mongoose.Types.ObjectId(jId), institute_id: drive.institute_id },
          sId,
        );
        if (eligibility?.eligible) {
          eligibleJobIds.push(new mongoose.Types.ObjectId(jId));
        }
      }
      if (eligibleJobIds.length === 0) {
        skipped.ineligible.push(sId);
        continue;
      }
    }

    if (
      drive.maximum_candidates &&
      (drive.registrations?.length || 0) + toInvite.length >= drive.maximum_candidates
    ) {
      skipped.capacity_exceeded.push(sId);
      continue;
    }

    toInvite.push({
      student_id: new mongoose.Types.ObjectId(sId),
      status: "INVITED",
      invited_at: now,
      invited_by: actorObjectId,
      invitation_status: "SENT",
      invitation_expires_at: drive.registration_deadline || null,
      registered_at: null,
      joined_at: null,
      current_stage: drive.recruitment_stages?.[0]?.name || "",
      outcome: "PENDING",
      applied_job_ids: eligibleJobIds,
    });
  }

  if (toInvite.length > 0) {
    await PlacementDrive.findOneAndUpdate(
      { _id: drive._id, institute_id: drive.institute_id },
      { $push: { registrations: { $each: toInvite } } },
      { new: true },
    );

    await recordAuditLog({
      actorId: actorObjectId,
      actorRole: actor.role,
      targetUserId: actorObjectId || drive.created_by,
      targetModel: "PlacementDrive",
      targetId: drive._id,
      companyId: drive.company_id,
      instituteId: drive.institute_id,
      action: "PLACEMENT_DRIVE_BULK_INVITED",
      relatedEntityType: "PlacementDrive",
      relatedEntityId: drive._id,
      newValues: {
        requested: uniqueInput.length,
        invited_count: toInvite.length,
        ineligible_count: skipped.ineligible.length,
        already_invited_count: skipped.already_invited.length,
        unauthorized_count: skipped.unauthorized.length,
      },
    }).catch(() => {});
  }

  return {
    drive_id: String(drive._id),
    requested: uniqueInput.length,
    invited_count: toInvite.length,
    already_invited_count: skipped.already_invited.length,
    ineligible_count: skipped.ineligible.length,
    unauthorized_count: skipped.unauthorized.length,
    invalid_count: skipped.invalid.length,
    capacity_exceeded_count: skipped.capacity_exceeded.length,
    invited_student_ids: toInvite.map((r) => String(r.student_id)),
    skipped,
  };
}

export async function listDriveInvitations(driveId, actor, query = {}) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }

  const invStatusFilter = query.invitation_status
    ? String(query.invitation_status).trim().toUpperCase()
    : null;

  let invitations = (drive.registrations || [])
    .filter((r) => r.invited_at || r.invitation_status || r.status === "INVITED")
    .map((r) => ({
      student_id: String(r.student_id),
      invitation_status: r.invitation_status || (r.status === "INVITED" ? "SENT" : "ACCEPTED"),
      registration_status: r.status,
      invited_at: r.invited_at || null,
      invitation_responded_at: r.invitation_responded_at || null,
      invitation_expires_at: r.invitation_expires_at || null,
      invitation_resent_at: r.invitation_resent_at || null,
      invitation_revoked_at: r.invitation_revoked_at || null,
      applied_job_ids: (r.applied_job_ids || []).map(String),
    }));

  if (invStatusFilter) {
    invitations = invitations.filter((i) => i.invitation_status === invStatusFilter);
  }

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);
  const total = invitations.length;

  return {
    drive_id: String(drive._id),
    total,
    page: safePage,
    limit: safeLimit,
    invitations: invitations.slice((safePage - 1) * safeLimit, safePage * safeLimit),
  };
}

export async function resendDriveInvitation(driveId, studentId, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot resend invitation when drive is in ${drive.status} state`);
  }

  const existing = (drive.registrations || []).find(
    (r) => String(r.student_id) === String(studentId),
  );
  if (!existing || existing.status !== "INVITED") {
    throw new BadRequestError("No active pending invitation found for this student");
  }
  if (existing.invitation_status === "REVOKED") {
    throw new BadRequestError("Cannot resend a revoked invitation");
  }

  const linkedJobIds = resolveDriveLinkedJobIds(drive);
  if (linkedJobIds.length > 0) {
    let anyEligible = false;
    for (const jId of linkedJobIds) {
      const eligibility = await evaluateJobApplicationEligibility(
        { _id: new mongoose.Types.ObjectId(jId), institute_id: drive.institute_id },
        studentId,
      );
      if (eligibility?.eligible) {
        anyEligible = true;
        break;
      }
    }
    if (!anyEligible) {
      throw new UnauthorizedError("Student is no longer eligible for this drive");
    }
  }

  const now = new Date();
  const studentObjId = new mongoose.Types.ObjectId(studentId);
  await PlacementDrive.findOneAndUpdate(
    {
      _id: drive._id,
      institute_id: drive.institute_id,
      registrations: { $elemMatch: { student_id: studentObjId, status: "INVITED" } },
    },
    {
      $set: {
        "registrations.$.invitation_status": "SENT",
        "registrations.$.invitation_resent_at": now,
      },
    },
    { new: true },
  );

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: studentObjId,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_INVITATION_RESENT",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    newValues: { student_id: String(studentId), invitation_resent_at: now },
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    student_id: String(studentId),
    invitation_status: "SENT",
    invitation_resent_at: now,
  };
}

export async function revokeDriveInvitation(driveId, studentId, actor, payload = {}) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");

  const existing = (drive.registrations || []).find(
    (r) => String(r.student_id) === String(studentId),
  );
  if (!existing || existing.status !== "INVITED") {
    throw new BadRequestError("Only pending invitations can be revoked");
  }
  if (existing.invitation_status === "REVOKED") {
    throw new ConflictError("Invitation is already revoked");
  }

  const now = new Date();
  const reason =
    typeof payload?.reason === "string" ? payload.reason.trim().slice(0, 500) : "";
  const studentObjId = new mongoose.Types.ObjectId(studentId);

  await PlacementDrive.findOneAndUpdate(
    {
      _id: drive._id,
      institute_id: drive.institute_id,
      registrations: { $elemMatch: { student_id: studentObjId, status: "INVITED" } },
    },
    {
      $set: {
        "registrations.$.invitation_status": "REVOKED",
        "registrations.$.invitation_revoked_at": now,
        "registrations.$.invitation_revoke_reason": reason,
      },
    },
    { new: true },
  );

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: studentObjId,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_INVITATION_REVOKED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    previousValues: { invitation_status: existing.invitation_status || "SENT" },
    newValues: { invitation_status: "REVOKED", reason },
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    student_id: String(studentId),
    invitation_status: "REVOKED",
    invitation_revoked_at: now,
  };
}

export async function listStudentDriveInvitations(actor, query = {}) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only authenticated students can view their drive invitations");
  }

  const instituteId = await resolveActorInstituteId(actor);
  if (!instituteId) {
    throw new UnauthorizedError("Unable to resolve student institute");
  }

  const studentObjId = new mongoose.Types.ObjectId(actor.userId);
  const filter = {
    institute_id: new mongoose.Types.ObjectId(instituteId),
    is_deleted: { $ne: true },
    status: {
      $in: [
        PLACEMENT_DRIVE_STATUS.PUBLISHED,
        PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
        PLACEMENT_DRIVE_STATUS.SCHEDULED,
      ],
    },
    registrations: {
      $elemMatch: {
        student_id: studentObjId,
        $or: [{ status: "INVITED" }, { invited_at: { $ne: null } }],
      },
    },
  };

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);

  if (!canExecuteModelOp(PlacementDrive, "find")) {
    return { invitations: [], total: 0, page: safePage, limit: safeLimit };
  }

  let q = PlacementDrive.find(filter)
    .populate(
      "company_id",
      "company_name display_name industry company_website company_logo city state",
    )
    .populate(
      "job_id",
      "job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status",
    );
  if (typeof q?.populate === "function") {
    q = q.populate(
      "job_ids",
      "job_title job_type job_work_mode job_location job_salary stipend_amount stipend_frequency internship_duration lifecycle_status",
    );
  }

  const rawDrives = await q.sort({ start_date: -1, _id: -1 }).lean();
  const invStatusFilter = query.invitation_status
    ? String(query.invitation_status).trim().toUpperCase()
    : null;

  const items = rawDrives
    .map((d) => sanitizeDriveForStudent(d, actor.userId))
    .filter((d) => {
      if (!d.my_registration) return false;
      const hasInvite =
        d.my_registration.status === "INVITED" ||
        Boolean(d.my_registration.invited_at) ||
        Boolean(d.my_registration.invitation_status);
      if (!hasInvite) return false;
      if (invStatusFilter && d.my_registration.invitation_status !== invStatusFilter) return false;
      return true;
    });

  const total = items.length;
  return {
    invitations: items.slice((safePage - 1) * safeLimit, safePage * safeLimit),
    total,
    page: safePage,
    limit: safeLimit,
  };
}

export async function respondToDriveInvitation(driveId, action, actor, payload = {}) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only authenticated students can respond to invitations");
  }
  const normalizedAction = String(action || "").trim().toUpperCase();
  if (!["ACCEPT", "DECLINE"].includes(normalizedAction)) {
    throw new BadRequestError("Action must be ACCEPT or DECLINE");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  if (normalizedAction === "ACCEPT") {
    const registration = await registerForPlacementDrive(driveId, actor, payload);
    return {
      ...registration,
      invitation_status: "ACCEPTED",
    };
  }

  const instituteId = await resolveActorInstituteId(actor);
  if (!instituteId) {
    throw new UnauthorizedError("Unable to resolve student institute");
  }

  const drive = await PlacementDrive.findOne({
    _id: new mongoose.Types.ObjectId(driveId),
    institute_id: new mongoose.Types.ObjectId(instituteId),
    is_deleted: { $ne: true },
  }).lean();

  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }

  const myReg = (drive.registrations || []).find(
    (r) => String(r.student_id) === String(actor.userId),
  );
  if (!myReg || myReg.status !== "INVITED") {
    throw new BadRequestError("No active pending invitation found to decline");
  }
  if (myReg.invitation_status === "REVOKED") {
    throw new UnauthorizedError("This invitation has been revoked");
  }
  if (myReg.invitation_status === "DECLINED") {
    throw new ConflictError("Invitation has already been declined");
  }

  const now = new Date();
  const studentObjId = new mongoose.Types.ObjectId(actor.userId);
  await PlacementDrive.findOneAndUpdate(
    {
      _id: drive._id,
      institute_id: drive.institute_id,
      registrations: { $elemMatch: { student_id: studentObjId, status: "INVITED" } },
    },
    {
      $set: {
        "registrations.$.invitation_status": "DECLINED",
        "registrations.$.invitation_responded_at": now,
      },
    },
    { new: true },
  );

  await recordAuditLog({
    actorId: studentObjId,
    actorRole: "Student",
    targetUserId: studentObjId,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_INVITATION_DECLINED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    previousValues: { invitation_status: myReg.invitation_status || "SENT" },
    newValues: { invitation_status: "DECLINED", invitation_responded_at: now },
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    student_id: String(actor.userId),
    invitation_status: "DECLINED",
    invitation_responded_at: now,
  };
}

function normalizeAttendanceStatus(raw) {
  const normalized = String(raw || "").trim().toUpperCase();
  if (!ATTENDANCE_STATUSES.has(normalized)) {
    throw new BadRequestError(
      `attendance_status must be one of: ${[...ATTENDANCE_STATUSES].join(", ")}`,
    );
  }
  return normalized;
}

export async function markDriveAttendance(driveId, studentId, payload = {}, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }

  const attendanceStatus = normalizeAttendanceStatus(payload.attendance_status || payload.status);
  const notes = typeof payload.notes === "string" ? payload.notes.trim().slice(0, 500) : "";

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (!ATTENDANCE_ALLOWED_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(
      `Attendance cannot be marked when drive is in ${drive.status} state`,
    );
  }

  const regs = Array.isArray(drive.registrations) ? drive.registrations : [];
  const reg = regs.find((r) => String(r.student_id) === String(studentId));
  if (!reg) {
    throw new BadRequestError("Student is not registered for this placement drive");
  }
  if (!ATTENDANCE_ELIGIBLE_REG_STATUSES.has(reg.status)) {
    throw new BadRequestError(
      `Cannot mark attendance for registration in ${reg.status} state`,
    );
  }
  if (reg.attendance_status) {
    throw new ConflictError(
      "Attendance is already recorded for this student; use PATCH to correct it",
    );
  }

  const now = new Date();
  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  const studentObjId = new mongoose.Types.ObjectId(studentId);

  const updated = await PlacementDrive.findOneAndUpdate(
    {
      _id: drive._id,
      institute_id: drive.institute_id,
      registrations: {
        $elemMatch: {
          student_id: studentObjId,
          status: { $in: [...ATTENDANCE_ELIGIBLE_REG_STATUSES] },
          $or: [{ attendance_status: "" }, { attendance_status: { $exists: false } }, { attendance_status: null }],
        },
      },
    },
    {
      $set: {
        "registrations.$.attendance_status": attendanceStatus,
        "registrations.$.attendance_marked_at": now,
        "registrations.$.attendance_marked_by": actorObjectId,
        "registrations.$.attendance_notes": notes,
        "registrations.$.attendance_updated_at": now,
      },
    },
    { new: true },
  );

  if (!updated) {
    throw new ConflictError("Attendance could not be marked (already recorded or state changed)");
  }

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: studentObjId,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_ATTENDANCE_MARKED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    newValues: {
      student_id: String(studentId),
      attendance_status: attendanceStatus,
      attendance_marked_at: now,
    },
  }).catch(() => {});

  dispatchDriveNotification({
    instituteId: drive.institute_id,
    driveId: drive._id,
    eventType: "DRIVE_ATTENDANCE_MARKED",
    recipients: [{ userId: String(studentId), role: "Student" }],
    context: { driveName: drive.name, attendanceStatus },
    idempotencySuffix: now.toISOString(),
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    student_id: String(studentId),
    attendance_status: attendanceStatus,
    attendance_marked_at: now,
    attendance_notes: notes,
  };
}

export async function updateDriveAttendance(driveId, studentId, payload = {}, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }

  const attendanceStatus = normalizeAttendanceStatus(payload.attendance_status || payload.status);
  const reason =
    typeof payload.reason === "string"
      ? payload.reason.trim().slice(0, 500)
      : typeof payload.correction_reason === "string"
        ? payload.correction_reason.trim().slice(0, 500)
        : "";
  const notes = typeof payload.notes === "string" ? payload.notes.trim().slice(0, 500) : "";

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (!ATTENDANCE_ALLOWED_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(
      `Attendance cannot be corrected when drive is in ${drive.status} state`,
    );
  }

  const regs = Array.isArray(drive.registrations) ? drive.registrations : [];
  const reg = regs.find((r) => String(r.student_id) === String(studentId));
  if (!reg || !ATTENDANCE_ELIGIBLE_REG_STATUSES.has(reg.status)) {
    throw new BadRequestError("No eligible drive registration found for this student");
  }
  if (reg.attendance_status && reg.attendance_status !== attendanceStatus && !reason) {
    throw new BadRequestError("Correction reason is required when changing recorded attendance");
  }

  const now = new Date();
  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  const studentObjId = new mongoose.Types.ObjectId(studentId);
  const prevStatus = reg.attendance_status || "";

  const setFields = {
    "registrations.$.attendance_status": attendanceStatus,
    "registrations.$.attendance_updated_at": now,
    "registrations.$.attendance_marked_by": actorObjectId,
  };
  if (!reg.attendance_marked_at) {
    setFields["registrations.$.attendance_marked_at"] = now;
  }
  if (reason) {
    setFields["registrations.$.attendance_correction_reason"] = reason;
  }
  if (notes) {
    setFields["registrations.$.attendance_notes"] = notes;
  }

  await PlacementDrive.findOneAndUpdate(
    {
      _id: drive._id,
      institute_id: drive.institute_id,
      "registrations.student_id": studentObjId,
    },
    { $set: setFields },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: studentObjId,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_ATTENDANCE_CORRECTED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    previousValues: { attendance_status: prevStatus },
    newValues: { attendance_status: attendanceStatus, reason },
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    student_id: String(studentId),
    previous_status: prevStatus,
    attendance_status: attendanceStatus,
    attendance_updated_at: now,
    attendance_correction_reason: reason,
  };
}

export async function bulkMarkDriveAttendance(driveId, entries = [], actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    throw new BadRequestError("entries array is required");
  }
  if (entries.length > 500) {
    throw new BadRequestError("Bulk attendance supports up to 500 entries per request");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }
  if (!ATTENDANCE_ALLOWED_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(
      `Attendance cannot be marked when drive is in ${drive.status} state`,
    );
  }

  const regByStudent = new Map(
    (drive.registrations || []).map((r) => [String(r.student_id), r]),
  );
  const seen = new Set();
  const validToMark = [];
  const skipped = {
    invalid_student: [],
    invalid_status: [],
    duplicate_in_request: [],
    not_registered: [],
    already_marked: [],
  };

  for (const item of entries) {
    const sId = String(item?.studentId || item?.student_id || "").trim();
    if (!sId || !mongoose.Types.ObjectId.isValid(sId)) {
      skipped.invalid_student.push(sId || "");
      continue;
    }
    if (seen.has(sId)) {
      skipped.duplicate_in_request.push(sId);
      continue;
    }
    seen.add(sId);

    const status = String(item?.attendance_status || item?.status || "").trim().toUpperCase();
    if (!ATTENDANCE_STATUSES.has(status)) {
      skipped.invalid_status.push(sId);
      continue;
    }

    const reg = regByStudent.get(sId);
    if (!reg || !ATTENDANCE_ELIGIBLE_REG_STATUSES.has(reg.status)) {
      skipped.not_registered.push(sId);
      continue;
    }
    if (reg.attendance_status) {
      skipped.already_marked.push(sId);
      continue;
    }

    validToMark.push({
      student_id: sId,
      attendance_status: status,
      notes: typeof item?.notes === "string" ? item.notes.trim().slice(0, 500) : "",
    });
  }

  const now = new Date();
  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  if (validToMark.length > 0 && canExecuteModelOp(PlacementDrive, "bulkWrite")) {
    const ops = validToMark.map((entry) => ({
      updateOne: {
        filter: {
          _id: drive._id,
          institute_id: drive.institute_id,
          registrations: {
            $elemMatch: {
              student_id: new mongoose.Types.ObjectId(entry.student_id),
              status: { $in: [...ATTENDANCE_ELIGIBLE_REG_STATUSES] },
              $or: [
                { attendance_status: "" },
                { attendance_status: { $exists: false } },
                { attendance_status: null },
              ],
            },
          },
        },
        update: {
          $set: {
            "registrations.$.attendance_status": entry.attendance_status,
            "registrations.$.attendance_marked_at": now,
            "registrations.$.attendance_marked_by": actorObjectId,
            "registrations.$.attendance_notes": entry.notes,
            "registrations.$.attendance_updated_at": now,
          },
        },
      },
    }));
    await PlacementDrive.bulkWrite(ops);

    await recordAuditLog({
      actorId: actorObjectId,
      actorRole: actor.role,
      targetUserId: actorObjectId || drive.created_by,
      targetModel: "PlacementDrive",
      targetId: drive._id,
      companyId: drive.company_id,
      instituteId: drive.institute_id,
      action: "PLACEMENT_DRIVE_BULK_ATTENDANCE_MARKED",
      relatedEntityType: "PlacementDrive",
      relatedEntityId: drive._id,
      newValues: {
        requested: entries.length,
        marked_count: validToMark.length,
      },
    }).catch(() => {});
  }

  return {
    drive_id: String(drive._id),
    requested: entries.length,
    marked_count: validToMark.length,
    marked_student_ids: validToMark.map((v) => v.student_id),
    already_marked_count: skipped.already_marked.length,
    not_registered_count: skipped.not_registered.length,
    invalid_status_count: skipped.invalid_status.length,
    invalid_student_count: skipped.invalid_student.length,
    duplicate_in_request_count: skipped.duplicate_in_request.length,
    skipped,
  };
}

export async function listDriveAttendance(driveId, actor, query = {}) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }

  const eligibleRegs = (drive.registrations || []).filter((r) =>
    ATTENDANCE_ELIGIBLE_REG_STATUSES.has(r.status),
  );

  const summary = {
    total_registered: eligibleRegs.length,
    present_count: 0,
    absent_count: 0,
    late_count: 0,
    excused_count: 0,
    participated_count: 0,
    unmarked_count: 0,
    participation_percentage: 0,
  };

  for (const r of eligibleRegs) {
    if (r.attendance_status === "PRESENT") summary.present_count += 1;
    else if (r.attendance_status === "ABSENT") summary.absent_count += 1;
    else if (r.attendance_status === "LATE") summary.late_count += 1;
    else if (r.attendance_status === "EXCUSED") summary.excused_count += 1;
    else if (r.attendance_status === "PARTICIPATED") summary.participated_count += 1;
    else summary.unmarked_count += 1;
  }

  const attendedTotal =
    summary.present_count + summary.late_count + summary.participated_count;
  summary.participation_percentage =
    summary.total_registered > 0
      ? Math.round((attendedTotal / summary.total_registered) * 100)
      : 0;

  const statusFilter = query.attendance_status
    ? String(query.attendance_status).trim().toUpperCase()
    : null;
  let records = eligibleRegs.map((r) => ({
    student_id: String(r.student_id),
    registration_status: r.status,
    attendance_status: r.attendance_status || "",
    attendance_marked_at: r.attendance_marked_at || null,
    attendance_notes: r.attendance_notes || "",
    attendance_correction_reason: r.attendance_correction_reason || "",
  }));

  if (statusFilter) {
    records =
      statusFilter === "UNMARKED"
        ? records.filter((r) => !r.attendance_status)
        : records.filter((r) => r.attendance_status === statusFilter);
  }

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);

  return {
    drive_id: String(drive._id),
    summary,
    total: records.length,
    page: safePage,
    limit: safeLimit,
    attendance: records.slice((safePage - 1) * safeLimit, safePage * safeLimit),
  };
}

export async function getStudentDriveAttendance(driveId, studentId, actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }

  if (actor.role === "Student" && String(actor.userId) !== String(studentId)) {
    throw new UnauthorizedError("Students can only view their own attendance record");
  }
  if (actor.role !== "Student" && !DRIVE_CREATOR_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to view drive attendance");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }

  const reg = (drive.registrations || []).find(
    (r) => String(r.student_id) === String(studentId),
  );
  if (!reg) {
    throw new NotFoundError("No registration or attendance record found for this student");
  }

  return {
    drive_id: String(drive._id),
    student_id: String(studentId),
    registration_status: reg.status,
    attendance_status: reg.attendance_status || "",
    attendance_marked_at: reg.attendance_marked_at || null,
    attendance_notes: actor.role === "Student" ? "" : reg.attendance_notes || "",
  };
}

function normalizeStageKey(name, rawKey = "") {
  const src = typeof rawKey === "string" && rawKey.trim() ? rawKey : name;
  return String(src || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function normalizeStageType(rawType) {
  if (!rawType) return "CUSTOM";
  const t = String(rawType).trim().toUpperCase();
  if (!STAGE_TYPES.has(t)) {
    throw new BadRequestError(`Stage type must be one of: ${[...STAGE_TYPES].join(", ")}`);
  }
  return t;
}

export async function getDriveStages(driveId, actor) {
  if (!actor || !actor.role || !DRIVE_READER_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to view placement drive stages");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }
  if (actor.role === "Student") {
    filter.status = {
      $in: [PLACEMENT_DRIVE_STATUS.PUBLISHED, PLACEMENT_DRIVE_STATUS.IN_PROGRESS],
    };
  }

  const drive = await PlacementDrive.findOne(filter).select("_id recruitment_stages").lean();
  if (!drive) {
    throw new NotFoundError("Placement drive not found");
  }

  let stages = [...(drive.recruitment_stages || [])].sort(
    (a, b) => (a.order || 0) - (b.order || 0),
  );
  if (actor.role === "Student") {
    stages = stages.filter((s) => s.active !== false);
  }

  return { drive_id: String(drive._id), stages };
}

export async function addDriveStage(driveId, payload = {}, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (!name || name.length > 100) {
    throw new BadRequestError("Stage name must be between 1 and 100 characters");
  }
  const key = normalizeStageKey(name, payload.key);
  if (!key) {
    throw new BadRequestError("Valid stage key is required");
  }
  const type = normalizeStageType(payload.type);

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot configure stages when drive is in ${drive.status} state`);
  }

  const existingStages = Array.isArray(drive.recruitment_stages)
    ? [...drive.recruitment_stages]
    : [];
  if (
    existingStages.some(
      (s) =>
        normalizeStageKey(s.name, s.key) === key ||
        String(s.name).toLowerCase() === name.toLowerCase(),
    )
  ) {
    throw new ConflictError(`Recruitment stage '${name}' already exists in this drive`);
  }

  const order =
    Number.isInteger(Number(payload.order)) && Number(payload.order) >= 1
      ? Number(payload.order)
      : existingStages.length + 1;

  const newStage = {
    stage_id: new mongoose.Types.ObjectId(),
    name,
    key,
    order,
    type,
    active: payload.active !== undefined ? Boolean(payload.active) : true,
    required: Boolean(payload.required),
    requires_attendance: Boolean(payload.requires_attendance),
  };

  const nextStages = [...existingStages, newStage]
    .sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((s, idx) => ({ ...s, order: idx + 1 }));

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  await PlacementDrive.findOneAndUpdate(
    filter,
    { $set: { recruitment_stages: nextStages, updated_by: actorObjectId } },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || drive.created_by,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_STAGE_CREATED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    newValues: { stage: newStage },
  }).catch(() => {});

  return { drive_id: String(drive._id), stage: newStage, stages: nextStages };
}

export async function updateDriveStage(driveId, stageId, payload = {}, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!stageId || !mongoose.Types.ObjectId.isValid(stageId)) {
    throw new BadRequestError("Invalid stage ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot update stages when drive is in ${drive.status} state`);
  }

  const stages = Array.isArray(drive.recruitment_stages) ? [...drive.recruitment_stages] : [];
  const idx = stages.findIndex((s) => String(s.stage_id) === String(stageId));
  if (idx === -1) {
    throw new NotFoundError("Recruitment stage not found in this drive");
  }

  const prev = stages[idx];
  const nextName =
    payload.name !== undefined ? String(payload.name || "").trim() : prev.name;
  if (!nextName || nextName.length > 100) {
    throw new BadRequestError("Stage name must be between 1 and 100 characters");
  }
  const nextType = payload.type !== undefined ? normalizeStageType(payload.type) : prev.type;

  const updatedStage = {
    ...prev,
    name: nextName,
    type: nextType,
    active: payload.active !== undefined ? Boolean(payload.active) : prev.active,
    required: payload.required !== undefined ? Boolean(payload.required) : prev.required,
    requires_attendance:
      payload.requires_attendance !== undefined
        ? Boolean(payload.requires_attendance)
        : prev.requires_attendance,
  };
  stages[idx] = updatedStage;

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  await PlacementDrive.findOneAndUpdate(
    filter,
    { $set: { recruitment_stages: stages, updated_by: actorObjectId } },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || drive.created_by,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_STAGE_UPDATED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    previousValues: { stage: prev },
    newValues: { stage: updatedStage },
  }).catch(() => {});

  return { drive_id: String(drive._id), stage: updatedStage, stages };
}

export async function reorderDriveStages(driveId, orderedStageIds = [], actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!Array.isArray(orderedStageIds) || orderedStageIds.length === 0) {
    throw new BadRequestError("stageIds array is required");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot reorder stages when drive is in ${drive.status} state`);
  }

  const stages = Array.isArray(drive.recruitment_stages) ? drive.recruitment_stages : [];
  const byId = new Map(stages.map((s) => [String(s.stage_id), s]));
  const uniqueIds = [...new Set(orderedStageIds.map(String))];
  if (uniqueIds.length !== stages.length || uniqueIds.some((id) => !byId.has(id))) {
    throw new BadRequestError(
      "stageIds must be an exact permutation of the drive's configured stages",
    );
  }

  const reordered = uniqueIds.map((id, idx) => ({ ...byId.get(id), order: idx + 1 }));
  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  await PlacementDrive.findOneAndUpdate(
    filter,
    { $set: { recruitment_stages: reordered, updated_by: actorObjectId } },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || drive.created_by,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_STAGES_REORDERED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    newValues: { ordered_stage_ids: uniqueIds },
  }).catch(() => {});

  return { drive_id: String(drive._id), stages: reordered };
}

export async function deleteDriveStage(driveId, stageId, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!stageId || !mongoose.Types.ObjectId.isValid(stageId)) {
    throw new BadRequestError("Invalid stage ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");
  if (IMMUTABLE_DRIVE_STATUSES.has(drive.status)) {
    throw new BadRequestError(`Cannot remove stages when drive is in ${drive.status} state`);
  }

  const stages = Array.isArray(drive.recruitment_stages) ? [...drive.recruitment_stages] : [];
  const target = stages.find((s) => String(s.stage_id) === String(stageId));
  if (!target) {
    throw new NotFoundError("Recruitment stage not found in this drive");
  }

  const isReferenced = (drive.registrations || []).some(
    (r) =>
      String(r.current_stage_id || "") === String(stageId) ||
      String(r.current_stage || "").toLowerCase() === String(target.name).toLowerCase() ||
      (Array.isArray(r.stage_history) &&
        r.stage_history.some((h) => String(h.stage_id || "") === String(stageId))),
  );

  let nextStages;
  let actionType;
  if (isReferenced) {
    nextStages = stages.map((s) =>
      String(s.stage_id) === String(stageId) ? { ...s, active: false } : s,
    );
    actionType = "DEACTIVATED";
  } else {
    nextStages = stages
      .filter((s) => String(s.stage_id) !== String(stageId))
      .map((s, idx) => ({ ...s, order: idx + 1 }));
    actionType = "REMOVED";
  }

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  await PlacementDrive.findOneAndUpdate(
    filter,
    { $set: { recruitment_stages: nextStages, updated_by: actorObjectId } },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || drive.created_by,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action:
      actionType === "DEACTIVATED"
        ? "PLACEMENT_DRIVE_STAGE_DEACTIVATED"
        : "PLACEMENT_DRIVE_STAGE_DELETED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    previousValues: { stage: target },
  }).catch(() => {});

  return { drive_id: String(drive._id), action: actionType, stages: nextStages };
}

export async function getCandidateStageHistory(driveId, studentId, actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }
  if (actor.role === "Student" && String(actor.userId) !== String(studentId)) {
    throw new UnauthorizedError("Students can only view their own stage history");
  }
  if (actor.role !== "Student" && !DRIVE_CREATOR_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to view candidate stage history");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");

  const reg = (drive.registrations || []).find(
    (r) => String(r.student_id) === String(studentId),
  );
  if (!reg) {
    throw new NotFoundError("Candidate registration not found for this drive");
  }

  const history = Array.isArray(reg.stage_history) ? reg.stage_history : [];
  return {
    drive_id: String(drive._id),
    student_id: String(studentId),
    current_stage: reg.current_stage || "",
    stage_outcome: reg.stage_outcome || "PENDING",
    outcome: reg.outcome || "PENDING",
    history:
      actor.role === "Student"
        ? history.map((h) => ({
            stage_name: h.stage_name || "",
            stage_key: h.stage_key || "",
            previous_stage: h.previous_stage || "",
            outcome: h.outcome || "PENDING",
            timestamp: h.timestamp || null,
          }))
        : history,
  };
}

function buildDriveLocationText(drive) {
  if (drive.mode === PLACEMENT_DRIVE_MODES.VIRTUAL) {
    return drive.virtual_platform ? `Online (${drive.virtual_platform})` : "Online / Virtual";
  }
  const parts = [drive.location?.venue, drive.location?.address, drive.location?.city, drive.location?.state]
    .filter(Boolean)
    .map((s) => String(s).trim());
  return parts.join(", ") || drive.mode || "";
}

function buildCalendarEventsForDrive(drive, actorObjectId = null) {
  const existingMap = new Map(
    (Array.isArray(drive.calendar_events) ? drive.calendar_events : []).map((ev) => [
      String(ev.event_key || ""),
      ev,
    ]),
  );

  const tz = drive.timezone || "Asia/Kolkata";
  const driveStatusCancelled = [
    PLACEMENT_DRIVE_STATUS.CANCELLED,
    PLACEMENT_DRIVE_STATUS.ARCHIVED,
  ].includes(drive.status);
  const driveStatusCompleted = drive.status === PLACEMENT_DRIVE_STATUS.COMPLETED;

  const resolveStatus = (prev) => {
    if (driveStatusCancelled) return "CANCELLED";
    if (driveStatusCompleted) return "COMPLETED";
    return prev ? "UPDATED" : "SCHEDULED";
  };

  const events = [];
  const startAt =
    zonedDateTimeToUtcDate(drive.start_date, drive.start_time || "09:00", tz) ||
    new Date(drive.start_date);
  let endAt =
    zonedDateTimeToUtcDate(drive.end_date || drive.start_date, drive.end_time || "17:00", tz) ||
    new Date(drive.end_date || drive.start_date);
  if (endAt.getTime() <= startAt.getTime()) {
    endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
  }

  const prevPrimary = existingMap.get("DRIVE_PRIMARY");
  events.push({
    event_id: prevPrimary?.event_id || new mongoose.Types.ObjectId(),
    event_key: "DRIVE_PRIMARY",
    event_type: "PLACEMENT_DRIVE",
    stage_id: null,
    title: drive.name,
    description: drive.description || "",
    start_at: startAt,
    end_at: endAt,
    timezone: tz,
    location_text: buildDriveLocationText(drive),
    status: resolveStatus(prevPrimary),
    ics_uid: prevPrimary?.ics_uid || `drive-${drive._id}-primary@thespotcampus`,
    created_by: prevPrimary?.created_by || actorObjectId,
    updated_by: actorObjectId,
  });

  if (drive.registration_deadline) {
    const prevReg = existingMap.get("REGISTRATION_DEADLINE");
    const dlEnd = new Date(drive.registration_deadline);
    dlEnd.setUTCHours(23, 59, 0, 0);
    const dlStart = new Date(dlEnd.getTime() - 30 * 60 * 1000);
    events.push({
      event_id: prevReg?.event_id || new mongoose.Types.ObjectId(),
      event_key: "REGISTRATION_DEADLINE",
      event_type: "REGISTRATION_DEADLINE",
      stage_id: null,
      title: `${drive.name} — Registration Deadline`,
      description: "Final deadline to register for this placement drive.",
      start_at: dlStart,
      end_at: dlEnd,
      timezone: tz,
      location_text: buildDriveLocationText(drive),
      status: resolveStatus(prevReg),
      ics_uid: prevReg?.ics_uid || `drive-${drive._id}-reg-deadline@thespotcampus`,
      created_by: prevReg?.created_by || actorObjectId,
      updated_by: actorObjectId,
    });
  }

  for (const stage of drive.recruitment_stages || []) {
    if (stage.active === false || !stage.scheduled_start_at) continue;
    const key = `STAGE_${stage.stage_id || normalizeStageKey(stage.name, stage.key)}`;
    const prevStage = existingMap.get(key);
    const sStart = new Date(stage.scheduled_start_at);
    const sEnd = stage.scheduled_end_at
      ? new Date(stage.scheduled_end_at)
      : new Date(sStart.getTime() + 60 * 60 * 1000);
    events.push({
      event_id: prevStage?.event_id || new mongoose.Types.ObjectId(),
      event_key: key,
      event_type: "RECRUITMENT_STAGE",
      stage_id: stage.stage_id || null,
      title: `${drive.name} — ${stage.name}`,
      description: `Recruitment stage (${stage.type || "CUSTOM"})`,
      start_at: sStart,
      end_at: sEnd.getTime() > sStart.getTime() ? sEnd : new Date(sStart.getTime() + 3600000),
      timezone: tz,
      location_text: buildDriveLocationText(drive),
      status: resolveStatus(prevStage),
      ics_uid: prevStage?.ics_uid || `drive-${drive._id}-${key.toLowerCase()}@thespotcampus`,
      created_by: prevStage?.created_by || actorObjectId,
      updated_by: actorObjectId,
    });
  }

  return events;
}

function formatCalendarEventForActor(ev, drive, actor) {
  const regs = Array.isArray(drive.registrations) ? drive.registrations : [];
  const myReg =
    actor?.role === "Student"
      ? regs.find((r) => String(r.student_id) === String(actor.userId)) || null
      : null;
  const canSeeVirtualLink =
    actor?.role !== "Student" ||
    Boolean(myReg && ELIGIBLE_VIRTUAL_PARTICIPATION_STATUSES.has(myReg.status));

  return {
    event_id: String(ev.event_id),
    event_key: ev.event_key,
    event_type: ev.event_type,
    stage_id: ev.stage_id ? String(ev.stage_id) : null,
    drive_id: String(drive._id),
    drive_name: drive.name,
    drive_type: drive.drive_type,
    drive_status: drive.status,
    mode: drive.mode,
    company_name: drive.company_id?.display_name || drive.company_id?.company_name || "",
    job_title: drive.job_id?.job_title || "",
    title: ev.title,
    description: ev.description || "",
    start_at: ev.start_at,
    end_at: ev.end_at,
    timezone: ev.timezone || drive.timezone || "Asia/Kolkata",
    location_text: ev.location_text || buildDriveLocationText(drive),
    meeting_url: canSeeVirtualLink ? drive.meeting_link || "" : "",
    status: ev.status || "SCHEDULED",
    ics_uid: ev.ics_uid || "",
  };
}

export async function syncPlacementDriveCalendar(driveId, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  const nextEvents = buildCalendarEventsForDrive(drive, actorObjectId);
  await PlacementDrive.findOneAndUpdate(
    filter,
    { $set: { calendar_events: nextEvents, updated_by: actorObjectId } },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || drive.created_by,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_CALENDAR_SYNCED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    newValues: { event_count: nextEvents.length },
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    events: nextEvents.map((ev) => formatCalendarEventForActor(ev, drive, actor)),
  };
}

export async function getDriveCalendarEvents(driveId, actor) {
  if (!actor || !actor.role || !DRIVE_READER_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to view drive calendar");
  }
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }
  if (actor.role === "Student") {
    filter.status = {
      $in: [
        PLACEMENT_DRIVE_STATUS.PUBLISHED,
        PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
        PLACEMENT_DRIVE_STATUS.COMPLETED,
      ],
    };
  }

  let q = PlacementDrive.findOne(filter);
  if (typeof q?.populate === "function") {
    q = q
      .populate("company_id", "company_name display_name")
      .populate("job_id", "job_title");
  }
  const drive = await q.lean();
  if (!drive) throw new NotFoundError("Placement drive not found");

  const events =
    Array.isArray(drive.calendar_events) && drive.calendar_events.length > 0
      ? drive.calendar_events
      : buildCalendarEventsForDrive(drive);

  return {
    drive_id: String(drive._id),
    events: events.map((ev) => formatCalendarEventForActor(ev, drive, actor)),
  };
}

export async function updateDriveCalendarEvent(driveId, eventId, payload = {}, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!eventId || !mongoose.Types.ObjectId.isValid(eventId)) {
    throw new BadRequestError("Invalid calendar event ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");

  const events = Array.isArray(drive.calendar_events) ? [...drive.calendar_events] : [];
  const idx = events.findIndex((e) => String(e.event_id) === String(eventId));
  if (idx === -1) throw new NotFoundError("Calendar event not found for this drive");

  const prev = events[idx];
  const nextStart = payload.start_at ? new Date(payload.start_at) : new Date(prev.start_at);
  const nextEnd = payload.end_at ? new Date(payload.end_at) : new Date(prev.end_at);
  if (Number.isNaN(nextStart.getTime()) || Number.isNaN(nextEnd.getTime())) {
    throw new BadRequestError("Valid start_at and end_at timestamps are required");
  }
  if (nextEnd.getTime() <= nextStart.getTime()) {
    throw new BadRequestError("end_at must be after start_at");
  }

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  const updatedEvent = {
    ...prev,
    title: payload.title ? String(payload.title).trim().slice(0, 200) : prev.title,
    description:
      payload.description !== undefined
        ? String(payload.description).trim().slice(0, 2000)
        : prev.description,
    location_text:
      payload.location_text !== undefined
        ? String(payload.location_text).trim().slice(0, 500)
        : prev.location_text,
    timezone: payload.timezone ? String(payload.timezone).trim() : prev.timezone,
    start_at: nextStart,
    end_at: nextEnd,
    status: "UPDATED",
    updated_by: actorObjectId,
  };
  events[idx] = updatedEvent;

  await PlacementDrive.findOneAndUpdate(
    filter,
    { $set: { calendar_events: events, updated_by: actorObjectId } },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || drive.created_by,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_CALENDAR_EVENT_UPDATED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    previousValues: { start_at: prev.start_at, end_at: prev.end_at, title: prev.title },
    newValues: { start_at: nextStart, end_at: nextEnd, title: updatedEvent.title },
  }).catch(() => {});

  return {
    drive_id: String(drive._id),
    event: formatCalendarEventForActor(updatedEvent, drive, actor),
  };
}

export async function cancelDriveCalendarEvent(driveId, eventId, actor) {
  authorizePlacementDriveCreator(actor);
  if (!driveId || !mongoose.Types.ObjectId.isValid(driveId)) {
    throw new BadRequestError("Invalid placement drive ID");
  }
  if (!eventId || !mongoose.Types.ObjectId.isValid(eventId)) {
    throw new BadRequestError("Invalid calendar event ID");
  }

  const instituteId = await resolveActorInstituteId(actor);
  const filter = { _id: new mongoose.Types.ObjectId(driveId), is_deleted: { $ne: true } };
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const drive = await PlacementDrive.findOne(filter).lean();
  if (!drive) throw new NotFoundError("Placement drive not found");

  const events = Array.isArray(drive.calendar_events) ? [...drive.calendar_events] : [];
  const idx = events.findIndex((e) => String(e.event_id) === String(eventId));
  if (idx === -1) throw new NotFoundError("Calendar event not found for this drive");

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  events[idx] = { ...events[idx], status: "CANCELLED", updated_by: actorObjectId };
  await PlacementDrive.findOneAndUpdate(
    filter,
    { $set: { calendar_events: events, updated_by: actorObjectId } },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetUserId: actorObjectId || drive.created_by,
    targetModel: "PlacementDrive",
    targetId: drive._id,
    companyId: drive.company_id,
    instituteId: drive.institute_id,
    action: "PLACEMENT_DRIVE_CALENDAR_EVENT_CANCELLED",
    relatedEntityType: "PlacementDrive",
    relatedEntityId: drive._id,
    newValues: { event_id: String(eventId) },
  }).catch(() => {});

  cancelPendingDriveReminders(drive._id, drive.institute_id).catch(() => {});
  if (Array.isArray(drive.registrations) && drive.registrations.length > 0) {
    dispatchDriveNotification({
      instituteId: drive.institute_id,
      driveId: drive._id,
      eventType: "DRIVE_CALENDAR_CANCELLED",
      recipients: drive.registrations.map((r) => ({ userId: String(r.student_id), role: "Student" })),
      context: { driveName: drive.name },
      idempotencySuffix: String(eventId),
    }).catch(() => {});
  }

  return {
    drive_id: String(drive._id),
    event: formatCalendarEventForActor(events[idx], drive, actor),
  };
}

export async function listCalendarFeed(actor, query = {}) {
  if (!actor || !actor.role || !DRIVE_READER_ROLES.has(actor.role)) {
    throw new UnauthorizedError("Not authorized to view calendar feed");
  }

  const instituteId = await resolveActorInstituteId(actor);
  if (actor.role !== "Admin" && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  const filter = { is_deleted: { $ne: true } };
  if (instituteId) filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  if (actor.role === "Student") {
    filter.status = {
      $in: [PLACEMENT_DRIVE_STATUS.PUBLISHED, PLACEMENT_DRIVE_STATUS.IN_PROGRESS],
    };
  } else if (query.status) {
    filter.status = String(query.status).trim().toUpperCase();
  }
  if (query.drive_type) {
    filter.drive_type = String(query.drive_type).trim().toUpperCase();
  }

  if (!canExecuteModelOp(PlacementDrive, "find")) {
    return { events: [], total: 0 };
  }

  let q = PlacementDrive.find(filter);
  if (typeof q?.populate === "function") {
    q = q
      .populate("company_id", "company_name display_name")
      .populate("job_id", "job_title");
  }
  const drives = await q.sort({ start_date: 1, _id: 1 }).limit(100).lean();

  const fromMs = query.from ? new Date(query.from).getTime() : null;
  const toMs = query.to ? new Date(query.to).getTime() : null;

  let events = [];
  for (const drive of drives) {
    const driveEvents =
      Array.isArray(drive.calendar_events) && drive.calendar_events.length > 0
        ? drive.calendar_events
        : buildCalendarEventsForDrive(drive);
    for (const ev of driveEvents) {
      const sMs = new Date(ev.start_at).getTime();
      if (fromMs && !Number.isNaN(fromMs) && sMs < fromMs) continue;
      if (toMs && !Number.isNaN(toMs) && sMs > toMs) continue;
      events.push(formatCalendarEventForActor(ev, drive, actor));
    }
  }

  events.sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
  return { events, total: events.length };
}

export async function exportDriveCalendarIcs(driveId, actor) {
  const { events } = await getDriveCalendarEvents(driveId, actor);
  return buildIcsCalendar(events, "Placement Drive Schedule");
}

export async function exportCalendarFeedIcs(actor, query = {}) {
  const { events } = await listCalendarFeed(actor, query);
  return buildIcsCalendar(events, "Placement Drives Calendar");
}
