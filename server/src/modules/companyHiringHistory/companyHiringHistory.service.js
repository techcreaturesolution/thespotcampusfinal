import crypto from "node:crypto";
import mongoose from "mongoose";
import CompanyHiringHistory, {
  validateHiringMetricsConsistency,
} from "./companyHiringHistory.model.js";
import tbl_company from "../company/company.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_application from "../application/application.model.js";
import tbl_candidate_round from "../interview/round.model.js";
import tbl_interview from "../interview/interview.model.js";
import tbl_company_recruiter from "../companyRecruiters/companyRecruiter.model.js";
import tbl_company_contact from "../companyContacts/companyContact.model.js";
import tbl_user from "../auth/user.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { recordAuditLog, sanitizeAuditValues } from "../audit/audit.service.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  HIRING_HISTORY_ERROR_CODES,
  HIRING_HISTORY_METRICS_SOURCE,
  HIRING_HISTORY_OUTCOMES,
  HIRING_HISTORY_SOURCES,
  RECRUITER_PERMISSIONS,
  RECRUITER_STATUS,
  STATUS,
} from "../../utils/constants.js";

class ConflictError extends Error {
  constructor(message, code = HIRING_HISTORY_ERROR_CODES.DUPLICATE_HIRING_HISTORY) {
    super(message);
    this.name = "ConflictError";
    this.statusCode = 409;
    this.code = code;
  }
}

const MAX_LIMIT = 50;
const MIN_LIMIT = 1;
const INSTITUTIONAL_ROLES = new Set(["College", "TPO", "University"]);
const RECRUITER_WRITE_PERMISSIONS = new Set([
  RECRUITER_PERMISSIONS.CREATE_JOBS,
  RECRUITER_PERMISSIONS.EDIT_JOBS,
  RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
  RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
]);

const PROTECTED_SERVER_FIELDS = new Set([
  "institute_id",
  "company_id",
  "source_event_key",
  "finalized_by_id",
  "finalized_by_role",
  "finalized_at",
  "is_finalized",
  "revision",
  "correction_history",
  "is_archived",
  "archived_by_id",
  "archived_at",
]);

const assertSafePayload = (payload, { checkProtectedFields = true } = {}) => {
  if (!payload || typeof payload !== "object") return;
  const walk = (obj) => {
    if (!obj || typeof obj !== "object") return;
    if (Array.isArray(obj)) {
      for (const item of obj) walk(item);
      return;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (k.startsWith("$") || k.includes(".")) {
        throw new BadRequestError(
          `Disallowed input key '${k}'`,
          HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS,
        );
      }
      if (/^college_?id$/i.test(k)) {
        throw new BadRequestError(
          "Use canonical institute_id instead of deprecated tenant keys",
          HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS,
        );
      }
      if (checkProtectedFields && PROTECTED_SERVER_FIELDS.has(k)) {
        throw new BadRequestError(
          `Server-controlled field '${k}' cannot be supplied directly`,
          HIRING_HISTORY_ERROR_CODES.IMMUTABLE_HIRING_HISTORY,
        );
      }
      if (v && typeof v === "object") walk(v);
    }
  };
  walk(payload);
};

const encodeCursor = (doc) => {
  if (!doc) return null;
  const payload = {
    d: new Date(doc.hiring_date).toISOString(),
    id: String(doc._id),
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
};

const decodeCursor = (cursorStr) => {
  if (!cursorStr) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(cursorStr), "base64url").toString("utf8"));
    const d = new Date(parsed.d);
    if (Number.isNaN(d.getTime()) || !mongoose.isValidObjectId(parsed.id)) {
      throw new Error("Bad cursor");
    }
    return { d, id: parsed.id };
  } catch {
    throw new BadRequestError(
      "Invalid hiring history cursor format",
      HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS,
    );
  }
};

export const toHiringHistoryDto = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  return {
    id: String(obj._id),
    _id: String(obj._id),
    company_id: obj.company_id ? String(obj.company_id) : "",
    institute_id: obj.institute_id ? String(obj.institute_id) : null,
    source_type: obj.source_type,
    source_job_id: obj.source_job_id ? String(obj.source_job_id) : null,
    source_event_key: obj.source_event_key,
    hiring_cycle: obj.hiring_cycle || "",
    hiring_year: obj.hiring_year,
    hiring_date: obj.hiring_date ? new Date(obj.hiring_date).toISOString() : null,
    outcome: obj.outcome,
    company_snapshot: {
      company_name: obj.company_name_snapshot || "",
      company_type: obj.company_type_snapshot || "",
    },
    role_snapshot: {
      role_title: obj.role_title_snapshot || "",
      job_type: obj.job_type_snapshot || "",
      work_mode: obj.work_mode_snapshot || "",
      location: obj.location_snapshot || "",
    },
    historical_recruiter: {
      recruiter_id: obj.historical_recruiter_id ? String(obj.historical_recruiter_id) : null,
      user_id: obj.historical_recruiter_user_id ? String(obj.historical_recruiter_user_id) : null,
      name: obj.historical_recruiter_name_snapshot || "",
      role: obj.historical_recruiter_role_snapshot || "",
      is_primary: Boolean(obj.historical_recruiter_is_primary),
    },
    historical_contact: {
      contact_id: obj.historical_contact_id ? String(obj.historical_contact_id) : null,
      name: obj.historical_contact_name_snapshot || "",
      designation: obj.historical_contact_designation_snapshot || "",
    },
    metrics: {
      openings_count: Number(obj.openings_count || 0),
      applications_count: Number(obj.applications_count || 0),
      shortlisted_count: Number(obj.shortlisted_count || 0),
      interviewed_count: Number(obj.interviewed_count || 0),
      selected_count: Number(obj.selected_count || 0),
      offered_count: Number(obj.offered_count || 0),
      joined_count: Number(obj.joined_count || 0),
      metrics_source: obj.metrics_source || HIRING_HISTORY_METRICS_SOURCE.DERIVED_FROM_RECRUITMENT,
    },
    notes: obj.notes || "",
    is_finalized: Boolean(obj.is_finalized),
    finalized_at: obj.finalized_at ? new Date(obj.finalized_at).toISOString() : null,
    revision: Number(obj.revision || 1),
    correction_history: Array.isArray(obj.correction_history) ? obj.correction_history : [],
    created_at: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
  };
};

/**
 * Pure helper deriving historical hiring funnel counts from authoritative Job, Application,
 * CandidateRound, and Interview records without retaining any candidate PII.
 */
export const computeJobFunnelMetrics = ({
  job = {},
  applications = [],
  candidateRounds = [],
  interviews = [],
} = {}) => {
  const openingsCount = Math.max(0, Number.parseInt(job.job_noofposition, 10) || 0);
  const applicationsCount = applications.length;

  const roundStudentIds = new Set(
    [
      ...candidateRounds.map((r) => r?.student_id).filter(Boolean).map(String),
      ...interviews.map((i) => i?.student_id).filter(Boolean).map(String),
    ],
  );

  let shortlistedCount = 0;
  let fallbackInterviewedCount = 0;
  let selectedCount = 0;
  let joinedCount = 0;

  for (const app of applications) {
    const appSelected =
      app.final_result === "selected" || app.application_current_status === "selected";
    const appShortlisted =
      app.application_status === STATUS.ACTIVE ||
      Number(app.current_round || 0) > 0 ||
      app.round_status === "in_progress" ||
      app.round_status === "all_cleared" ||
      appSelected;

    if (appShortlisted) shortlistedCount += 1;
    if (Number(app.current_round || 0) > 0 || app.round_status === "all_cleared") {
      fallbackInterviewedCount += 1;
    }
    if (appSelected) {
      selectedCount += 1;
      if (app.student_decision === STATUS.ACTIVE || app.student_decision === "joined") {
        joinedCount += 1;
      }
    }
  }

  const interviewedCount = Math.min(
    applicationsCount > 0 ? applicationsCount : Math.max(roundStudentIds.size, fallbackInterviewedCount),
    Math.max(roundStudentIds.size, fallbackInterviewedCount),
  );

  const offeredCount = selectedCount;
  return {
    openings_count: openingsCount,
    applications_count: applicationsCount,
    shortlisted_count: shortlistedCount,
    interviewed_count: interviewedCount,
    selected_count: selectedCount,
    offered_count: offeredCount,
    joined_count: Math.min(offeredCount, joinedCount),
  };
};

export const createCompanyHiringHistoryService = (deps = {}) => {
  const HistoryModel = deps.CompanyHiringHistory || CompanyHiringHistory;
  const CompanyModel = deps.Company || tbl_company;
  const JobModel = deps.Job || tbl_jobpost;
  const ApplicationModel = deps.Application || tbl_application;
  const CandidateRoundModel = deps.CandidateRound || tbl_candidate_round;
  const InterviewModel = deps.Interview || tbl_interview;
  const RecruiterModel = deps.CompanyRecruiter || tbl_company_recruiter;
  const ContactModel = deps.CompanyContact || tbl_company_contact;
  const UserModel = deps.User || tbl_user;
  const TpoModel = deps.Tpo || tbl_tpo;
  const AuditModel = deps.AuditLog || tbl_audit_log;
  const getNow = typeof deps.nowFn === "function" ? deps.nowFn : () => new Date();

  const assertObjectId = (id, label = "ID") => {
    if (!id || !mongoose.isValidObjectId(id)) {
      throw new BadRequestError(
        `Invalid ${label} format`,
        HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS,
      );
    }
  };

  const resolveInstitutionalContext = async (actor, requestedCompanyId, mode = "read") => {
    let actorInstituteId = null;
    if (actor.role === "College" || actor.role === "University") {
      actorInstituteId = actor.userId ? String(actor.userId) : null;
    } else if (actor.role === "TPO") {
      const tpoDoc = await TpoModel.findById(actor.userId).lean();
      actorInstituteId = tpoDoc?.tpo_college_id ? String(tpoDoc.tpo_college_id) : null;
    }

    if (!actorInstituteId || !mongoose.isValidObjectId(actorInstituteId)) {
      throw new UnauthorizedError(
        "No institute context bound to this account",
        HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
      );
    }

    assertObjectId(requestedCompanyId, "companyId");
    const company = await CompanyModel.findById(requestedCompanyId).lean();
    if (
      !company ||
      company.is_deleted ||
      (mode === "write" &&
        (company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE ||
          company.company_verified !== COMPANY_VERIFICATION_STATUS.APPROVED))
    ) {
      throw new NotFoundError("Company not found", "COMPANY_NOT_FOUND");
    }

    if (company.institute_id && String(company.institute_id) !== actorInstituteId) {
      throw new UnauthorizedError(
        "Cross-institute company hiring history access denied",
        HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
      );
    }

    return {
      isAdmin: false,
      isInstitutional: true,
      actorUserId: String(actor.userId),
      actorRole: actor.role,
      effectiveCompanyId: String(company._id),
      company,
      instituteId: actorInstituteId,
      canCorrect: true,
      canArchive: false,
    };
  };

  const resolveActorContext = async (actor, requestedCompanyId, { mode = "read" } = {}) => {
    if (!actor || !actor.role || !actor.userId) {
      throw new UnauthorizedError(
        "Authentication required",
        HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
      );
    }

    if (INSTITUTIONAL_ROLES.has(actor.role)) {
      return resolveInstitutionalContext(actor, requestedCompanyId, mode);
    }

    if (!["Admin", "Company", "Recruiter"].includes(actor.role)) {
      throw new UnauthorizedError(
        "Role is not authorized to access company hiring history",
        HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
      );
    }

    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId,
      requiredPermission:
        actor.role === "Recruiter" ? RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT : null,
      mode: mode === "read" ? "read" : "write",
      deps: { Company: CompanyModel, User: UserModel, CompanyRecruiter: RecruiterModel },
    });

    if (actor.role === "Recruiter" && mode === "write") {
      const hasWritePerm = (ctx.permissions || []).some((p) => RECRUITER_WRITE_PERMISSIONS.has(p));
      if (ctx.recruiterRole === "VIEWER" || !hasWritePerm) {
        throw new UnauthorizedError(
          "Read-only recruiter role cannot record or finalize hiring history",
          HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
        );
      }
    }

    const canCorrect =
      ctx.isAdmin ||
      ctx.actorRole === "Company" ||
      ctx.recruiterRole === "COMPANY_ADMIN" ||
      (ctx.permissions || []).includes(RECRUITER_PERMISSIONS.MANAGE_RECRUITERS);

    if (mode === "correct" && !canCorrect) {
      throw new UnauthorizedError(
        "Controlled hiring history corrections require Admin or Company Admin privileges",
        HIRING_HISTORY_ERROR_CODES.IMMUTABLE_HIRING_HISTORY,
      );
    }

    if (mode === "archive" && !ctx.isAdmin) {
      throw new UnauthorizedError(
        "Only platform Administrators can archive historical hiring records",
        HIRING_HISTORY_ERROR_CODES.IMMUTABLE_HIRING_HISTORY,
      );
    }

    return {
      ...ctx,
      isInstitutional: false,
      canCorrect,
      canArchive: Boolean(ctx.isAdmin),
    };
  };

  const capturePeopleSnapshots = async (
    company,
    { requestedRecruiterId = null, requestedContactId = null, fallbackUserId = null } = {},
  ) => {
    const companyId = String(company._id);

    // 1. Historical Recruiter lookup (explicit recruiter -> job creator -> active primary recruiter)
    let recruiterDoc = null;
    if (requestedRecruiterId) {
      assertObjectId(requestedRecruiterId, "historical_recruiter_id");
      recruiterDoc = await RecruiterModel.findOne({
        company_id: companyId,
        is_deleted: { $ne: true },
        $or: [{ _id: requestedRecruiterId }, { user_id: requestedRecruiterId }],
      }).lean();
      if (!recruiterDoc) {
        throw new BadRequestError(
          "Selected historical recruiter does not belong to this company",
          HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS,
        );
      }
    } else if (fallbackUserId && mongoose.isValidObjectId(fallbackUserId)) {
      recruiterDoc = await RecruiterModel.findOne({
        company_id: companyId,
        user_id: fallbackUserId,
        is_deleted: { $ne: true },
      }).lean();
    }

    if (!recruiterDoc) {
      recruiterDoc = await RecruiterModel.findOne({
        company_id: companyId,
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: true,
        is_deleted: { $ne: true },
      }).lean();
    }

    let recruiterName = "";
    let recruiterUserId = null;
    let recruiterRole = "";
    let recruiterIsPrimary = false;
    if (recruiterDoc) {
      recruiterUserId = recruiterDoc.user_id || null;
      recruiterRole = recruiterDoc.recruiter_role || "";
      recruiterIsPrimary = Boolean(recruiterDoc.is_primary);
      if (recruiterDoc.user_id) {
        const u = await UserModel.findById(recruiterDoc.user_id).lean();
        recruiterName = u?.full_name || u?.email || recruiterRole || "Recruiter";
      }
    } else if (fallbackUserId && String(fallbackUserId) === companyId) {
      recruiterName = company.company_name || "Company Owner";
      recruiterRole = "COMPANY_ADMIN";
    }

    // 2. Historical Contact lookup (explicit contact -> active primary contact)
    let contactDoc = null;
    if (requestedContactId) {
      assertObjectId(requestedContactId, "historical_contact_id");
      contactDoc = await ContactModel.findOne({
        _id: requestedContactId,
        company_id: companyId,
        is_deleted: { $ne: true },
      }).lean();
      if (!contactDoc) {
        throw new BadRequestError(
          "Selected historical contact does not belong to this company",
          HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS,
        );
      }
    } else {
      contactDoc = await ContactModel.findOne({
        company_id: companyId,
        is_primary: true,
        is_deleted: { $ne: true },
      }).lean();
    }

    const contactName = contactDoc
      ? [contactDoc.first_name, contactDoc.middle_name, contactDoc.last_name]
          .filter(Boolean)
          .join(" ")
          .trim() || contactDoc.email || "Company Contact"
      : "";
    const contactDesignation = contactDoc?.designation || contactDoc?.job_title || "";

    return {
      historical_recruiter_id: recruiterDoc?._id || null,
      historical_recruiter_user_id: recruiterUserId,
      historical_recruiter_name_snapshot: recruiterName,
      historical_recruiter_role_snapshot: recruiterRole,
      historical_recruiter_is_primary: recruiterIsPrimary,
      historical_contact_id: contactDoc?._id || null,
      historical_contact_name_snapshot: contactName,
      historical_contact_designation_snapshot: contactDesignation,
    };
  };

  const logHistoryEvent = async ({
    ctx,
    record,
    action,
    changedFields = [],
    previousValues = {},
    newValues = {},
    requestMeta = {},
  }) => {
    await recordAuditLog(
      {
        actorId: ctx.actorUserId,
        actorRole: ctx.actorRole,
        targetUserId: record.historical_recruiter_user_id || null,
        targetModel: "tbl_company_hiring_history",
        targetId: record._id,
        companyId: record.company_id,
        instituteId: record.institute_id || null,
        action,
        relatedEntityType: "CompanyHiringHistory",
        relatedEntityId: record._id,
        eventKey: `hiring_history:${record._id}:${action}:r${record.revision || 1}:${Date.now()}`,
        changedFields,
        previousValues: sanitizeAuditValues({
          ...previousValues,
          company_id: String(record.company_id),
        }),
        newValues: sanitizeAuditValues({
          ...newValues,
          company_id: String(record.company_id),
          role_title: record.role_title_snapshot,
          outcome: record.outcome,
        }),
        ipAddress: requestMeta.ipAddress || "",
        userAgent: requestMeta.userAgent || "",
      },
      AuditModel,
    );
  };

  /**
   * Authoritative finalization from an existing tbl_jobpost + tbl_application funnel.
   * Ensures live open jobs are not treated as history until closed (or explicitly closed with close_job=true).
   */
  const finalizeFromJob = async (actor, companyId, jobId, body = {}, requestMeta = {}) => {
    assertSafePayload(body);
    assertObjectId(companyId, "companyId");
    assertObjectId(jobId, "jobId");

    const ctx = await resolveActorContext(actor, companyId, { mode: "write" });
    const company = ctx.company;
    if (!company || company.is_deleted) {
      throw new NotFoundError("Company not found", "COMPANY_NOT_FOUND");
    }

    const job = await JobModel.findById(jobId).lean();
    if (!job || String(job.job_company_id) !== String(company._id)) {
      throw new BadRequestError(
        "Source job does not belong to this company",
        HIRING_HISTORY_ERROR_CODES.INVALID_SOURCE_JOB,
      );
    }

    if (job.job_status === STATUS.ACTIVE && body.close_job !== true) {
      throw new ConflictError(
        "Active open job must be closed (or finalized with close_job=true) before recording completed hiring history",
        HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_OUTCOME,
      );
    }

    const effectiveInstituteId = ctx.isInstitutional
      ? ctx.instituteId
      : company.institute_id
        ? String(company.institute_id)
        : null;

    if (ctx.isInstitutional && Array.isArray(job.approved_colleges) && job.approved_colleges.length > 0) {
      const hasAccess = job.approved_colleges.some((id) => String(id) === ctx.instituteId);
      if (!hasAccess) {
        throw new UnauthorizedError(
          "This job does not target your institute",
          HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
        );
      }
    }

    const sourceEventKey = `job:${String(job._id)}`;
    const existingDuplicate = await HistoryModel.findOne({
      company_id: company._id,
      institute_id: effectiveInstituteId || null,
      source_event_key: sourceEventKey,
      is_archived: { $ne: true },
    }).lean();

    if (existingDuplicate) {
      throw new ConflictError(
        "Hiring history has already been finalized for this job cycle",
        HIRING_HISTORY_ERROR_CODES.DUPLICATE_HIRING_HISTORY,
      );
    }

    const [applications, candidateRounds, interviews] = await Promise.all([
      ApplicationModel.find({ job_id: job._id }).lean(),
      CandidateRoundModel.find({ job_id: job._id }).lean(),
      InterviewModel.find({ job_id: job._id }).lean(),
    ]);

    const derived = computeJobFunnelMetrics({ job, applications, candidateRounds, interviews });

    const offeredOverride =
      body.offered_count !== undefined ? Number(body.offered_count) : derived.offered_count;
    const joinedOverride =
      body.joined_count !== undefined ? Number(body.joined_count) : derived.joined_count;

    const { valid, reason, normalized } = validateHiringMetricsConsistency({
      ...derived,
      offered_count: offeredOverride,
      joined_count: joinedOverride,
    });
    if (!valid) {
      throw new BadRequestError(reason, HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS);
    }

    const rawOutcome = String(
      body.outcome ||
        (normalized.joined_count > 0 || normalized.selected_count > 0
          ? normalized.openings_count > 0 && normalized.joined_count >= normalized.openings_count
            ? HIRING_HISTORY_OUTCOMES.FULFILLED
            : normalized.selected_count > 0
              ? HIRING_HISTORY_OUTCOMES.COMPLETED
              : HIRING_HISTORY_OUTCOMES.CANCELLED
          : HIRING_HISTORY_OUTCOMES.COMPLETED),
    ).toUpperCase();

    if (!Object.values(HIRING_HISTORY_OUTCOMES).includes(rawOutcome)) {
      throw new BadRequestError(
        `outcome must be one of: ${Object.values(HIRING_HISTORY_OUTCOMES).join(", ")}`,
        HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_OUTCOME,
      );
    }

    const hiringDate = body.hiring_date ? new Date(body.hiring_date) : getNow();
    if (Number.isNaN(hiringDate.getTime())) {
      throw new BadRequestError("Invalid hiring_date", HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS);
    }

    const peopleSnapshots = await capturePeopleSnapshots(company, {
      requestedRecruiterId: body.historical_recruiter_id || null,
      requestedContactId: body.historical_contact_id || null,
      fallbackUserId: job.created_by_user_id ? String(job.created_by_user_id) : null,
    });

    const locationParts = [job.job_location?.city, job.job_location?.state, job.job_location?.country]
      .filter(Boolean)
      .join(", ");

    if (job.job_status === STATUS.ACTIVE && body.close_job === true) {
      await JobModel.findOneAndUpdate(
        { _id: job._id },
        { $set: { job_status: STATUS.DEACTIVE } },
      );
    }

    let created;
    try {
      created = await HistoryModel.create({
        company_id: company._id,
        institute_id: effectiveInstituteId || null,
        source_type: HIRING_HISTORY_SOURCES.JOB_POST,
        source_job_id: job._id,
        source_event_key: sourceEventKey,
        hiring_cycle:
          typeof body.hiring_cycle === "string" && body.hiring_cycle.trim()
            ? body.hiring_cycle.trim().slice(0, 80)
            : `${hiringDate.getUTCFullYear()} Campus Drive`,
        hiring_year: hiringDate.getUTCFullYear(),
        hiring_date: hiringDate,
        outcome: rawOutcome,
        company_name_snapshot: company.company_name || company.display_name || "Company",
        company_type_snapshot: company.company_type || "",
        role_title_snapshot: job.job_title || job.job_position || "Role",
        job_type_snapshot: job.job_type || "",
        work_mode_snapshot: job.job_work_mode || "",
        location_snapshot: locationParts,
        ...peopleSnapshots,
        ...normalized,
        metrics_source: HIRING_HISTORY_METRICS_SOURCE.DERIVED_FROM_RECRUITMENT,
        notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : "",
        is_finalized: true,
        finalized_at: getNow(),
        finalized_by_id: ctx.actorUserId,
        finalized_by_role: ctx.actorRole,
        revision: 1,
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          "Hiring history already exists for this job event",
          HIRING_HISTORY_ERROR_CODES.DUPLICATE_HIRING_HISTORY,
        );
      }
      throw err;
    }

    await logHistoryEvent({
      ctx,
      record: created,
      action: "HIRING_HISTORY_FINALIZED",
      changedFields: ["outcome", "selected_count", "joined_count"],
      newValues: {
        source_job_id: String(job._id),
        selected_count: created.selected_count,
        joined_count: created.joined_count,
      },
      requestMeta,
    });

    return toHiringHistoryDto(created);
  };

  /**
   * Explicit authorized recording of historical hiring cycles when no online tbl_jobpost exists
   * (or linking explicitly via source_job_id delegating to finalizeFromJob).
   */
  const recordHiringHistory = async (actor, companyId, body = {}, requestMeta = {}) => {
    assertSafePayload(body);
    if (body.source_job_id) {
      return finalizeFromJob(actor, companyId, body.source_job_id, body, requestMeta);
    }

    assertObjectId(companyId, "companyId");
    const ctx = await resolveActorContext(actor, companyId, { mode: "write" });
    const company = ctx.company;

    const now = getNow();
    const roleTitle =
      typeof body.role_title === "string" ? body.role_title.trim().slice(0, 180) : "";
    if (!roleTitle) {
      throw new BadRequestError(
        "role_title is required when recording manual hiring history",
        HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS,
      );
    }

    const hiringDate = body.hiring_date ? new Date(body.hiring_date) : now;
    if (Number.isNaN(hiringDate.getTime()) || hiringDate.getTime() > now.getTime() + 60000) {
      throw new BadRequestError(
        "hiring_date must be a valid non-future historical date",
        HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS,
      );
    }

    const outcome = String(body.outcome || HIRING_HISTORY_OUTCOMES.COMPLETED).toUpperCase();
    if (!Object.values(HIRING_HISTORY_OUTCOMES).includes(outcome)) {
      throw new BadRequestError(
        `outcome must be one of: ${Object.values(HIRING_HISTORY_OUTCOMES).join(", ")}`,
        HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_OUTCOME,
      );
    }

    const { valid, reason, normalized } = validateHiringMetricsConsistency({
      openings_count: body.openings_count ?? 0,
      applications_count: body.applications_count ?? 0,
      shortlisted_count: body.shortlisted_count ?? 0,
      interviewed_count: body.interviewed_count ?? 0,
      selected_count: body.selected_count ?? 0,
      offered_count: body.offered_count ?? body.selected_count ?? 0,
      joined_count: body.joined_count ?? 0,
    });
    if (!valid) {
      throw new BadRequestError(reason, HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS);
    }

    const effectiveInstituteId = ctx.isInstitutional
      ? ctx.instituteId
      : company.institute_id
        ? String(company.institute_id)
        : null;

    const externalRef =
      typeof body.external_reference_id === "string" && body.external_reference_id.trim()
        ? body.external_reference_id.trim().slice(0, 100)
        : crypto.randomUUID();
    const sourceEventKey = `manual:${externalRef}`;

    const peopleSnapshots = await capturePeopleSnapshots(company, {
      requestedRecruiterId: body.historical_recruiter_id || null,
      requestedContactId: body.historical_contact_id || null,
      fallbackUserId: ctx.actorUserId,
    });

    let created;
    try {
      created = await HistoryModel.create({
        company_id: company._id,
        institute_id: effectiveInstituteId || null,
        source_type:
          body.source_type === HIRING_HISTORY_SOURCES.CAMPUS_DRIVE
            ? HIRING_HISTORY_SOURCES.CAMPUS_DRIVE
            : HIRING_HISTORY_SOURCES.MANUAL_RECORD,
        source_job_id: null,
        source_event_key: sourceEventKey,
        hiring_cycle:
          typeof body.hiring_cycle === "string" && body.hiring_cycle.trim()
            ? body.hiring_cycle.trim().slice(0, 80)
            : `${hiringDate.getUTCFullYear()} Hiring Cycle`,
        hiring_year: hiringDate.getUTCFullYear(),
        hiring_date: hiringDate,
        outcome,
        company_name_snapshot: company.company_name || company.display_name || "Company",
        company_type_snapshot: company.company_type || "",
        role_title_snapshot: roleTitle,
        job_type_snapshot: typeof body.job_type === "string" ? body.job_type.trim().slice(0, 60) : "",
        work_mode_snapshot: typeof body.work_mode === "string" ? body.work_mode.trim().slice(0, 60) : "",
        location_snapshot: typeof body.location === "string" ? body.location.trim().slice(0, 160) : "",
        ...peopleSnapshots,
        ...normalized,
        metrics_source: HIRING_HISTORY_METRICS_SOURCE.VERIFIED_MANUAL,
        notes: typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : "",
        is_finalized: true,
        finalized_at: now,
        finalized_by_id: ctx.actorUserId,
        finalized_by_role: ctx.actorRole,
        revision: 1,
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new ConflictError(
          "Duplicate hiring history record detected for this event key",
          HIRING_HISTORY_ERROR_CODES.DUPLICATE_HIRING_HISTORY,
        );
      }
      throw err;
    }

    await logHistoryEvent({
      ctx,
      record: created,
      action: "HIRING_HISTORY_RECORDED",
      changedFields: ["role_title_snapshot", "outcome", "hiring_date"],
      newValues: {
        role_title: created.role_title_snapshot,
        outcome: created.outcome,
        selected_count: created.selected_count,
        joined_count: created.joined_count,
      },
      requestMeta,
    });

    return toHiringHistoryDto(created);
  };

  const listCompanyHiringHistory = async (actor, companyId, query = {}) => {
    assertObjectId(companyId, "companyId");
    const ctx = await resolveActorContext(actor, companyId, { mode: "read" });

    const baseFilter = {
      company_id: companyId,
      is_archived: { $ne: true },
    };
    if (ctx.isInstitutional) {
      baseFilter.institute_id = ctx.instituteId;
    }

    if (query.year && Number.isInteger(Number(query.year))) {
      baseFilter.hiring_year = Number(query.year);
    }
    if (
      query.outcome &&
      Object.values(HIRING_HISTORY_OUTCOMES).includes(String(query.outcome).toUpperCase())
    ) {
      baseFilter.outcome = String(query.outcome).toUpperCase();
    }
    if (query.hiring_cycle && String(query.hiring_cycle).trim()) {
      baseFilter.hiring_cycle = new RegExp(
        String(query.hiring_cycle)
          .trim()
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i",
      );
    }
    if (query.recruiter_id && mongoose.isValidObjectId(query.recruiter_id)) {
      baseFilter.$or = [
        { historical_recruiter_id: query.recruiter_id },
        { historical_recruiter_user_id: query.recruiter_id },
      ];
    }
    if (query.contact_id && mongoose.isValidObjectId(query.contact_id)) {
      baseFilter.historical_contact_id = query.contact_id;
    }
    if (query.from || query.to) {
      baseFilter.hiring_date = {};
      if (query.from) {
        const fd = new Date(query.from);
        if (Number.isNaN(fd.getTime())) {
          throw new BadRequestError("Invalid 'from' date", HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS);
        }
        baseFilter.hiring_date.$gte = fd;
      }
      if (query.to) {
        const td = new Date(query.to);
        if (Number.isNaN(td.getTime())) {
          throw new BadRequestError("Invalid 'to' date", HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS);
        }
        baseFilter.hiring_date.$lte = td;
      }
    }
    if (query.search && String(query.search).trim()) {
      const regex = new RegExp(
        String(query.search)
          .trim()
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i",
      );
      const searchCond = [
        { role_title_snapshot: regex },
        { hiring_cycle: regex },
        { historical_recruiter_name_snapshot: regex },
        { historical_contact_name_snapshot: regex },
      ];
      if (baseFilter.$or) {
        baseFilter.$and = [{ $or: baseFilter.$or }, { $or: searchCond }];
        delete baseFilter.$or;
      } else {
        baseFilter.$or = searchCond;
      }
    }

    const totalFilter = { ...baseFilter };
    const decodedCursor = decodeCursor(query.cursor);
    if (decodedCursor) {
      const cursorClause = {
        $or: [
          { hiring_date: { $lt: decodedCursor.d } },
          { hiring_date: decodedCursor.d, _id: { $lt: decodedCursor.id } },
        ],
      };
      if (baseFilter.$and) {
        baseFilter.$and.push(cursorClause);
      } else {
        baseFilter.$and = [cursorClause];
      }
    }

    const parsedLimit = Number(query.limit);
    const limit =
      Number.isInteger(parsedLimit) && parsedLimit >= MIN_LIMIT && parsedLimit <= MAX_LIMIT
        ? parsedLimit
        : 20;

    const [rows, total] = await Promise.all([
      HistoryModel.find(baseFilter)
        .sort({ hiring_date: -1, _id: -1 })
        .limit(limit + 1)
        .lean(),
      HistoryModel.countDocuments(totalFilter),
    ]);

    const hasNextPage = rows.length > limit;
    const sliced = hasNextPage ? rows.slice(0, limit) : rows;
    const nextCursor = hasNextPage ? encodeCursor(sliced[sliced.length - 1]) : null;

    return {
      items: sliced.map(toHiringHistoryDto),
      pagination: {
        total,
        limit,
        hasNextPage,
        nextCursor,
      },
    };
  };

  const getCompanyHiringSummary = async (actor, companyId) => {
    assertObjectId(companyId, "companyId");
    const ctx = await resolveActorContext(actor, companyId, { mode: "read" });

    const historyFilter = { company_id: companyId, is_archived: { $ne: true } };
    if (ctx.isInstitutional) {
      historyFilter.institute_id = ctx.instituteId;
    }

    const openJobsFilter = { job_company_id: companyId, job_status: STATUS.ACTIVE };
    if (ctx.isInstitutional) {
      openJobsFilter.approved_colleges = ctx.instituteId;
    }

    const [historyRows, openJobs] = await Promise.all([
      HistoryModel.find(historyFilter).sort({ hiring_date: -1 }).lean(),
      JobModel.find(openJobsFilter).sort({ createdAt: -1 }).limit(10).lean(),
    ]);

    let totalOpenings = 0;
    let totalApplications = 0;
    let totalSelected = 0;
    let totalOffered = 0;
    let totalJoined = 0;
    let successfulCycles = 0;

    for (const h of historyRows) {
      totalOpenings += Number(h.openings_count || 0);
      totalApplications += Number(h.applications_count || 0);
      totalSelected += Number(h.selected_count || 0);
      totalOffered += Number(h.offered_count || 0);
      totalJoined += Number(h.joined_count || 0);
      if (h.outcome !== HIRING_HISTORY_OUTCOMES.CANCELLED) successfulCycles += 1;
    }

    const hiringSuccessRate =
      totalOffered > 0
        ? Math.round((totalJoined / totalOffered) * 100)
        : totalSelected > 0 && historyRows.length > 0
          ? 100
          : 0;

    return {
      historical_summary: {
        metrics_source: "HISTORICAL_SNAPSHOT",
        total_cycles: historyRows.length,
        completed_cycles: successfulCycles,
        total_openings: totalOpenings,
        total_applications: totalApplications,
        total_selected: totalSelected,
        total_offered: totalOffered,
        total_joined: totalJoined,
        hiring_success_rate: hiringSuccessRate,
      },
      current_open_hiring: {
        metrics_source: "LIVE_CURRENT_OPENINGS",
        open_jobs_count: openJobs.length,
        active_jobs: openJobs.map((j) => ({
          id: String(j._id),
          job_title: j.job_title || j.job_position || "Open Position",
          job_type: j.job_type || "",
          openings: Number.parseInt(j.job_noofposition, 10) || 0,
          created_at: j.createdAt || null,
        })),
      },
    };
  };

  const getHiringHistoryDetail = async (actor, historyId, requestedCompanyId = null) => {
    assertObjectId(historyId, "historyId");
    const doc = await HistoryModel.findOne({
      _id: historyId,
      is_archived: { $ne: true },
    }).lean();

    if (!doc) {
      throw new NotFoundError(
        "Hiring history record not found",
        HIRING_HISTORY_ERROR_CODES.HISTORY_NOT_FOUND,
      );
    }

    if (requestedCompanyId && String(doc.company_id) !== String(requestedCompanyId)) {
      throw new UnauthorizedError(
        "Hiring history record does not belong to requested company",
        HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
      );
    }

    const ctx = await resolveActorContext(actor, String(doc.company_id), { mode: "read" });
    if (ctx.isInstitutional && String(doc.institute_id) !== String(ctx.instituteId)) {
      throw new UnauthorizedError(
        "Cross-institute hiring history access denied",
        HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
      );
    }

    return toHiringHistoryDto(doc);
  };

  const correctHiringHistory = async (actor, historyId, body = {}, requestMeta = {}) => {
    assertSafePayload(body);
    assertObjectId(historyId, "historyId");

    const existing = await HistoryModel.findOne({
      _id: historyId,
      is_archived: { $ne: true },
    }).lean();
    if (!existing) {
      throw new NotFoundError(
        "Hiring history record not found",
        HIRING_HISTORY_ERROR_CODES.HISTORY_NOT_FOUND,
      );
    }

    const ctx = await resolveActorContext(actor, String(existing.company_id), { mode: "correct" });
    if (ctx.isInstitutional && String(existing.institute_id) !== String(ctx.instituteId)) {
      throw new UnauthorizedError(
        "Cross-institute hiring history correction denied",
        HIRING_HISTORY_ERROR_CODES.HIRING_HISTORY_ACCESS_DENIED,
      );
    }

    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
    if (reason.length < 5) {
      throw new BadRequestError(
        "A correction reason (at least 5 characters) is mandatory to amend finalized hiring history",
        HIRING_HISTORY_ERROR_CODES.CORRECTION_REASON_REQUIRED,
      );
    }

    const nextOutcome = body.outcome ? String(body.outcome).toUpperCase() : existing.outcome;
    if (!Object.values(HIRING_HISTORY_OUTCOMES).includes(nextOutcome)) {
      throw new BadRequestError(
        `outcome must be one of: ${Object.values(HIRING_HISTORY_OUTCOMES).join(", ")}`,
        HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_OUTCOME,
      );
    }

    const mergedMetrics = {
      openings_count: body.openings_count ?? existing.openings_count,
      applications_count: body.applications_count ?? existing.applications_count,
      shortlisted_count: body.shortlisted_count ?? existing.shortlisted_count,
      interviewed_count: body.interviewed_count ?? existing.interviewed_count,
      selected_count: body.selected_count ?? existing.selected_count,
      offered_count: body.offered_count ?? existing.offered_count,
      joined_count: body.joined_count ?? existing.joined_count,
    };

    const { valid, reason: metricErr, normalized } = validateHiringMetricsConsistency(mergedMetrics);
    if (!valid) {
      throw new BadRequestError(metricErr, HIRING_HISTORY_ERROR_CODES.INVALID_HIRING_METRICS);
    }

    const prevRev = Number(existing.revision || 1);
    const nextRev = prevRev + 1;
    const now = getNow();

    const previousValues = {
      outcome: existing.outcome,
      openings_count: existing.openings_count,
      selected_count: existing.selected_count,
      offered_count: existing.offered_count,
      joined_count: existing.joined_count,
      notes: existing.notes,
    };
    const newValues = {
      outcome: nextOutcome,
      openings_count: normalized.openings_count,
      selected_count: normalized.selected_count,
      offered_count: normalized.offered_count,
      joined_count: normalized.joined_count,
      notes: body.notes !== undefined ? String(body.notes).trim().slice(0, 2000) : existing.notes,
    };

    const updated = await HistoryModel.findOneAndUpdate(
      { _id: existing._id, revision: prevRev, is_archived: { $ne: true } },
      {
        $set: {
          ...normalized,
          outcome: nextOutcome,
          notes: newValues.notes,
          revision: nextRev,
        },
        $push: {
          correction_history: {
            revision: nextRev,
            previous_values: previousValues,
            new_values: newValues,
            reason,
            corrected_by_id: ctx.actorUserId,
            corrected_by_role: ctx.actorRole,
            corrected_at: now,
          },
        },
      },
      { new: true, allowControlledCorrection: true },
    );

    if (!updated) {
      throw new ConflictError(
        "Hiring history record was concurrently modified; please reload and retry",
        HIRING_HISTORY_ERROR_CODES.CONCURRENT_MODIFICATION,
      );
    }

    await logHistoryEvent({
      ctx,
      record: updated,
      action: "HIRING_HISTORY_CORRECTED",
      changedFields: ["outcome", "selected_count", "offered_count", "joined_count", "revision"],
      previousValues,
      newValues: { ...newValues, reason, revision: nextRev },
      requestMeta,
    });

    return toHiringHistoryDto(updated);
  };

  const archiveHiringHistory = async (actor, historyId, body = {}, requestMeta = {}) => {
    assertSafePayload(body);
    assertObjectId(historyId, "historyId");

    const existing = await HistoryModel.findOne({
      _id: historyId,
      is_archived: { $ne: true },
    }).lean();
    if (!existing) {
      throw new NotFoundError(
        "Hiring history record not found",
        HIRING_HISTORY_ERROR_CODES.HISTORY_NOT_FOUND,
      );
    }

    const ctx = await resolveActorContext(actor, String(existing.company_id), { mode: "archive" });
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
    if (reason.length < 5) {
      throw new BadRequestError(
        "Archive reason (min 5 chars) is mandatory for audit retention",
        HIRING_HISTORY_ERROR_CODES.CORRECTION_REASON_REQUIRED,
      );
    }

    const now = getNow();
    const updated = await HistoryModel.findOneAndUpdate(
      { _id: existing._id, is_archived: { $ne: true } },
      {
        $set: {
          is_archived: true,
          archived_reason: reason,
          archived_by_id: ctx.actorUserId,
          archived_at: now,
        },
      },
      { new: true, allowControlledCorrection: true },
    );

    if (!updated) {
      throw new ConflictError(
        "Hiring history record already archived",
        HIRING_HISTORY_ERROR_CODES.CONCURRENT_MODIFICATION,
      );
    }

    await logHistoryEvent({
      ctx,
      record: updated,
      action: "HIRING_HISTORY_ARCHIVED",
      changedFields: ["is_archived", "archived_reason"],
      previousValues: { is_archived: false },
      newValues: { is_archived: true, reason },
      requestMeta,
    });

    return { archived: true, id: String(updated._id) };
  };

  const getHiringHistoryMeta = () => ({
    outcomes: Object.values(HIRING_HISTORY_OUTCOMES),
    sources: Object.values(HIRING_HISTORY_SOURCES),
    metrics_sources: Object.values(HIRING_HISTORY_METRICS_SOURCE),
  });

  return {
    getHiringHistoryMeta,
    finalizeFromJob,
    recordHiringHistory,
    listCompanyHiringHistory,
    getCompanyHiringSummary,
    getHiringHistoryDetail,
    correctHiringHistory,
    archiveHiringHistory,
  };
};

export const companyHiringHistoryService = createCompanyHiringHistoryService();
export default companyHiringHistoryService;
