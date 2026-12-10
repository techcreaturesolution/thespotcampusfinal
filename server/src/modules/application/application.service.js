import mongoose from "mongoose";
import tbl_application from "./application.model.js";
import ApplicationStatusHistory from "./applicationStatusHistory.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_jobpost from "../job/job.model.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import { recordAuditLog } from "../audit/audit.service.js";
import {
  dispatchApplicationNotification,
  dispatchDriveNotification,
} from "../notifications/notification.service.js";
import Notification from "../notifications/notification.model.js";
import { evaluateJobApplicationEligibility } from "../eligibility/eligibilityRule.service.js";
import {
  resolveCanonicalStudentInstituteId,
  resolveCanonicalTpoInstituteId,
} from "../../utils/instituteScope.js";
import { RECRUITER_PERMISSIONS } from "../../utils/constants.js";
import { CANONICAL_ROLES, PERMISSIONS, normalizeRole } from "../../rbac/roleRegistry.js";
import { hasAllPermissions } from "../../rbac/rbac.service.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthenticatedError,
  UnauthorizedError,
} from "../../errors/customErrors.js";

export const APPLICATION_CANONICAL_STATUSES = [
  "APPLIED",
  "UNDER_REVIEW",
  "SHORTLISTED",
  "INTERVIEW",
  "SELECTED",
  "REJECTED",
  "WITHDRAWN",
  "ON_HOLD",
];

export const VALID_STATUS_TRANSITIONS = {
  APPLIED: ["UNDER_REVIEW", "SHORTLISTED", "INTERVIEW", "SELECTED", "REJECTED", "WITHDRAWN", "ON_HOLD"],
  UNDER_REVIEW: ["SHORTLISTED", "INTERVIEW", "SELECTED", "REJECTED", "WITHDRAWN", "ON_HOLD"],
  SHORTLISTED: ["INTERVIEW", "SELECTED", "REJECTED", "WITHDRAWN", "ON_HOLD"],
  INTERVIEW: ["SHORTLISTED", "SELECTED", "REJECTED", "WITHDRAWN", "ON_HOLD"],
  ON_HOLD: ["UNDER_REVIEW", "SHORTLISTED", "INTERVIEW", "SELECTED", "REJECTED", "WITHDRAWN"],
  SELECTED: [],
  REJECTED: [],
  WITHDRAWN: [],
};

export const STUDENT_WITHDRAWABLE_STATUSES = new Set([
  "APPLIED",
  "UNDER_REVIEW",
  "SHORTLISTED",
  "INTERVIEW",
  "ON_HOLD",
]);

export function canStudentWithdraw(currentStatus) {
  return STUDENT_WITHDRAWABLE_STATUSES.has(String(currentStatus || "").toUpperCase());
}

export function isDuplicateKeyError(err) {
  return Boolean(err && (err.code === 11000 || err?.cause?.code === 11000));
}

export function buildDuplicateApplicationResponse() {
  return {
    success: false,
    code: "ALREADY_APPLIED",
    duplicateCode: "DUPLICATE_APPLICATION",
    error: "You have already applied to this opportunity.",
    message: "You have already applied to this opportunity.",
  };
}

/**
 * S6-03: Authoritative server-side duplicate check using indexed { student_id, job_id } lookup.
 */
export async function assertNoDuplicateApplication(studentId, jobId) {
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new UnauthorizedError("Valid authenticated student is required");
  }
  if (!jobId || !mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid opportunity ID");
  }

  const existingApplication = await tbl_application.findOne({
    student_id: studentId,
    job_id: jobId,
  });

  if (existingApplication) {
    const err = new ConflictError("You have already applied to this opportunity.");
    err.code = "ALREADY_APPLIED";
    err.payload = buildDuplicateApplicationResponse();
    throw err;
  }
}

/**
 * S6-03: Efficient indexed lookup to check whether the authenticated student has applied.
 */
export async function getStudentOpportunityApplicationStatus(studentId, jobId) {
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new UnauthorizedError("Valid authenticated student is required");
  }
  if (!jobId || !mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid opportunity ID");
  }

  const query = tbl_application.findOne({
    student_id: studentId,
    job_id: jobId,
  });

  const existing =
    typeof query?.select === "function"
      ? await query.select("_id application_status canonical_status round_status final_result placement_drive_id createdAt").lean()
      : await query;

  if (!existing) {
    return {
      applied: false,
      applicationId: null,
      status: null,
      placementDriveId: null,
    };
  }

  return {
    applied: true,
    applicationId: existing._id ? String(existing._id) : null,
    status: existing.canonical_status || existing.application_status || null,
    placementDriveId: existing.placement_drive_id ? String(existing.placement_drive_id) : null,
  };
}

// ---------------------------------------------------------------------------
// S6-04 — Application Status Lifecycle & History
// ---------------------------------------------------------------------------

export function mapActorRoleToHistoryRole(role) {
  const upper = String(role || "SYSTEM").toUpperCase();
  if (["STUDENT", "RECRUITER", "COMPANY", "COLLEGE", "TPO", "ADMIN", "SYSTEM"].includes(upper)) {
    return upper;
  }
  return "SYSTEM";
}

export function deriveCanonicalApplicationStatus(app) {
  if (!app) return "APPLIED";
  if (app.canonical_status && APPLICATION_CANONICAL_STATUSES.includes(app.canonical_status)) {
    return app.canonical_status;
  }
  const finalResult = String(app.final_result || "").toLowerCase();
  if (finalResult === "selected") return "SELECTED";
  if (finalResult === "rejected") return "REJECTED";
  if (finalResult === "withdrawn") return "WITHDRAWN";
  if (finalResult === "on_hold") return "ON_HOLD";

  const roundStatus = String(app.round_status || "").toLowerCase();
  if (roundStatus === "withdrawn") return "WITHDRAWN";
  if (roundStatus === "eliminated") return "REJECTED";
  if (roundStatus === "all_cleared") return "SELECTED";
  if (roundStatus === "in_progress") return "INTERVIEW";

  const legacyStatus = String(app.application_status || "").toLowerCase();
  if (legacyStatus === "selected") return "SELECTED";
  if (legacyStatus === "rejected") return "REJECTED";
  if (legacyStatus === "shortlisted") return "SHORTLISTED";
  if (legacyStatus === "under_review" || legacyStatus === "under review") return "UNDER_REVIEW";
  if (legacyStatus === "withdrawn") return "WITHDRAWN";

  return "APPLIED";
}

export function resolveTargetCanonicalStatusFromInput(updates = {}) {
  const explicit =
    updates.canonical_status || updates.newStatus || updates.status || null;
  if (explicit !== null && explicit !== undefined) {
    return String(explicit).trim().toUpperCase();
  }
  if (updates.final_result) {
    const fr = String(updates.final_result).toLowerCase();
    if (fr === "selected") return "SELECTED";
    if (fr === "rejected") return "REJECTED";
    if (fr === "withdrawn") return "WITHDRAWN";
    if (fr === "on_hold") return "ON_HOLD";
  }
  if (updates.round_status) {
    const rs = String(updates.round_status).toLowerCase();
    if (rs === "withdrawn") return "WITHDRAWN";
    if (rs === "eliminated") return "REJECTED";
    if (rs === "all_cleared") return "SELECTED";
    if (rs === "in_progress") return "INTERVIEW";
  }
  if (updates.application_status !== undefined) {
    const ls = String(updates.application_status).trim().toUpperCase();
    if (APPLICATION_CANONICAL_STATUSES.includes(ls)) return ls;
    if (ls === "ACTIVE" || ls === "1") return "UNDER_REVIEW";
  }
  return null;
}

function buildLegacySyncFields(targetStatus) {
  switch (targetStatus) {
    case "SELECTED":
      return { final_result: "selected", application_status: "Selected" };
    case "REJECTED":
      return { final_result: "rejected", application_status: "Rejected" };
    case "WITHDRAWN":
      return { final_result: "withdrawn", round_status: "withdrawn", application_status: "Withdrawn" };
    case "ON_HOLD":
      return { final_result: "on_hold", application_status: "On Hold" };
    case "SHORTLISTED":
      return { application_status: "Shortlisted" };
    case "INTERVIEW":
      return { round_status: "in_progress", application_status: "Interview" };
    case "UNDER_REVIEW":
      return { application_status: "Under Review" };
    default:
      return {};
  }
}

export async function recordInitialApplicationHistory({
  application,
  studentId,
  instituteId = null,
  source = "APPLICATION_SUBMISSION",
}) {
  if (!application || !application._id) {
    throw new BadRequestError("Application record is required before creating history");
  }
  return ApplicationStatusHistory.create({
    application_id: application._id,
    institute_id: instituteId || application.institute_id || null,
    previous_status: null,
    new_status: "APPLIED",
    changed_by: studentId || null,
    changed_by_role: "STUDENT",
    reason: null,
    comment: null,
    source,
    changed_at: new Date(),
  });
}

export async function transitionApplicationStatus({
  application,
  targetStatus,
  actor,
  reason = null,
  comment = null,
  extraUpdates = {},
  source = "API",
  skipAutoNotification = false,
}) {
  if (!application || !application._id) {
    throw new NotFoundError("Application not found");
  }
  if (!targetStatus || !APPLICATION_CANONICAL_STATUSES.includes(targetStatus)) {
    throw new BadRequestError(`Invalid application status: ${targetStatus}`);
  }

  const normalizedReason = reason !== null && reason !== undefined ? String(reason).trim() : null;
  const normalizedComment = comment !== null && comment !== undefined ? String(comment).trim() : null;
  if (normalizedReason && normalizedReason.length > 1000) {
    throw new BadRequestError("Reason must be 1000 characters or fewer");
  }
  if (normalizedComment && normalizedComment.length > 1000) {
    throw new BadRequestError("Comment must be 1000 characters or fewer");
  }

  const currentStatus = deriveCanonicalApplicationStatus(application);

  // No-op status check: never pollute history when previousStatus === newStatus
  if (currentStatus === targetStatus) {
    if (Object.keys(extraUpdates).length === 0) {
      return { changed: false, application, historyEntry: null };
    }
    const updatedOnly = await tbl_application.findByIdAndUpdate(
      application._id,
      { $set: extraUpdates },
      { new: true },
    );
    return { changed: false, application: updatedOnly || application, historyEntry: null };
  }

  const allowedNext = VALID_STATUS_TRANSITIONS[currentStatus] || [];
  if (!allowedNext.includes(targetStatus)) {
    throw new ConflictError(
      `Invalid status transition from ${currentStatus} to ${targetStatus}`,
    );
  }

  const expectedVersion = Number(application.status_version ?? 0);
  const legacySync = buildLegacySyncFields(targetStatus);
  const nextSet = {
    ...legacySync,
    ...extraUpdates,
    canonical_status: targetStatus,
  };

  // Atomic conditional update using optimistic concurrency status_version
  const updatedApp = await tbl_application.findOneAndUpdate(
    {
      _id: application._id,
      $or: [
        { status_version: expectedVersion },
        ...(expectedVersion === 0 ? [{ status_version: { $exists: false } }] : []),
      ],
    },
    {
      $set: nextSet,
      $inc: { status_version: 1 },
    },
    { new: true },
  );

  if (!updatedApp) {
    throw new ConflictError(
      "Application status was updated concurrently by another user; please refresh and retry",
    );
  }

  // Server-generated actor & timestamp (never trust client-supplied changedBy/changedAt)
  const actorId = actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
    ? new mongoose.Types.ObjectId(actor.userId)
    : null;
  const actorRole = mapActorRoleToHistoryRole(actor?.role);

  let historyEntry;
  try {
    historyEntry = await ApplicationStatusHistory.create({
      application_id: application._id,
      institute_id: application.institute_id || null,
      previous_status: currentStatus,
      new_status: targetStatus,
      changed_by: actorId,
      changed_by_role: actorRole,
      reason: normalizedReason || null,
      comment: normalizedComment || null,
      source,
      changed_at: new Date(),
    });
  } catch (historyErr) {
    // Rollback application status update if history persistence fails so state never diverges
    await tbl_application
      .findByIdAndUpdate(application._id, {
        $set: {
          canonical_status: currentStatus,
          application_status: application.application_status,
          final_result: application.final_result,
          round_status: application.round_status,
          status_version: expectedVersion,
        },
      })
      .catch(() => {});
    throw historyErr;
  }

  if (!skipAutoNotification && application.institute_id) {
    const eventType =
      targetStatus === "SELECTED"
        ? "APPLICATION_SELECTED"
        : targetStatus === "REJECTED"
          ? "APPLICATION_REJECTED"
          : targetStatus === "SHORTLISTED"
            ? "APPLICATION_SHORTLISTED"
            : targetStatus === "INTERVIEW"
              ? "APPLICATION_STAGE_CHANGED"
              : "APPLICATION_STATUS_CHANGED";
    dispatchApplicationNotification({
      instituteId: application.institute_id,
      applicationId: application._id,
      driveId: application.placement_drive_id || null,
      eventType,
      recipients: [{ userId: String(application.student_id), role: "Student" }],
      context: {
        opportunityId: application.job_id?._id || application.job_id || null,
        jobTitle: application.job_id?.job_title || "Opportunity",
        previousStatus: currentStatus,
        newStatus: targetStatus,
      },
      idempotencySuffix: `hist-${historyEntry?._id || targetStatus}`,
    }).catch(() => {});
  }

  return { changed: true, application: updatedApp, historyEntry };
}

export async function assertCanViewApplicationHistory(application, user) {
  if (!user || !user.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (user.role === "Student") {
    if (String(application.student_id) !== String(user.userId)) {
      throw new UnauthorizedError("Access denied: cannot view another student's application history");
    }
    return;
  }
  if (user.role === "Company" || user.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(user, {
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
      mode: "read",
    });
    const companyId = application.job_id?.job_company_id?.toString() || application.job_id?.toString();
    if (!companyId || companyId !== ctx.effectiveCompanyId) {
      throw new UnauthorizedError("Access denied: application does not belong to your company");
    }
    return;
  }
  if (user.role === "College" || user.role === "TPO") {
    const student = await tbl_student.findById(application.student_id);
    if (!student) {
      throw new NotFoundError("Student associated with application not found");
    }
    const stuInst = resolveCanonicalStudentInstituteId(student);
    if (user.role === "College") {
      if (!stuInst || String(stuInst) !== String(user.userId)) {
        throw new UnauthorizedError("Access denied");
      }
      return;
    }
    const tpo = await tbl_tpo.findById(user.userId);
    const tpoInst = resolveCanonicalTpoInstituteId(tpo);
    if (!tpo || !tpoInst || !stuInst || String(tpoInst) !== String(stuInst)) {
      throw new UnauthorizedError("Access denied");
    }
    return;
  }
  if (user.role === "Admin") {
    return;
  }
  throw new UnauthorizedError("Access denied");
}

export async function getApplicationStatusHistory(applicationId, user, { page = 1, limit = 20 } = {}) {
  if (!applicationId || !mongoose.Types.ObjectId.isValid(applicationId)) {
    throw new BadRequestError("Invalid application ID");
  }
  const application = await tbl_application.findById(applicationId).populate("job_id");
  if (!application) {
    throw new NotFoundError("Application not found");
  }

  await assertCanViewApplicationHistory(application, user);

  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));

  const query = ApplicationStatusHistory.find({ application_id: applicationId });
  const rows =
    typeof query?.sort === "function"
      ? await query
          .sort({ changed_at: 1, _id: 1 })
          .skip((safePage - 1) * safeLimit)
          .limit(safeLimit)
          .lean()
      : await query;

  const history = (rows || []).map((entry) => ({
    id: entry._id ? String(entry._id) : null,
    applicationId: String(entry.application_id),
    previousStatus: entry.previous_status ?? null,
    newStatus: entry.new_status,
    changedBy:
      user.role === "Student"
        ? { role: entry.changed_by_role }
        : { id: entry.changed_by ? String(entry.changed_by) : null, role: entry.changed_by_role },
    changedByRole: entry.changed_by_role,
    reason: entry.reason || null,
    comment: entry.comment || null,
    source: entry.source || "API",
    changedAt: entry.changed_at,
  }));

  return {
    success: true,
    currentStatus: deriveCanonicalApplicationStatus(application),
    page: safePage,
    limit: safeLimit,
    history,
  };
}

// ---------------------------------------------------------------------------
// S6-05 — Controlled Student Application Withdrawal
// ---------------------------------------------------------------------------

export async function withdrawStudentApplication({
  applicationId,
  actor,
  reason = null,
  body = {},
}) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only authenticated students can withdraw their applications");
  }
  if (!applicationId || !mongoose.Types.ObjectId.isValid(applicationId)) {
    throw new BadRequestError("Invalid application ID");
  }

  const requestedStudentId = body?.student_id || body?.studentId;
  if (requestedStudentId && String(requestedStudentId) !== String(actor.userId)) {
    throw new UnauthorizedError("You are not authorized to withdraw another student's application");
  }

  const application = await tbl_application.findById(applicationId).populate("job_id");
  if (!application) {
    throw new NotFoundError("Application not found.");
  }

  if (String(application.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("You are not authorized to withdraw this application.");
  }

  // Verify student & tenant/institute isolation when student record is loaded
  const student = await tbl_student.findById(actor.userId).select("_id institute_id college_id is_deleted").lean();
  if (student) {
    const stuInst = resolveCanonicalStudentInstituteId(student);
    if (application.institute_id && stuInst && String(application.institute_id) !== String(stuInst)) {
      throw new UnauthorizedError("You are not authorized to withdraw this application.");
    }
  }

  const currentStatus = deriveCanonicalApplicationStatus(application);
  if (currentStatus === "WITHDRAWN") {
    const err = new ConflictError("Application has already been withdrawn.");
    err.code = "ALREADY_WITHDRAWN";
    throw err;
  }

  if (!canStudentWithdraw(currentStatus)) {
    const err = new ConflictError("This application cannot be withdrawn in its current status.");
    err.code = "WITHDRAWAL_NOT_ALLOWED";
    throw err;
  }

  const normalizedReason =
    reason !== null && reason !== undefined && String(reason).trim() !== ""
      ? String(reason).trim()
      : null;
  if (normalizedReason && normalizedReason.length > 1000) {
    throw new BadRequestError("Withdrawal reason must be 1000 characters or fewer");
  }

  const withdrawnAt = new Date();
  const withdrawnById = mongoose.Types.ObjectId.isValid(actor.userId)
    ? new mongoose.Types.ObjectId(actor.userId)
    : null;

  const result = await transitionApplicationStatus({
    application,
    targetStatus: "WITHDRAWN",
    actor,
    reason: normalizedReason,
    extraUpdates: {
      withdrawn_at: withdrawnAt,
      withdrawal_reason: normalizedReason,
      withdrawn_by: withdrawnById,
      ...(normalizedReason ? { student_reason: normalizedReason } : {}),
    },
    source: "STUDENT_WITHDRAWAL",
    skipAutoNotification: true,
  });

  // Audit & notifications only AFTER atomic transition + history commit
  recordAuditLog({
    actorId: actor.userId,
    actorRole: "Student",
    targetUserId: actor.userId,
    targetModel: "tbl_application",
    targetId: application._id,
    companyId: application.job_id?.job_company_id || null,
    instituteId: application.institute_id || null,
    action: "APPLICATION_WITHDRAWN",
    relatedEntityType: "tbl_application",
    relatedEntityId: application._id,
    previousValues: { canonical_status: currentStatus },
    newValues: {
      canonical_status: "WITHDRAWN",
      withdrawn_at: withdrawnAt,
      withdrawal_reason: normalizedReason,
    },
  }).catch(() => {});

  if (application.institute_id) {
    const withdrawRecipients = [{ userId: String(actor.userId), role: "Student" }];
    const compId = application.job_id?.job_company_id?._id || application.job_id?.job_company_id;
    if (compId) {
      withdrawRecipients.push({ userId: String(compId), role: "Company" });
    }
    dispatchApplicationNotification({
      instituteId: application.institute_id,
      applicationId: application._id,
      driveId: application.placement_drive_id || null,
      eventType: "APPLICATION_WITHDRAWN",
      recipients: withdrawRecipients,
      context: {
        opportunityId: application.job_id?._id || application.job_id || null,
        jobTitle: application.job_id?.job_title || "Opportunity",
        previousStatus: currentStatus,
        newStatus: "WITHDRAWN",
      },
      idempotencySuffix: `withdraw-${application._id}`,
    }).catch(() => {});
  }

  if (application.placement_drive_id && application.institute_id) {
    dispatchDriveNotification({
      instituteId: application.institute_id,
      driveId: application.placement_drive_id,
      eventType: "DRIVE_UPDATED",
      recipients: [{ userId: String(actor.userId), role: "Student" }],
      context: { action: "APPLICATION_WITHDRAWN" },
      idempotencySuffix: `withdraw-${application._id}`,
    }).catch(() => {});
  }

  return {
    success: true,
    msg: "Application withdrawn successfully.",
    application: result.application,
    historyEntry: result.historyEntry,
  };
}

// ---------------------------------------------------------------------------
// S6-06 — Controlled Shortlisting (Individual & Bulk)
// ---------------------------------------------------------------------------

export const SHORTLISTABLE_STATUSES = new Set(["APPLIED", "UNDER_REVIEW"]);
const SHORTLISTER_ROLES = new Set([
  CANONICAL_ROLES.RECRUITER_COMPANY_HR,
  CANONICAL_ROLES.COLLEGE_ADMIN,
  CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
  CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR,
  CANONICAL_ROLES.SUPER_ADMIN,
]);
const MAX_BULK_SHORTLIST_BATCH = 200;

async function assertCanShortlistApplication(application, actor, body = {}) {
  const canonicalRole = normalizeRole(actor?.canonicalRole || actor?.role);
  if (!actor || !canonicalRole || !SHORTLISTER_ROLES.has(canonicalRole)) {
    throw new UnauthorizedError("You are not authorized to shortlist applications");
  }

  if (canonicalRole === CANONICAL_ROLES.RECRUITER_COMPANY_HR) {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requiredPermission: RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
      mode: "write",
    });
    if (body?.companyId && String(body.companyId) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied: company scope mismatch");
    }
    const rawJobCompany =
      application.job_id?.job_company_id?._id ||
      application.job_id?.job_company_id ||
      null;
    const jobCompanyId = rawJobCompany ? String(rawJobCompany) : null;
    if (!jobCompanyId || jobCompanyId !== ctx.effectiveCompanyId) {
      throw new UnauthorizedError(
        "Access denied: cannot shortlist applications belonging to another company",
      );
    }
    return;
  }

  if (
    canonicalRole === CANONICAL_ROLES.COLLEGE_ADMIN ||
    canonicalRole === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER ||
    canonicalRole === CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR
  ) {
    const student = await tbl_student
      .findById(application.student_id)
      .select("_id institute_id college_id degree_id branch_id is_deleted")
      .lean();
    if (!student || student.is_deleted) {
      throw new NotFoundError("Student associated with application not found");
    }
    const stuInst = resolveCanonicalStudentInstituteId(student);
    if (canonicalRole === CANONICAL_ROLES.COLLEGE_ADMIN) {
      if (body?.instituteId && String(body.instituteId) !== String(actor.userId)) {
        throw new UnauthorizedError("Access denied: institute scope mismatch");
      }
      if (!stuInst || String(stuInst) !== String(actor.userId)) {
        throw new UnauthorizedError("Access denied: student does not belong to your institute");
      }
      return;
    }
    if (canonicalRole === CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR) {
      if (!hasAllPermissions(actor.permissions || [], [PERMISSIONS.DEPARTMENT_DRIVE_COORDINATE])) {
        throw new UnauthorizedError("Missing DEPARTMENT_DRIVE_COORDINATE permission");
      }
      const actorCollegeId = actor.scope?.collegeId ? String(actor.scope.collegeId) : null;
      if (!actorCollegeId || !stuInst || String(stuInst) !== actorCollegeId) {
        throw new UnauthorizedError("Access denied: cross-college access denied");
      }
      const deptIds = Array.isArray(actor.scope?.departmentIds) ? actor.scope.departmentIds.map(String) : [];
      const stuBranch = student.branch_id ? String(student.branch_id) : null;
      if (!stuBranch || !deptIds.includes(stuBranch)) {
        throw new UnauthorizedError("Access denied: cross-department access denied");
      }
      return;
    }
    const tpo = await tbl_tpo.findById(actor.userId);
    const tpoInst = resolveCanonicalTpoInstituteId(tpo);
    if (!tpo || !tpoInst || !stuInst || String(tpoInst) !== String(stuInst)) {
      throw new UnauthorizedError("Access denied: student does not belong to your institute");
    }
    if (
      tpo.tpo_degree_id &&
      student.degree_id &&
      String(tpo.tpo_degree_id) !== String(student.degree_id)
    ) {
      throw new UnauthorizedError("Access denied: student does not belong to your assigned degree");
    }
    if (body?.instituteId && String(body.instituteId) !== String(tpoInst)) {
      throw new UnauthorizedError("Access denied: institute scope mismatch");
    }
  }
}

export async function shortlistApplication({
  applicationId,
  actor,
  reason = null,
  revalidateEligibility = true,
  source = "SHORTLISTING",
  body = {},
}) {
  const canonicalRole = normalizeRole(actor?.canonicalRole || actor?.role);
  if (!actor || !canonicalRole || !SHORTLISTER_ROLES.has(canonicalRole)) {
    throw new UnauthorizedError("You are not authorized to shortlist applications");
  }
  if (!applicationId || !mongoose.Types.ObjectId.isValid(applicationId)) {
    throw new BadRequestError("Invalid application ID");
  }

  const application = await tbl_application.findById(applicationId).populate("job_id");
  if (!application) {
    throw new NotFoundError("Application not found");
  }

  await assertCanShortlistApplication(application, actor, body);

  const currentStatus = deriveCanonicalApplicationStatus(application);

  // No-op idempotency: already SHORTLISTED must not create duplicate history or notifications
  if (currentStatus === "SHORTLISTED") {
    return {
      success: true,
      alreadyShortlisted: true,
      changed: false,
      msg: "Application is already shortlisted.",
      application,
      historyEntry: null,
    };
  }

  if (!SHORTLISTABLE_STATUSES.has(currentStatus)) {
    const err = new ConflictError(
      `Application in ${currentStatus} status cannot be shortlisted.`,
    );
    err.code = "INVALID_STATUS";
    throw err;
  }

  // Respect existing S4 Eligibility Engine (unless frozen override already granted)
  if (
    revalidateEligibility &&
    application.job_id &&
    typeof application.job_id === "object" &&
    application.eligibility_status !== "OVERRIDDEN"
  ) {
    const elig = await evaluateJobApplicationEligibility(
      application.job_id,
      application.student_id,
    );
    if (!elig?.eligible) {
      const err = new ConflictError(
        "Application cannot be shortlisted because eligibility requirements are no longer satisfied.",
      );
      err.code = "ELIGIBILITY_NOT_MET";
      throw err;
    }
  }

  const normalizedReason =
    reason !== null && reason !== undefined && String(reason).trim() !== ""
      ? String(reason).trim()
      : null;
  if (normalizedReason && normalizedReason.length > 1000) {
    throw new BadRequestError("Shortlist reason must be 1000 characters or fewer");
  }

  const result = await transitionApplicationStatus({
    application,
    targetStatus: "SHORTLISTED",
    actor,
    reason: normalizedReason,
    extraUpdates: normalizedReason ? { company_reason: normalizedReason } : {},
    source,
    skipAutoNotification: true,
  });

  // Audit & notifications ONLY after atomic transition + S6-04 history commit
  recordAuditLog({
    actorId: actor.userId,
    actorRole: actor.role,
    targetUserId: application.student_id,
    targetModel: "tbl_application",
    targetId: application._id,
    companyId: application.job_id?.job_company_id || null,
    instituteId: application.institute_id || null,
    action: "APPLICATION_SHORTLISTED",
    relatedEntityType: "tbl_application",
    relatedEntityId: application._id,
    previousValues: { canonical_status: currentStatus },
    newValues: {
      canonical_status: "SHORTLISTED",
      reason: normalizedReason,
    },
  }).catch(() => {});

  if (result.changed) {
    if (application.institute_id) {
      dispatchApplicationNotification({
        instituteId: application.institute_id,
        applicationId: application._id,
        driveId: application.placement_drive_id || null,
        eventType: "APPLICATION_SHORTLISTED",
        recipients: [{ userId: String(application.student_id), role: "Student" }],
        context: {
          opportunityId: application.job_id?._id || application.job_id || null,
          jobTitle: application.job_id?.job_title || "Opportunity",
          previousStatus: currentStatus,
          newStatus: "SHORTLISTED",
        },
        idempotencySuffix: `shortlist-${application._id}`,
      }).catch(() => {});
    }
    if (application.placement_drive_id && application.institute_id) {
      dispatchDriveNotification({
        instituteId: application.institute_id,
        driveId: application.placement_drive_id,
        eventType: "DRIVE_STAGE_RESULT_UPDATED",
        recipients: [{ userId: String(application.student_id), role: "Student" }],
        context: { stageName: "Shortlisted", result: "SHORTLISTED" },
        idempotencySuffix: `shortlist-${application._id}`,
      }).catch(() => {});
    } else if (
      mongoose.connection.readyState === 1 ||
      Notification.create !== mongoose.Model.create
    ) {
      Notification.create({
        institute_id: application.institute_id || null,
        drive_id: null,
        recipient_id: application.student_id,
        recipient_role: "Student",
        event_type: "APPLICATION_SHORTLISTED",
        channel: "IN_APP",
        title: "Application Shortlisted",
        message: `You have been shortlisted for ${application.job_id?.job_title || "an opportunity"}.`,
        status: "SENT",
        idempotency_key: `shortlist-${application._id}`,
      }).catch(() => {});
    }
  }

  return {
    success: true,
    alreadyShortlisted: false,
    changed: result.changed,
    msg: "Application shortlisted successfully.",
    application: result.application,
    historyEntry: result.historyEntry,
  };
}

export async function bulkShortlistApplications({
  applicationIds,
  actor,
  reason = null,
  revalidateEligibility = true,
}) {
  const canonicalRole = normalizeRole(actor?.canonicalRole || actor?.role);
  if (!actor || !canonicalRole || !SHORTLISTER_ROLES.has(canonicalRole)) {
    throw new UnauthorizedError("You are not authorized to shortlist applications");
  }
  if (!Array.isArray(applicationIds) || applicationIds.length === 0) {
    throw new BadRequestError("applicationIds must be a non-empty array");
  }

  const uniqueIds = [...new Set(applicationIds.map((id) => String(id).trim()).filter(Boolean))];
  if (uniqueIds.length > MAX_BULK_SHORTLIST_BATCH) {
    throw new BadRequestError(
      `Cannot shortlist more than ${MAX_BULK_SHORTLIST_BATCH} applications in a single batch`,
    );
  }

  let shortlisted = 0;
  let alreadyShortlisted = 0;
  let failed = 0;
  const results = [];

  for (const appId of uniqueIds) {
    try {
      const outcome = await shortlistApplication({
        applicationId: appId,
        actor,
        reason,
        revalidateEligibility,
      });
      if (outcome.alreadyShortlisted) {
        alreadyShortlisted += 1;
        results.push({
          applicationId: appId,
          status: "ALREADY_SHORTLISTED",
        });
      } else {
        shortlisted += 1;
        results.push({
          applicationId: appId,
          status: "SHORTLISTED",
        });
      }
    } catch (err) {
      failed += 1;
      results.push({
        applicationId: appId,
        status: "FAILED",
        code: err.code || "SHORTLIST_FAILED",
        error: err.message,
      });
    }
  }

  return {
    success: true,
    shortlisted,
    alreadyShortlisted,
    failed,
    results,
  };
}

// ---------------------------------------------------------------------------
// S6-07 — Bulk Status Updates (Centralized Lifecycle + S6-04/05/06 Integration)
// ---------------------------------------------------------------------------

export const BULK_UPDATABLE_STATUSES = [
  "UNDER_REVIEW",
  "SHORTLISTED",
  "INTERVIEW",
  "SELECTED",
  "REJECTED",
  "ON_HOLD",
];
const MAX_BULK_STATUS_BATCH = 200;

export async function bulkUpdateApplicationStatus({
  applicationIds,
  targetStatus,
  actor,
  reason = null,
  revalidateEligibility = true,
  body = {},
}) {
  const canonicalRole = normalizeRole(actor?.canonicalRole || actor?.role);
  if (!actor || !canonicalRole || !SHORTLISTER_ROLES.has(canonicalRole)) {
    throw new UnauthorizedError("You are not authorized to bulk-update application statuses");
  }
  if (!Array.isArray(applicationIds) || applicationIds.length === 0) {
    throw new BadRequestError("applicationIds must be a non-empty array");
  }

  const normalizedTarget = String(targetStatus || "").trim().toUpperCase();
  if (!BULK_UPDATABLE_STATUSES.includes(normalizedTarget)) {
    throw new BadRequestError(
      `Invalid or unsupported bulk target status: ${targetStatus}`,
    );
  }

  const normalizedReason =
    reason !== null && reason !== undefined && String(reason).trim() !== ""
      ? String(reason).trim()
      : null;
  if (normalizedReason && normalizedReason.length > 1000) {
    throw new BadRequestError("Reason must be 1000 characters or fewer");
  }

  // Never trust client-supplied companyId / instituteId / studentId / changedBy
  if (body?.studentId || body?.student_id) {
    throw new UnauthorizedError("Cannot specify studentId in bulk status update");
  }

  const uniqueIds = [...new Set(applicationIds.map((id) => String(id).trim()).filter(Boolean))];
  if (uniqueIds.length === 0) {
    throw new BadRequestError("applicationIds must contain at least one valid ID");
  }
  if (uniqueIds.length > MAX_BULK_STATUS_BATCH) {
    throw new BadRequestError(
      `Cannot update more than ${MAX_BULK_STATUS_BATCH} applications in a single batch`,
    );
  }

  const bulkOperationId = `BULK-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const updated = [];
  const alreadyInTargetStatus = [];
  const failed = [];
  const results = [];

  for (const appId of uniqueIds) {
    try {
      if (!mongoose.Types.ObjectId.isValid(appId)) {
        throw new BadRequestError("Invalid application ID");
      }

      // Reuse S6-06 shortlisting rules when target is SHORTLISTED
      if (normalizedTarget === "SHORTLISTED") {
        const sOutcome = await shortlistApplication({
          applicationId: appId,
          actor,
          reason: normalizedReason,
          revalidateEligibility,
          source: "BULK_STATUS_UPDATE",
          body,
        });
        if (sOutcome.alreadyShortlisted) {
          alreadyInTargetStatus.push(appId);
          results.push({ applicationId: appId, status: "ALREADY_IN_TARGET_STATUS" });
        } else {
          updated.push(appId);
          results.push({ applicationId: appId, status: "SHORTLISTED" });
        }
        continue;
      }

      const application = await tbl_application.findById(appId).populate("job_id");
      if (!application) {
        throw new NotFoundError("Application not found");
      }

      await assertCanShortlistApplication(application, actor, body);

      const currentStatus = deriveCanonicalApplicationStatus(application);
      if (currentStatus === normalizedTarget) {
        alreadyInTargetStatus.push(appId);
        results.push({ applicationId: appId, status: "ALREADY_IN_TARGET_STATUS" });
        continue;
      }

      const tResult = await transitionApplicationStatus({
        application,
        targetStatus: normalizedTarget,
        actor,
        reason: normalizedReason,
        extraUpdates: normalizedReason ? { company_reason: normalizedReason } : {},
        source: "BULK_STATUS_UPDATE",
        skipAutoNotification: true,
      });

      if (tResult.changed) {
        updated.push(appId);
        results.push({ applicationId: appId, status: normalizedTarget });

        const mappedEvent =
          normalizedTarget === "SELECTED"
            ? "APPLICATION_SELECTED"
            : normalizedTarget === "REJECTED"
              ? "APPLICATION_REJECTED"
              : normalizedTarget === "INTERVIEW"
                ? "APPLICATION_STAGE_CHANGED"
                : "APPLICATION_STATUS_CHANGED";

        if (application.institute_id) {
          dispatchApplicationNotification({
            instituteId: application.institute_id,
            applicationId: application._id,
            driveId: application.placement_drive_id || null,
            eventType: mappedEvent,
            recipients: [{ userId: String(application.student_id), role: "Student" }],
            context: {
              opportunityId: application.job_id?._id || application.job_id || null,
              jobTitle: application.job_id?.job_title || "Opportunity",
              previousStatus: currentStatus,
              newStatus: normalizedTarget,
            },
            idempotencySuffix: `bulk-${bulkOperationId}-${appId}`,
          }).catch(() => {});
        }

        // Notify student only after atomic commit
        if (application.placement_drive_id && application.institute_id) {
          dispatchDriveNotification({
            instituteId: application.institute_id,
            driveId: application.placement_drive_id,
            eventType: "DRIVE_STAGE_RESULT_UPDATED",
            recipients: [{ userId: String(application.student_id), role: "Student" }],
            context: { stageName: normalizedTarget, result: normalizedTarget },
            idempotencySuffix: `bulk-${bulkOperationId}-${appId}`,
          }).catch(() => {});
        } else if (
          mongoose.connection.readyState === 1 ||
          Notification.create !== mongoose.Model.create
        ) {
          Notification.create({
            institute_id: application.institute_id || null,
            drive_id: null,
            recipient_id: application.student_id,
            recipient_role: "Student",
            event_type: `APPLICATION_${normalizedTarget}`,
            channel: "IN_APP",
            title: "Application Status Updated",
            message: `Your application status for ${application.job_id?.job_title || "an opportunity"} is now ${normalizedTarget}.`,
            status: "SENT",
            idempotency_key: `bulk-${bulkOperationId}-${appId}`,
          }).catch(() => {});
        }
      }
    } catch (err) {
      failed.push({
        applicationId: appId,
        code: err.code || "BULK_UPDATE_FAILED",
        reason: err.message,
      });
      results.push({
        applicationId: appId,
        status: "FAILED",
        code: err.code || "BULK_UPDATE_FAILED",
        error: err.message,
      });
    }
  }

  // Grouped bulk audit record when any real updates occurred
  if (updated.length > 0) {
    recordAuditLog({
      actorId: actor.userId,
      actorRole: actor.role,
      targetModel: "tbl_application",
      action: "APPLICATION_BULK_STATUS_UPDATED",
      relatedEntityType: "tbl_application",
      newValues: {
        bulkOperationId,
        targetStatus: normalizedTarget,
        updatedCount: updated.length,
        alreadyInTargetStatusCount: alreadyInTargetStatus.length,
        failedCount: failed.length,
        updatedIds: updated,
        reason: normalizedReason,
      },
    }).catch(() => {});
  }

  return {
    success: updated.length > 0 || alreadyInTargetStatus.length > 0,
    bulkOperationId,
    targetStatus: normalizedTarget,
    updatedCount: updated.length,
    alreadyInTargetStatusCount: alreadyInTargetStatus.length,
    failedCount: failed.length,
    updated,
    alreadyInTargetStatus,
    failed,
    results,
  };
}

// ---------------------------------------------------------------------------
// S6-09 — TPO / Institution Application Management
// ---------------------------------------------------------------------------

const INSTITUTION_ROLES = new Set(["College", "TPO", "Admin"]);

export async function resolveInstitutionActorScope(user, query = {}) {
  if (!user || !user.role || !INSTITUTION_ROLES.has(user.role)) {
    throw new UnauthorizedError("Access denied: institutional placement role required");
  }
  if (user.role === "College") {
    return { instituteId: String(user.userId), degreeId: null, role: "College" };
  }
  if (user.role === "TPO") {
    const tpo = await tbl_tpo.findById(user.userId);
    if (!tpo) {
      throw new NotFoundError("TPO not found");
    }
    const tpoInstId = resolveCanonicalTpoInstituteId(tpo);
    if (!tpoInstId) {
      throw new UnauthorizedError("TPO institute scope is not configured");
    }
    return {
      instituteId: String(tpoInstId),
      degreeId: tpo.tpo_degree_id ? String(tpo.tpo_degree_id) : null,
      role: "TPO",
    };
  }
  return {
    instituteId: query?.instituteId && mongoose.Types.ObjectId.isValid(query.instituteId)
      ? String(query.instituteId)
      : null,
    degreeId: null,
    role: "Admin",
  };
}

function sanitizeInstitutionApplicationRow(appObj) {
  const plain = typeof appObj?.toObject === "function" ? appObj.toObject() : { ...appObj };
  const canonical = deriveCanonicalApplicationStatus(plain);
  const student = plain.student_id || {};
  if (student && typeof student === "object") {
    delete student.student_password;
    delete student.password;
  }
  const drive = plain.placement_drive_id && typeof plain.placement_drive_id === "object"
    ? plain.placement_drive_id
    : null;
  let currentStage = null;
  if (drive && Array.isArray(drive.registrations) && student?._id) {
    const reg = drive.registrations.find((r) => String(r.student_id) === String(student._id));
    if (reg?.current_stage_name) currentStage = reg.current_stage_name;
    else if (Array.isArray(reg?.stage_history) && reg.stage_history.length > 0) {
      currentStage = reg.stage_history[reg.stage_history.length - 1]?.stage_name || null;
    }
  }
  const job = plain.job_id && typeof plain.job_id === "object" ? plain.job_id : null;
  const opportunityType = drive
    ? "Placement Drive"
    : String(job?.job_type || "").toLowerCase().includes("intern")
      ? "Internship"
      : "Job";

  return {
    _id: plain._id,
    student_id: student,
    job_id: job,
    placement_drive_id: drive
      ? {
          _id: drive._id,
          name: drive.name || drive.title,
          status: drive.status,
          recruitment_stages: drive.recruitment_stages || [],
        }
      : plain.placement_drive_id || null,
    institute_id: plain.institute_id || null,
    canonical_status: canonical,
    application_status: plain.application_status,
    final_result: plain.final_result,
    round_status: plain.round_status,
    eligibility_status: plain.eligibility_status || "ELIGIBLE",
    eligibility_rule_version: plain.eligibility_rule_version ?? null,
    resume_id: plain.resume_id || null,
    resume_source_type: plain.resume_source_type || null,
    submitted_resume_snapshot: plain.submitted_resume_snapshot || null,
    withdrawn_at: plain.withdrawn_at || null,
    withdrawal_reason: plain.withdrawal_reason || null,
    current_stage: currentStage,
    opportunity_type: opportunityType,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
  };
}

export async function listInstitutionApplications(user, query = {}) {
  const scope = await resolveInstitutionActorScope(user, query);

  const studentQuery = {};
  if (scope.instituteId) {
    studentQuery.$or = [
      { institute_id: scope.instituteId },
      { college_id: scope.instituteId },
    ];
  }
  if (scope.degreeId) {
    studentQuery.degree_id = scope.degreeId;
  } else if (query.courseId && mongoose.Types.ObjectId.isValid(query.courseId)) {
    studentQuery.degree_id = query.courseId;
  }
  if (query.departmentId && mongoose.Types.ObjectId.isValid(query.departmentId)) {
    studentQuery.branch_id = query.departmentId;
  }
  if (query.batch) {
    studentQuery.batch = String(query.batch).trim();
  }

  const stuQueryObj = tbl_student.find(studentQuery);
  const students =
    typeof stuQueryObj?.select === "function"
      ? await stuQueryObj.select("_id").lean()
      : await stuQueryObj;
  const studentIds = (students || []).map((s) => s._id);

  if (studentIds.length === 0) {
    return {
      applications: [],
      summary: { total: 0, active: 0, shortlisted: 0, interview: 0, selected: 0, rejected: 0, withdrawn: 0 },
      pagination: { page: 1, limit: 20, total: 0, hasNext: false },
    };
  }

  const appQueryObj = tbl_application.find({ student_id: { $in: studentIds } });
  let rawApps;
  if (typeof appQueryObj?.populate === "function") {
    rawApps = await appQueryObj
      .populate({
        path: "student_id",
        select: "-student_password",
        populate: [
          { path: "college_id", select: "college_name" },
          { path: "university_id", select: "university_name" },
          { path: "degree_id", select: "degree_name" },
          { path: "branch_id", select: "branch_name" },
        ],
      })
      .populate({
        path: "job_id",
        populate: { path: "job_company_id", model: "tbl_company", select: "company_name display_name" },
      })
      .populate("placement_drive_id", "name title status recruitment_stages registrations")
      .sort("-createdAt");
  } else {
    rawApps = await appQueryObj;
  }

  const allSanitized = (rawApps || []).map(sanitizeInstitutionApplicationRow);

  const summary = {
    total: allSanitized.length,
    active: allSanitized.filter((a) => ["APPLIED", "UNDER_REVIEW", "ON_HOLD"].includes(a.canonical_status)).length,
    shortlisted: allSanitized.filter((a) => a.canonical_status === "SHORTLISTED").length,
    interview: allSanitized.filter((a) => a.canonical_status === "INTERVIEW").length,
    selected: allSanitized.filter((a) => a.canonical_status === "SELECTED").length,
    rejected: allSanitized.filter((a) => a.canonical_status === "REJECTED").length,
    withdrawn: allSanitized.filter((a) => a.canonical_status === "WITHDRAWN").length,
  };

  let filtered = allSanitized;

  if (query.status && String(query.status).toLowerCase() !== "all") {
    const targetSt = String(query.status).trim().toUpperCase();
    filtered = filtered.filter((a) => a.canonical_status === targetSt);
  }
  if (query.opportunityType && String(query.opportunityType).toLowerCase() !== "all") {
    const targetType = String(query.opportunityType).trim().toLowerCase();
    filtered = filtered.filter((a) => a.opportunity_type.toLowerCase() === targetType);
  }
  if (query.companyId && mongoose.Types.ObjectId.isValid(query.companyId)) {
    filtered = filtered.filter(
      (a) => String(a.job_id?.job_company_id?._id || a.job_id?.job_company_id || "") === String(query.companyId),
    );
  }
  if (query.driveId && mongoose.Types.ObjectId.isValid(query.driveId)) {
    filtered = filtered.filter(
      (a) => String(a.placement_drive_id?._id || a.placement_drive_id || "") === String(query.driveId),
    );
  }
  if (query.eligibilityStatus && String(query.eligibilityStatus).toLowerCase() !== "all") {
    const targetElig = String(query.eligibilityStatus).trim().toUpperCase();
    filtered = filtered.filter((a) => String(a.eligibility_status || "").toUpperCase() === targetElig);
  }
  if (query.recruitmentStage && String(query.recruitmentStage).toLowerCase() !== "all") {
    const targetStage = String(query.recruitmentStage).trim().toLowerCase();
    filtered = filtered.filter((a) => String(a.current_stage || "").toLowerCase() === targetStage);
  }
  if (query.search && String(query.search).trim() !== "") {
    const q = String(query.search).trim().toLowerCase();
    filtered = filtered.filter((a) => {
      const stu = a.student_id || {};
      const job = a.job_id || {};
      const comp = job.job_company_id || {};
      const drive = a.placement_drive_id || {};
      return (
        String(a._id || "").toLowerCase().includes(q) ||
        String(stu.student_name || "").toLowerCase().includes(q) ||
        String(stu.student_email || "").toLowerCase().includes(q) ||
        String(stu.enrollment_no || "").toLowerCase().includes(q) ||
        String(comp.company_name || "").toLowerCase().includes(q) ||
        String(job.job_title || "").toLowerCase().includes(q) ||
        String(drive.name || "").toLowerCase().includes(q)
      );
    });
  }

  const sortKey = String(query.sort || "newest").toLowerCase();
  filtered.sort((a, b) => {
    if (sortKey === "oldest") return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
    if (sortKey === "updated") return new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0);
    if (sortKey === "student_name") {
      return String(a.student_id?.student_name || "").localeCompare(String(b.student_id?.student_name || ""));
    }
    if (sortKey === "company") {
      return String(a.job_id?.job_company_id?.company_name || "").localeCompare(
        String(b.job_id?.job_company_id?.company_name || ""),
      );
    }
    if (sortKey === "status") {
      return String(a.canonical_status || "").localeCompare(String(b.canonical_status || ""));
    }
    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });

  const safePage = Math.max(1, Number(query.page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const total = filtered.length;
  const start = (safePage - 1) * safeLimit;
  const paged = filtered.slice(start, start + safeLimit);

  return {
    applications: paged,
    summary,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      hasNext: start + safeLimit < total,
    },
  };
}

export async function getInstitutionApplicationDetail(applicationId, user) {
  if (!applicationId || !mongoose.Types.ObjectId.isValid(applicationId)) {
    throw new BadRequestError("Invalid application ID");
  }
  const scope = await resolveInstitutionActorScope(user);

  const q = tbl_application.findById(applicationId);
  const app =
    typeof q?.populate === "function"
      ? await q
          .populate({
            path: "student_id",
            select: "-student_password",
            populate: [
              { path: "college_id", select: "college_name" },
              { path: "degree_id", select: "degree_name" },
              { path: "branch_id", select: "branch_name" },
            ],
          })
          .populate({
            path: "job_id",
            populate: { path: "job_company_id", model: "tbl_company", select: "company_name display_name" },
          })
          .populate("placement_drive_id", "name title status recruitment_stages registrations")
      : await q;

  if (!app) {
    throw new NotFoundError("Application not found");
  }

  const student =
    app.student_id && typeof app.student_id === "object" && app.student_id._id
      ? app.student_id
      : await tbl_student.findById(app.student_id).select("-student_password").lean();

  const stuInst = student ? resolveCanonicalStudentInstituteId(student) : null;
  if (scope.instituteId && (!stuInst || String(stuInst) !== String(scope.instituteId))) {
    throw new UnauthorizedError("Access denied: application does not belong to your institute");
  }
  if (
    scope.degreeId &&
    student?.degree_id &&
    String(student.degree_id._id || student.degree_id) !== String(scope.degreeId)
  ) {
    throw new UnauthorizedError("Access denied: application is outside your assigned degree scope");
  }

  return {
    success: true,
    application: sanitizeInstitutionApplicationRow(app),
  };
}

/**
 * Step 6 Remediation: Strictly authorized, query-scoped job application lookup for legacy GET /api/application/:id.
 */
export async function getAuthorizedJobApplications(jobId, actor) {
  if (!actor || !actor.userId) {
    throw new UnauthenticatedError("Authentication required");
  }
  if (!jobId || !mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid job ID");
  }

  const job = await tbl_jobpost.findById(jobId);
  if (!job) {
    throw new NotFoundError("Opportunity not found");
  }

  const filter = { job_id: job._id };
  let tpoDegreeId = null;

  if (actor.role === "Student") {
    filter.student_id = actor.userId;
  } else if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
      mode: "read",
    });
    const jobCompanyId = job.job_company_id ? String(job.job_company_id) : null;
    if (!jobCompanyId || jobCompanyId !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied: opportunity does not belong to your company");
    }
  } else if (actor.role === "College") {
    const collegeInstId = actor.instituteId || actor.collegeId || actor.college_id || actor.userId;
    if (!collegeInstId) {
      throw new UnauthorizedError("College institute scope is not configured");
    }
    if (job.institute_id && String(job.institute_id) !== String(collegeInstId)) {
      throw new UnauthorizedError("Access denied: cross-institute opportunity access blocked");
    }
    filter.institute_id = collegeInstId;
  } else if (actor.role === "TPO") {
    const tpo = await tbl_tpo.findById(actor.userId);
    const tpoInstId = tpo ? resolveCanonicalTpoInstituteId(tpo) : null;
    if (!tpo || !tpoInstId) {
      throw new UnauthorizedError("TPO institute scope is not configured");
    }
    if (job.institute_id && String(job.institute_id) !== String(tpoInstId)) {
      throw new UnauthorizedError("Access denied: cross-institute opportunity access blocked");
    }
    filter.institute_id = tpoInstId;
    tpoDegreeId = tpo.tpo_degree_id || null;
  } else if (actor.role !== "Admin") {
    throw new UnauthorizedError("Access denied: unauthorized role");
  }

  const q = tbl_application.find(filter);
  const applications =
    typeof q?.populate === "function"
      ? await q
          .populate({
            path: "student_id",
            select: "-student_password",
            populate: [
              { path: "college_id", select: "college_name" },
              { path: "university_id", select: "university_name" },
              { path: "degree_id", select: "degree_name" },
              { path: "branch_id", select: "branch_name" },
            ],
          })
          .sort("-createdAt")
      : await q;

  let scoped = Array.isArray(applications) ? applications : [];
  if (tpoDegreeId) {
    scoped = scoped.filter(
      (app) =>
        app.student_id &&
        app.student_id.degree_id &&
        String(app.student_id.degree_id._id || app.student_id.degree_id) === String(tpoDegreeId),
    );
  }

  return scoped;
}
