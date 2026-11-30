/**
 * S3-01 — Job Lifecycle Management
 * Centralized Job Lifecycle State Machine & Authorization Service.
 *
 * Reuses:
 * - resolveCompanyRecruitmentActor (company/recruiter RBAC & ownership)
 * - recordAuditLog (audit trail + S2-05 company activity timeline)
 * - companyHiringHistoryService.finalizeFromJob (S2-07 hiring history)
 */

import mongoose from "mongoose";
import tbl_jobpost from "./job.model.js";
import tbl_company from "../company/company.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_college from "../college/college.model.js";
import tbl_admin from "../auth/admin.model.js";
import tbl_application from "../application/application.model.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  UnprocessableEntityError,
} from "../../errors/customErrors.js";
import {
  COMPANY_MASTER_STATUS,
  JOB_CLOSURE_REASONS,
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  JOB_LIFECYCLE_TRANSITIONS,
  JOB_TYPE,
  RECRUITER_PERMISSIONS,
  STATUS,
} from "../../utils/constants.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import { recordAuditLog, sanitizeAuditValues } from "../audit/audit.service.js";
import { companyHiringHistoryService } from "../companyHiringHistory/companyHiringHistory.service.js";

// ---------------------------------------------------------------------------
// Action → target status & policy metadata
// ---------------------------------------------------------------------------

export const JOB_ACTION_POLICY = Object.freeze({
  [JOB_LIFECYCLE_ACTIONS.SUBMIT_APPROVAL]: {
    targetStatus: JOB_LIFECYCLE_STATUS.REVIEW,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
    requiresReason: false,
    auditAction: "JOB_SUBMITTED",
  },
  [JOB_LIFECYCLE_ACTIONS.SUBMIT_REVIEW]: {
    targetStatus: JOB_LIFECYCLE_STATUS.REVIEW,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
    requiresReason: false,
    auditAction: "JOB_SUBMITTED",
  },
  [JOB_LIFECYCLE_ACTIONS.APPROVE]: {
    targetStatus: JOB_LIFECYCLE_STATUS.APPROVED,
    allowedRoles: ["Admin", "TPO", "College"],
    recruiterPermission: null,
    requiresReason: false,
    auditAction: "JOB_APPROVED",
  },
  [JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES]: {
    targetStatus: JOB_LIFECYCLE_STATUS.DRAFT,
    allowedRoles: ["Admin", "TPO", "College"],
    recruiterPermission: null,
    requiresReason: true,
    auditAction: "JOB_CHANGES_REQUESTED",
  },
  [JOB_LIFECYCLE_ACTIONS.REJECT]: {
    targetStatus: JOB_LIFECYCLE_STATUS.DRAFT,
    allowedRoles: ["Admin", "TPO", "College"],
    recruiterPermission: null,
    requiresReason: true,
    auditAction: "JOB_REJECTED",
  },
  [JOB_LIFECYCLE_ACTIONS.PUBLISH]: {
    targetStatus: JOB_LIFECYCLE_STATUS.PUBLISHED,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.PUBLISH_JOBS,
    requiresReason: false,
    idempotent: true,
    auditAction: "JOB_PUBLISHED",
  },
  [JOB_LIFECYCLE_ACTIONS.UNPUBLISH]: {
    targetStatus: JOB_LIFECYCLE_STATUS.PAUSED,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.PUBLISH_JOBS,
    requiresReason: false,
    idempotent: false,
    auditAction: "JOB_UNPUBLISHED",
  },
  [JOB_LIFECYCLE_ACTIONS.REPUBLISH]: {
    targetStatus: JOB_LIFECYCLE_STATUS.PUBLISHED,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.PUBLISH_JOBS,
    requiresReason: false,
    idempotent: false,
    requiredFromStates: [JOB_LIFECYCLE_STATUS.PAUSED],
    auditAction: "JOB_REPUBLISHED",
  },
  [JOB_LIFECYCLE_ACTIONS.PAUSE]: {
    targetStatus: JOB_LIFECYCLE_STATUS.PAUSED,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.PUBLISH_JOBS,
    requiresReason: false,
    auditAction: "JOB_PAUSED",
  },
  [JOB_LIFECYCLE_ACTIONS.RESUME]: {
    targetStatus: JOB_LIFECYCLE_STATUS.PUBLISHED,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.PUBLISH_JOBS,
    requiresReason: false,
    auditAction: "JOB_RESUMED",
  },
  [JOB_LIFECYCLE_ACTIONS.CLOSE]: {
    targetStatus: JOB_LIFECYCLE_STATUS.CLOSED,
    allowedRoles: ["Admin", "Company", "Recruiter", "TPO"],
    recruiterPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
    requiresReason: true,
    auditAction: "JOB_CLOSED",
  },
  [JOB_LIFECYCLE_ACTIONS.COMPLETE_HIRING]: {
    targetStatus: JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
    allowedRoles: ["Admin", "Company", "Recruiter", "TPO"],
    recruiterPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
    requiresReason: false,
    auditAction: "JOB_HIRING_COMPLETED",
  },
  [JOB_LIFECYCLE_ACTIONS.CANCEL]: {
    targetStatus: JOB_LIFECYCLE_STATUS.CANCELLED,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
    requiresReason: true,
    auditAction: "JOB_CANCELLED",
  },
  [JOB_LIFECYCLE_ACTIONS.EXPIRE]: {
    targetStatus: JOB_LIFECYCLE_STATUS.EXPIRED,
    allowedRoles: ["Admin", "System"],
    recruiterPermission: null,
    requiresReason: false,
    idempotent: true,
    auditAction: "JOB_EXPIRED",
  },
  [JOB_LIFECYCLE_ACTIONS.ARCHIVE]: {
    targetStatus: JOB_LIFECYCLE_STATUS.ARCHIVED,
    allowedRoles: ["Admin", "Company", "Recruiter"],
    recruiterPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
    requiresReason: false,
    auditAction: "JOB_ARCHIVED",
  },
});

const PROTECTED_JOB_UPDATE_FIELDS = Object.freeze([
  "_id",
  "__v",
  "createdAt",
  "updatedAt",
  "job_company_id",
  "created_by_user_id",
  "created_by_role",
  "lifecycle_version",
  "lifecycle_history",
  "lifecycle_status",
  "published_at",
  "paused_at",
  "closed_at",
  "expired_at",
  "cancelled_at",
  "archived_at",
  "approved_by",
  "approved_at",
  "published_by",
  "closed_by",
  "closed_at",
  "closure_reason",
  "closure_reason_code",
  "status_reason",
  "assigned_reviewer_id",
  "assigned_reviewer_role",
  "review_submitted_at",
  "reviewed_at",
  "reviewed_by",
  "reviewed_version",
  "review_decision",
  "review_comment",
  "internal_review_notes",
  "change_requested_by",
  "change_requested_at",
  "change_request_reason",
  "review_history",
  "institute_id",
]);

const CRITICAL_PUBLISHED_FIELDS = Object.freeze([
  "job_title",
  "job_desc",
  "job_type",
  "job_work_mode",
  "job_salary",
  "application_deadline",
]);

export const MATERIAL_APPROVAL_FIELDS = Object.freeze([
  ...CRITICAL_PUBLISHED_FIELDS,
  "openings_count",
  "stipend_amount",
  "job_location",
  "eligible_courses",
]);

export function hasMaterialApprovalFieldChanges(job, updatePayload = {}) {
  if (!job || !updatePayload || typeof updatePayload !== "object") return false;
  return MATERIAL_APPROVAL_FIELDS.some((field) => {
    if (updatePayload[field] === undefined) return false;
    const prevVal = job[field];
    const nextVal = updatePayload[field];
    if (prevVal instanceof Date || nextVal instanceof Date) {
      return new Date(prevVal || 0).getTime() !== new Date(nextVal || 0).getTime();
    }
    if (Array.isArray(prevVal) || Array.isArray(nextVal)) {
      return JSON.stringify(prevVal || []) !== JSON.stringify(nextVal || []);
    }
    return prevVal !== nextVal;
  });
}

// ---------------------------------------------------------------------------
// Pure Helpers
// ---------------------------------------------------------------------------

/**
 * Resolves effective lifecycle status with backward compatibility for legacy jobs
 * that only had `job_status` ("1" | "0").
 */
export function resolveEffectiveLifecycleStatus(job) {
  if (!job) return null;
  if (job.lifecycle_status === "PENDING_APPROVAL") {
    return JOB_LIFECYCLE_STATUS.REVIEW;
  }
  if (job.lifecycle_status && Object.values(JOB_LIFECYCLE_STATUS).includes(job.lifecycle_status)) {
    return job.lifecycle_status;
  }
  return job.job_status === STATUS.DEACTIVE
    ? JOB_LIFECYCLE_STATUS.CLOSED
    : JOB_LIFECYCLE_STATUS.PUBLISHED;
}

/**
 * Maps canonical lifecycle_status back to legacy job_status ("1" | "0")
 * so existing queries/students/Flutter remain 100% compatible.
 */
export function syncLegacyJobStatus(lifecycleStatus) {
  return lifecycleStatus === JOB_LIFECYCLE_STATUS.PUBLISHED ? STATUS.ACTIVE : STATUS.DEACTIVE;
}

/**
 * Parses deadline from either `application_deadline` (Date/ISO), legacy `job_reg_end_date` (string),
 * or a direct Date/string value. Date-only strings (`YYYY-MM-DD`) normalize to `23:59:59.999Z`.
 */
export function parseJobDeadline(jobOrValue) {
  const raw =
    jobOrValue && typeof jobOrValue === "object" && !(jobOrValue instanceof Date)
      ? jobOrValue.application_deadline || jobOrValue.job_reg_end_date || null
      : jobOrValue || null;
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  const str = String(raw).trim();
  if (!str) return null;
  const isoCandidate = /^\d{4}-\d{2}-\d{2}$/.test(str) ? `${str}T23:59:59.999Z` : str;
  const dt = new Date(isoCandidate);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

/**
 * S3-09: Authoritative application eligibility check returning specific error code.
 * Boundary is exclusive: `currentTime < deadline`.
 */
export function checkApplicationEligibility(job, now = new Date()) {
  if (!job) {
    return {
      eligible: false,
      code: "JOB_NOT_FOUND",
      message: "Opportunity not found",
    };
  }
  const effectiveStatus = resolveEffectiveLifecycleStatus(job);
  if (effectiveStatus !== JOB_LIFECYCLE_STATUS.PUBLISHED) {
    return {
      eligible: false,
      code: "APPLICATIONS_CLOSED",
      message: "This job opening is not accepting applications in its current lifecycle state",
    };
  }
  const deadline = parseJobDeadline(job);
  if (deadline && now.getTime() >= deadline.getTime()) {
    return {
      eligible: false,
      code: "APPLICATION_DEADLINE_PASSED",
      message: "Applications for this opportunity are now closed.",
    };
  }
  return { eligible: true, code: null, message: null, deadline };
}

/**
 * Returns true if the job is currently open for student applications.
 */
export function isJobAcceptingApplications(job, now = new Date()) {
  return checkApplicationEligibility(job, now).eligible;
}

/**
 * S3-11: Authoritative centralized publication eligibility check for public/student discovery.
 * Checks lifecycle state, application deadline, and populated company active status.
 */
export function isJobPubliclyDiscoverable(job, now = new Date()) {
  if (!job) return false;
  if (resolveEffectiveLifecycleStatus(job) !== JOB_LIFECYCLE_STATUS.PUBLISHED) {
    return false;
  }
  const deadline = parseJobDeadline(job);
  if (deadline && deadline.getTime() <= now.getTime()) {
    return false;
  }
  if (job.job_company_id && typeof job.job_company_id === "object" && job.job_company_id.lifecycle_status) {
    if (job.job_company_id.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE) {
      return false;
    }
  }
  if (job.job_company_id && typeof job.job_company_id === "object" && job.job_company_id.company_status === STATUS.DEACTIVE) {
    return false;
  }
  return true;
}

/**
 * Strips protected fields & Mongo operator keys from update body.
 */
export function sanitizeJobUpdatePayload(body = {}) {
  if (!body || typeof body !== "object") return {};
  const cleaned = {};
  for (const [key, val] of Object.entries(body)) {
    if (key.startsWith("$")) continue;
    if (PROTECTED_JOB_UPDATE_FIELDS.includes(key)) continue;
    cleaned[key] = val;
  }
  return cleaned;
}

/**
 * Validates state-based editing rules before updating job fields.
 */
export function assertCanEditJobInState(job, actor, rawUpdatePayload = {}) {
  const currentStatus = resolveEffectiveLifecycleStatus(job);

  if (currentStatus === JOB_LIFECYCLE_STATUS.ARCHIVED) {
    throw new ConflictError("Archived jobs are read-only and cannot be edited");
  }

  if (currentStatus === JOB_LIFECYCLE_STATUS.REVIEW && actor?.role !== "Admin") {
    throw new ConflictError(
      "Cannot edit an opportunity while it is under REVIEW; request changes to return it to DRAFT first",
    );
  }

  if (
    [
      JOB_LIFECYCLE_STATUS.CLOSED,
      JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
      JOB_LIFECYCLE_STATUS.CANCELLED,
      JOB_LIFECYCLE_STATUS.EXPIRED,
    ].includes(currentStatus) &&
    actor?.role !== "Admin"
  ) {
    throw new ConflictError(
      `Cannot edit a job in ${currentStatus} state; only Admin corrections are allowed`,
    );
  }

  if (
    [JOB_LIFECYCLE_STATUS.PUBLISHED, JOB_LIFECYCLE_STATUS.APPROVED].includes(currentStatus) &&
    actor?.role !== "Admin"
  ) {
    const touchedCritical = CRITICAL_PUBLISHED_FIELDS.filter(
      (f) => rawUpdatePayload[f] !== undefined && rawUpdatePayload[f] !== job[f],
    );
    if (touchedCritical.length > 0) {
      throw new ConflictError(
        `Cannot modify critical fields (${touchedCritical.join(", ")}) while job is ${currentStatus}; return to draft or pause first`,
      );
    }
  }
}

/**
 * S3-02: Validates internship-specific dates, openings, and stipend consistency.
 */
export function validateInternshipDatesAndDetails(job, { strictPublish = false } = {}) {
  if (!job || job.job_type !== JOB_TYPE.INTERNSHIP) return;

  const startRaw = job.internship_start_date || null;
  const endRaw = job.internship_end_date || null;
  const deadline = parseJobDeadline(job);

  let startDate = null;
  if (startRaw) {
    startDate = startRaw instanceof Date ? startRaw : new Date(startRaw);
    if (Number.isNaN(startDate.getTime())) {
      throw new BadRequestError("Invalid internship start date");
    }
  }

  let endDate = null;
  if (endRaw) {
    endDate = endRaw instanceof Date ? endRaw : new Date(endRaw);
    if (Number.isNaN(endDate.getTime())) {
      throw new BadRequestError("Invalid internship end date");
    }
  }

  if (startDate && endDate && startDate.getTime() >= endDate.getTime()) {
    throw new BadRequestError("Internship start date must be strictly before internship end date");
  }

  if (deadline && startDate && deadline.getTime() > startDate.getTime()) {
    throw new BadRequestError("Application deadline cannot be after internship start date");
  }

  if (job.stipend_amount !== undefined && job.stipend_amount !== null && Number(job.stipend_amount) < 0) {
    throw new BadRequestError("Stipend amount cannot be negative");
  }

  if (strictPublish) {
    const rawOpenings =
      job.openings_count !== undefined && job.openings_count !== null
        ? Number(job.openings_count)
        : job.job_noofposition !== undefined && job.job_noofposition !== null && job.job_noofposition !== ""
          ? Number(job.job_noofposition)
          : null;
    if (rawOpenings !== null && (Number.isNaN(rawOpenings) || rawOpenings <= 0)) {
      throw new BadRequestError("Internship openings must be greater than zero before publishing");
    }
  }
}

/**
 * Validates required business fields & deadline before publishing/resuming a job.
 */
export function validateJobForPublish(job, company, now = new Date()) {
  if (!job) throw new NotFoundError("Job not found");
  if (!company) throw new NotFoundError("Associated company not found");

  const companyActive =
    company.lifecycle_status === COMPANY_MASTER_STATUS.ACTIVE ||
    (!company.lifecycle_status && company.company_status !== STATUS.DEACTIVE);

  if (!companyActive) {
    throw new BadRequestError("Cannot publish job: associated company is not active");
  }

  if (!job.job_title || String(job.job_title).trim().length < 3) {
    throw new BadRequestError("Job title is required (min 3 characters) before publishing");
  }
  if (!job.job_desc || String(job.job_desc).trim().length < 10) {
    throw new BadRequestError("Job description is required (min 10 characters) before publishing");
  }
  if (!job.job_work_mode) {
    throw new BadRequestError("Work mode is required before publishing");
  }

  const deadline = parseJobDeadline(job);
  if (deadline && deadline.getTime() <= now.getTime()) {
    throw new BadRequestError("Application deadline must be in the future to publish or resume");
  }

  if (job.job_type === JOB_TYPE.INTERNSHIP) {
    validateInternshipDatesAndDetails(job, { strictPublish: true });
  }
}

/**
 * S3-03: Computes authoritative draft completeness & submission readiness.
 */
export function computeJobDraftReadiness(job) {
  if (!job) {
    return { ready: false, completenessPercent: 0, missingFields: ["job"], warnings: [] };
  }

  const checks = [
    {
      field: "job_title",
      ok: Boolean(job.job_title && String(job.job_title).trim().length >= 3),
    },
    {
      field: "job_desc",
      ok: Boolean(job.job_desc && String(job.job_desc).trim().length >= 10),
    },
    {
      field: "job_work_mode",
      ok: Boolean(job.job_work_mode),
    },
    {
      field: "job_type",
      ok: Boolean(job.job_type),
    },
  ];

  const warnings = [];
  if (!job.application_deadline && !job.job_reg_end_date) {
    warnings.push("application_deadline is recommended before publishing");
  }
  if (!job.job_skills || !String(job.job_skills).trim()) {
    warnings.push("job_skills helps match eligible candidates");
  }

  if (job.job_type === JOB_TYPE.INTERNSHIP) {
    const rawOpenings =
      job.openings_count !== undefined && job.openings_count !== null
        ? Number(job.openings_count)
        : job.job_noofposition !== undefined && job.job_noofposition !== null && job.job_noofposition !== ""
          ? Number(job.job_noofposition)
          : null;
    checks.push({
      field: "openings_count",
      ok: rawOpenings === null || (!Number.isNaN(rawOpenings) && rawOpenings > 0),
    });
  }

  const passed = checks.filter((c) => c.ok).length;
  const missingFields = checks.filter((c) => !c.ok).map((c) => c.field);
  const completenessPercent = Math.round((passed / checks.length) * 100);

  return {
    ready: missingFields.length === 0,
    completenessPercent,
    missingFields,
    warnings,
  };
}

/**
 * S3-03: Validates a draft before submitting for approval (DRAFT -> PENDING_APPROVAL).
 */
export function validateJobForSubmission(job, company, now = new Date()) {
  const readiness = computeJobDraftReadiness(job);
  if (!readiness.ready) {
    throw new UnprocessableEntityError(
      `Draft is incomplete and cannot be submitted. Missing: ${readiness.missingFields.join(", ")}`,
      "DRAFT_INCOMPLETE",
      { missingFields: readiness.missingFields },
    );
  }
  validateJobForPublish(job, company, now);
}

/**
 * S3-03: Enforces draft & non-public visibility rules for GET /jobs/:id.
 */
export async function assertCanViewJob(job, actor) {
  if (!job) throw new NotFoundError("Job not found");
  const effectiveStatus = resolveEffectiveLifecycleStatus(job);

  if (effectiveStatus === JOB_LIFECYCLE_STATUS.PUBLISHED) {
    if (!actor || actor.role === "Student") {
      if (!isJobPubliclyDiscoverable(job, new Date())) {
        // Allow students to view deadline-passed PUBLISHED jobs ONLY if they already applied
        const deadline = parseJobDeadline(job);
        const deadlineOnlyExpired =
          deadline &&
          deadline.getTime() <= Date.now() &&
          actor?.userId &&
          mongoose.Types.ObjectId.isValid(actor.userId) &&
          mongoose.Types.ObjectId.isValid(job._id);
        if (deadlineOnlyExpired) {
          const hasApplied = await tbl_application.exists({
            student_id: actor.userId,
            job_id: job._id,
          });
          if (hasApplied) return;
        }
        throw new NotFoundError("Job not found");
      }

      // Enforce student institute/tenant isolation when both student and job carry institute scope
      const studentInstId = actor?.institute_id;
      if (studentInstId) {
        const sid = String(studentInstId);
        const hasJobScope =
          Boolean(job.institute_id) ||
          (Array.isArray(job.approved_colleges) && job.approved_colleges.length > 0) ||
          (Array.isArray(job.job_college) && job.job_college.length > 0);
        if (hasJobScope) {
          const matches =
            (job.institute_id && String(job.institute_id) === sid) ||
            (Array.isArray(job.approved_colleges) &&
              job.approved_colleges.some((cid) => String(cid) === sid)) ||
            (Array.isArray(job.job_college) &&
              job.job_college.some((entry) => String(entry?.job_college_id || "") === sid));
          if (!matches) {
            throw new NotFoundError("Job not found");
          }
        }
      }
    }
    return;
  }

  if (!actor || !actor.role) {
    throw new NotFoundError("Job not found");
  }

  if (actor.role === "Admin") {
    return;
  }

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
      mode: "read",
    });
    if (String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new NotFoundError("Job not found");
    }
    return;
  }

  // Drafts are private to Admin & owning Company/Recruiter; Students & Institute staff cannot see DRAFT
  if (effectiveStatus === JOB_LIFECYCLE_STATUS.DRAFT) {
    throw new NotFoundError("Job not found");
  }

  if (actor.role === "Student") {
    // Allow students to view CLOSED/EXPIRED opportunities ONLY if they already applied
    if (
      [
        JOB_LIFECYCLE_STATUS.CLOSED,
        JOB_LIFECYCLE_STATUS.EXPIRED,
        JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
      ].includes(effectiveStatus) &&
      actor.userId &&
      mongoose.Types.ObjectId.isValid(actor.userId) &&
      mongoose.Types.ObjectId.isValid(job._id)
    ) {
      const hasApplied = await tbl_application.exists({
        student_id: actor.userId,
        job_id: job._id,
      });
      if (hasApplied) return;
    }
    throw new NotFoundError("Job not found");
  }
}

/**
 * Resolves action policy from either `action` or `targetStatus`.
 */
export function resolveActionPolicy(action, targetStatus, currentStatus) {
  if (action) {
    const policy = JOB_ACTION_POLICY[action];
    if (!policy) {
      throw new BadRequestError(`Unsupported job lifecycle action: ${action}`);
    }
    return { action, ...policy };
  }

  if (targetStatus) {
    if (
      targetStatus === JOB_LIFECYCLE_STATUS.PUBLISHED &&
      currentStatus === JOB_LIFECYCLE_STATUS.PAUSED
    ) {
      return {
        action: JOB_LIFECYCLE_ACTIONS.RESUME,
        ...JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.RESUME],
      };
    }
    const matched = Object.entries(JOB_ACTION_POLICY).find(
      ([, p]) => p.targetStatus === targetStatus,
    );
    if (!matched) {
      throw new BadRequestError(`Unsupported target lifecycle status: ${targetStatus}`);
    }
    return { action: matched[0], ...matched[1] };
  }

  throw new BadRequestError("Either action or target_status is required");
}

// ---------------------------------------------------------------------------
// Authorization Helper
// ---------------------------------------------------------------------------

async function resolveJobActorInstituteId(actor) {
  if (!actor) return null;
  if (actor.role === "College") return String(actor.userId || "");
  if (actor.role === "TPO") {
    const tpo = await tbl_tpo.findById(actor.userId).lean();
    return tpo?.tpo_college_id ? String(tpo.tpo_college_id) : null;
  }
  return null;
}

async function authorizeJobLifecycleActor(job, actor, policy) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }

  if (!policy.allowedRoles.includes(actor.role)) {
    throw new UnauthorizedError(
      `Role ${actor.role} is not authorized to perform ${policy.action}`,
    );
  }

  if (actor.role === "Admin" || actor.role === "System") {
    if (
      actor.role === "Admin" &&
      [
        JOB_LIFECYCLE_ACTIONS.APPROVE,
        JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES,
        JOB_LIFECYCLE_ACTIONS.REJECT,
      ].includes(policy.action) &&
      job.created_by_user_id &&
      actor.userId &&
      String(job.created_by_user_id) === String(actor.userId)
    ) {
      throw new UnauthorizedError(
        "Self-approval or self-review of a job you created is not permitted",
      );
    }
    return;
  }

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: policy.recruiterPermission || RECRUITER_PERMISSIONS.EDIT_JOBS,
      mode: "write",
    });
    if (
      !job.job_company_id ||
      String(job.job_company_id) !== String(ctx.effectiveCompanyId)
    ) {
      throw new UnauthorizedError("Access denied: job belongs to another company");
    }
    return;
  }

  if (actor.role === "TPO" || actor.role === "College") {
    const actorInstituteId = await resolveJobActorInstituteId(actor);
    if (!actorInstituteId) {
      throw new UnauthorizedError("Institute context missing for actor");
    }
    const jobInstituteId = job.institute_id ? String(job.institute_id) : null;
    const targetsInstitute =
      jobInstituteId === actorInstituteId ||
      (Array.isArray(job.job_college) &&
        job.job_college.some(
          (entry) => String(entry?.job_college_id || "") === actorInstituteId,
        )) ||
      (Array.isArray(job.approved_colleges) &&
        job.approved_colleges.some((id) => String(id) === actorInstituteId));

    if (!targetsInstitute) {
      throw new NotFoundError("Job not found");
    }

    // S3-05 & S3-10: Prevent self-approval and enforce assigned reviewer lock
    if (
      [
        JOB_LIFECYCLE_ACTIONS.APPROVE,
        JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES,
        JOB_LIFECYCLE_ACTIONS.REJECT,
      ].includes(policy.action)
    ) {
      if (
        job.created_by_user_id &&
        actor.userId &&
        String(job.created_by_user_id) === String(actor.userId)
      ) {
        throw new UnauthorizedError(
          "Self-approval or self-review of a job you created is not permitted",
        );
      }
      if (
        job.assigned_reviewer_id &&
        String(job.assigned_reviewer_id) !== String(actor.userId || "")
      ) {
        throw new UnauthorizedError(
          "Only the assigned reviewer or Admin can make a review decision on this opportunity",
        );
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Core Transition Function
// ---------------------------------------------------------------------------

/**
 * Transitions a job atomically through the centralized lifecycle state machine.
 *
 * @param {string} jobId
 * @param {string|null} targetStatus
 * @param {object} actor - authenticated req.user or { userId, role }
 * @param {object} [metadata] - { action, reason, expected_version, ... }
 */
export async function transitionJobStatus(jobId, targetStatus, actor, metadata = {}) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid job ID");
  }

  const job = await tbl_jobpost.findById(jobId);
  if (!job) {
    throw new NotFoundError(`No job with id: ${jobId}`);
  }

  const currentStatus = resolveEffectiveLifecycleStatus(job);
  const policy = resolveActionPolicy(metadata.action, targetStatus, currentStatus);
  const nextStatus = policy.targetStatus;

  await authorizeJobLifecycleActor(job, actor, policy);

  // Optimistic concurrency check if caller supplied expected_version
  if (
    metadata.expected_version !== undefined &&
    Number(metadata.expected_version) !== Number(job.lifecycle_version || 1)
  ) {
    throw new ConflictError(
      "Job lifecycle was modified concurrently. Please refresh and try again.",
    );
  }

  // Idempotent handling for repeated PUBLISH or EXPIRE
  if (currentStatus === nextStatus) {
    if (policy.idempotent) {
      return { job, idempotent: true, previousStatus: currentStatus, newStatus: nextStatus };
    }
    throw new ConflictError(`Job is already in ${currentStatus} state`);
  }

  // Validate state machine transition
  if (
    Array.isArray(policy.requiredFromStates) &&
    !policy.requiredFromStates.includes(currentStatus)
  ) {
    throw new ConflictError(
      `Action ${policy.action} is not valid from ${currentStatus} state`,
    );
  }
  const allowedNext = JOB_LIFECYCLE_TRANSITIONS[currentStatus] || [];
  if (!allowedNext.includes(nextStatus)) {
    throw new ConflictError(
      `Invalid job lifecycle transition from ${currentStatus} to ${nextStatus}`,
    );
  }

  const reason = typeof metadata.reason === "string" ? metadata.reason.trim() : "";
  if (policy.requiresReason && reason.length < 3) {
    throw new BadRequestError(
      `A reason (min 3 characters) is required for ${policy.action}`,
    );
  }

  const now = new Date();
  let company = null;
  if (job.job_company_id) {
    company = await tbl_company.findById(job.job_company_id).lean();
  }

  if (nextStatus === JOB_LIFECYCLE_STATUS.REVIEW) {
    validateJobForSubmission(job, company, now);
  } else if (
    nextStatus === JOB_LIFECYCLE_STATUS.APPROVED ||
    nextStatus === JOB_LIFECYCLE_STATUS.PUBLISHED
  ) {
    validateJobForPublish(job, company, now);
  }

  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  const currentVersion = Number(job.lifecycle_version || 1);
  const setFields = {
    lifecycle_status: nextStatus,
    job_status: syncLegacyJobStatus(nextStatus),
    updated_by: actorObjectId,
  };

  if (reason) {
    setFields.status_reason = reason;
  }

  if (nextStatus === JOB_LIFECYCLE_STATUS.PUBLISHED) {
    setFields.published_at = job.published_at || now;
    setFields.published_by = actorObjectId;
  } else if (nextStatus === JOB_LIFECYCLE_STATUS.REVIEW) {
    setFields.review_submitted_at = now;
  } else if (nextStatus === JOB_LIFECYCLE_STATUS.APPROVED) {
    setFields.approved_by = actorObjectId;
    setFields.approved_at = now;
    setFields.reviewed_at = now;
    setFields.reviewed_by = actorObjectId;
    setFields.reviewed_version = currentVersion;
    setFields.review_decision = "APPROVED";
    if (typeof metadata.comment === "string") setFields.review_comment = metadata.comment.trim();
    if (typeof metadata.internal_notes === "string") {
      setFields.internal_review_notes = metadata.internal_notes.trim();
    }
  } else if (
    nextStatus === JOB_LIFECYCLE_STATUS.DRAFT &&
    currentStatus === JOB_LIFECYCLE_STATUS.REVIEW
  ) {
    const decision =
      policy.action === JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES ? "CHANGES_REQUESTED" : "REJECTED";
    setFields.reviewed_at = now;
    setFields.reviewed_by = actorObjectId;
    setFields.reviewed_version = currentVersion;
    setFields.review_decision = decision;
    setFields.change_requested_by = actorObjectId;
    setFields.change_requested_at = now;
    setFields.change_request_reason = reason;
    if (typeof metadata.comment === "string") setFields.review_comment = metadata.comment.trim();
    if (typeof metadata.internal_notes === "string") {
      setFields.internal_review_notes = metadata.internal_notes.trim();
    }
  } else if (nextStatus === JOB_LIFECYCLE_STATUS.PAUSED) {
    setFields.paused_at = now;
  } else if (nextStatus === JOB_LIFECYCLE_STATUS.CLOSED || nextStatus === JOB_LIFECYCLE_STATUS.HIRING_COMPLETED) {
    setFields.closed_at = now;
    setFields.closed_by = actorObjectId;
    setFields.closure_reason = reason || (nextStatus === JOB_LIFECYCLE_STATUS.HIRING_COMPLETED ? "Hiring completed" : "");
    if (
      metadata.reason_code &&
      Object.values(JOB_CLOSURE_REASONS).includes(metadata.reason_code)
    ) {
      setFields.closure_reason_code = metadata.reason_code;
    }
  } else if (nextStatus === JOB_LIFECYCLE_STATUS.EXPIRED) {
    setFields.expired_at = now;
  } else if (nextStatus === JOB_LIFECYCLE_STATUS.CANCELLED) {
    setFields.cancelled_at = now;
    setFields.closure_reason = reason;
  } else if (nextStatus === JOB_LIFECYCLE_STATUS.ARCHIVED) {
    setFields.archived_at = now;
  }

  const historyEntry = {
    from_status: currentStatus,
    to_status: nextStatus,
    action: policy.action,
    actor_id: actorObjectId,
    actor_role: actor?.role || "System",
    reason,
    metadata: {
      ...sanitizeAuditValues(metadata.extra || {}),
      review_version: currentVersion,
    },
    changed_at: now,
  };

  const pushUpdate = { lifecycle_history: historyEntry };
  if (
    nextStatus === JOB_LIFECYCLE_STATUS.REVIEW ||
    currentStatus === JOB_LIFECYCLE_STATUS.REVIEW
  ) {
    pushUpdate.review_history = {
      action: policy.action,
      reviewer_id: actorObjectId,
      reviewer_role: actor?.role || "System",
      from_status: currentStatus,
      to_status: nextStatus,
      decision: setFields.review_decision || "",
      reason,
      comment: typeof metadata.comment === "string" ? metadata.comment.trim() : "",
      review_version: currentVersion,
      changed_at: now,
    };
  }

  const updatedJob = await tbl_jobpost.findOneAndUpdate(
    {
      _id: job._id,
      $or: [
        { lifecycle_version: currentVersion },
        { lifecycle_version: { $exists: false } },
      ],
    },
    {
      $set: setFields,
      $inc: { lifecycle_version: 1 },
      $push: pushUpdate,
    },
    { new: true },
  );

  if (!updatedJob) {
    throw new ConflictError(
      "Concurrent lifecycle update detected. Please reload the job and retry.",
    );
  }

  // Record audit log & S2-05 company activity timeline
  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor?.role || "System",
    targetModel: "Job",
    targetId: updatedJob._id,
    companyId: updatedJob.job_company_id || null,
    instituteId: updatedJob.institute_id || null,
    action: policy.auditAction,
    relatedEntityType: "Job",
    relatedEntityId: updatedJob._id,
    eventTimestamp: now,
    changedFields: ["lifecycle_status", "job_status"],
    previousValues: { lifecycle_status: currentStatus },
    newValues: { lifecycle_status: nextStatus, reason },
  });

  // Integrate S2-07 hiring history snapshot when job closes, expires, or completes hiring
  if (
    [
      JOB_LIFECYCLE_STATUS.CLOSED,
      JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
      JOB_LIFECYCLE_STATUS.EXPIRED,
    ].includes(nextStatus) &&
    updatedJob.job_company_id
  ) {
    try {
      await companyHiringHistoryService.finalizeFromJob(
        actor,
        String(updatedJob.job_company_id),
        String(updatedJob._id),
        { close_job: false },
      );
    } catch (historyErr) {
      if (historyErr?.code !== "DUPLICATE_HIRING_HISTORY") {
        // Non-blocking: hiring history failure should not undo job closure
      }
    }
  }

  return {
    job: updatedJob,
    idempotent: false,
    previousStatus: currentStatus,
    newStatus: nextStatus,
  };
}

// ---------------------------------------------------------------------------
// Auto-Expiration Sweep (reused by existing worker & request-time checks)
// ---------------------------------------------------------------------------

/**
 * Expires all PUBLISHED jobs whose application_deadline has passed.
 * Safe for concurrent/repeated execution.
 */
export async function expireDueJobs({ now = new Date(), companyId = null } = {}) {
  const filter = {
    lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    application_deadline: { $ne: null, $lte: now },
  };
  if (companyId && mongoose.Types.ObjectId.isValid(companyId)) {
    filter.job_company_id = new mongoose.Types.ObjectId(companyId);
  }

  const dueJobs = await tbl_jobpost.find(filter).select("_id").lean();
  let expiredCount = 0;

  for (const item of dueJobs) {
    try {
      const res = await transitionJobStatus(
        String(item._id),
        JOB_LIFECYCLE_STATUS.EXPIRED,
        { userId: null, role: "System" },
        { action: JOB_LIFECYCLE_ACTIONS.EXPIRE, reason: "Application deadline passed" },
      );
      if (!res.idempotent) expiredCount += 1;
    } catch {
      // Skip individual conflict if another worker/request already transitioned it
    }
  }

  return { scanned: dueJobs.length, expiredCount };
}

// ---------------------------------------------------------------------------
// Authoritative Lifecycle Counts
// ---------------------------------------------------------------------------

export async function getJobLifecycleCounts(baseMatch = {}) {
  const counts = {
    ALL: 0,
    [JOB_LIFECYCLE_STATUS.DRAFT]: 0,
    [JOB_LIFECYCLE_STATUS.REVIEW]: 0,
    [JOB_LIFECYCLE_STATUS.APPROVED]: 0,
    [JOB_LIFECYCLE_STATUS.PUBLISHED]: 0,
    [JOB_LIFECYCLE_STATUS.PAUSED]: 0,
    [JOB_LIFECYCLE_STATUS.HIRING_COMPLETED]: 0,
    [JOB_LIFECYCLE_STATUS.CLOSED]: 0,
    [JOB_LIFECYCLE_STATUS.EXPIRED]: 0,
    [JOB_LIFECYCLE_STATUS.CANCELLED]: 0,
    [JOB_LIFECYCLE_STATUS.ARCHIVED]: 0,
  };

  const rows = await tbl_jobpost.aggregate([
    { $match: baseMatch },
    {
      $project: {
        effectiveStatus: {
          $ifNull: [
            "$lifecycle_status",
            {
              $cond: [
                { $eq: ["$job_status", STATUS.DEACTIVE] },
                JOB_LIFECYCLE_STATUS.CLOSED,
                JOB_LIFECYCLE_STATUS.PUBLISHED,
              ],
            },
          ],
        },
      },
    },
    { $group: { _id: "$effectiveStatus", count: { $sum: 1 } } },
  ]);

  for (const row of rows) {
    const key = row?._id === "PENDING_APPROVAL" ? JOB_LIFECYCLE_STATUS.REVIEW : row?._id;
    if (key && Object.prototype.hasOwnProperty.call(counts, key)) {
      counts[key] += row.count;
      counts.ALL += row.count;
    }
  }

  return counts;
}

/**
 * Checks whether a job has existing applications before allowing physical deletion.
 */
export async function assertJobDeletable(job) {
  const effectiveStatus = resolveEffectiveLifecycleStatus(job);
  if (effectiveStatus !== JOB_LIFECYCLE_STATUS.DRAFT) {
    const appCount = await tbl_application.countDocuments({ job_id: job._id });
    if (appCount > 0) {
      throw new ConflictError(
        "Cannot delete a job that has existing applications; close or archive it instead",
      );
    }
  }
}

// ---------------------------------------------------------------------------
// S3-04: Review Queue, Reviewer Assignment & Review Detail
// ---------------------------------------------------------------------------

/**
 * Validates and assigns/reassigns an authorized reviewer to a REVIEW-state opportunity.
 * Prevents reviewer spoofing and cross-institute reviewer assignment.
 */
export async function assignJobReviewer(jobId, { reviewer_id, reviewer_role }, actor) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid job ID");
  }
  if (!actor || !["Admin", "TPO", "College"].includes(actor.role)) {
    throw new UnauthorizedError("Only Admin, TPO, or College can assign reviewers");
  }
  if (!reviewer_id || !mongoose.Types.ObjectId.isValid(reviewer_id)) {
    throw new BadRequestError("Valid reviewer_id is required");
  }
  const normalizedRole = String(reviewer_role || "").trim();
  if (!["Admin", "TPO", "College"].includes(normalizedRole)) {
    throw new BadRequestError("reviewer_role must be Admin, TPO, or College");
  }

  const job = await tbl_jobpost.findById(jobId);
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  const currentStatus = resolveEffectiveLifecycleStatus(job);
  if (currentStatus !== JOB_LIFECYCLE_STATUS.REVIEW) {
    throw new ConflictError("Reviewer can only be assigned when opportunity is in REVIEW state");
  }

  // Enforce institute scope for non-Admin actors
  if (actor.role !== "Admin") {
    const actorInst = await resolveJobActorInstituteId(actor);
    const jobInst = job.institute_id ? String(job.institute_id) : null;
    const targetsInst =
      (jobInst && actorInst && jobInst === actorInst) ||
      (Array.isArray(job.job_college) &&
        job.job_college.some((c) => String(c?.job_college_id || "") === actorInst));
    if (!targetsInst) {
      throw new NotFoundError("Job not found");
    }
  }

  // Verify target reviewer exists & is authorized for this institute (prevents spoofing)
  let reviewerDoc = null;
  if (normalizedRole === "Admin") {
    if (actor.role !== "Admin") {
      throw new UnauthorizedError("Only Admin can assign an Admin reviewer");
    }
    reviewerDoc = await tbl_admin.findById(reviewer_id).select("_id").lean();
  } else if (normalizedRole === "TPO") {
    reviewerDoc = await tbl_tpo.findById(reviewer_id).select("_id tpo_college_id").lean();
    if (
      reviewerDoc &&
      actor.role !== "Admin" &&
      String(reviewerDoc.tpo_college_id || "") !== String((await resolveJobActorInstituteId(actor)) || "")
    ) {
      throw new UnauthorizedError("Cannot assign reviewer from another institute");
    }
  } else if (normalizedRole === "College") {
    reviewerDoc = await tbl_college.findById(reviewer_id).select("_id").lean();
    if (
      reviewerDoc &&
      actor.role !== "Admin" &&
      String(reviewerDoc._id) !== String((await resolveJobActorInstituteId(actor)) || "")
    ) {
      throw new UnauthorizedError("Cannot assign reviewer from another institute");
    }
  }

  if (!reviewerDoc) {
    throw new BadRequestError("Target reviewer not found or invalid");
  }

  const now = new Date();
  const actionName = job.assigned_reviewer_id ? "REASSIGN_REVIEWER" : "ASSIGN_REVIEWER";
  const actorObjId =
    actor.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  const updated = await tbl_jobpost.findByIdAndUpdate(
    job._id,
    {
      $set: {
        assigned_reviewer_id: new mongoose.Types.ObjectId(reviewer_id),
        assigned_reviewer_role: normalizedRole,
        updated_by: actorObjId,
      },
      $push: {
        review_history: {
          action: actionName,
          reviewer_id: actorObjId,
          reviewer_role: actor.role,
          from_status: currentStatus,
          to_status: currentStatus,
          assigned_to_id: new mongoose.Types.ObjectId(reviewer_id),
          assigned_to_role: normalizedRole,
          changed_at: now,
        },
      },
    },
    { new: true },
  );

  await recordAuditLog({
    actorId: actorObjId,
    actorRole: actor.role,
    targetModel: "Job",
    targetId: updated._id,
    companyId: updated.job_company_id || null,
    instituteId: updated.institute_id || null,
    action: "JOB_REVIEWER_ASSIGNED",
    relatedEntityType: "Job",
    relatedEntityId: updated._id,
    eventTimestamp: now,
    newValues: { assigned_reviewer_id: reviewer_id, assigned_reviewer_role: normalizedRole },
  });

  return updated;
}

/**
 * Lists opportunities in REVIEW state scoped strictly to the actor's authorization.
 */
export async function getReviewQueue(actor, filters = {}) {
  if (!actor || !["Admin", "TPO", "College"].includes(actor.role)) {
    throw new UnauthorizedError("Only Admin, TPO, or College can access the review queue");
  }

  const query = {
    lifecycle_status: { $in: [JOB_LIFECYCLE_STATUS.REVIEW, "PENDING_APPROVAL"] },
  };

  if (actor.role !== "Admin") {
    const instId = await resolveJobActorInstituteId(actor);
    if (!instId) return [];
    query.$or = [
      { institute_id: instId },
      { "job_college.job_college_id": instId },
    ];
  }

  if (filters.job_type && filters.job_type !== "all") {
    query.job_type = filters.job_type;
  }
  if (filters.assigned_to_me === "true" && actor.userId) {
    query.assigned_reviewer_id = actor.userId;
  }

  return tbl_jobpost
    .find(query)
    .populate("job_company_id", "company_name company_email lifecycle_status")
    .sort({ review_submitted_at: 1, createdAt: 1 })
    .lean();
}

/**
 * Returns review detail & sanitized review_history.
 * Strips internal_review_notes for non-reviewer (Company/Recruiter) callers.
 */
export async function getReviewDetail(jobId, actor) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid job ID");
  }
  const job = await tbl_jobpost
    .findById(jobId)
    .populate("job_company_id", "company_name company_email lifecycle_status")
    .lean();
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  await assertCanViewJob(job, actor);

  const isReviewerRole = ["Admin", "TPO", "College"].includes(actor?.role);
  return {
    jobId: job._id,
    job_title: job.job_title,
    job_type: job.job_type,
    lifecycle_status: resolveEffectiveLifecycleStatus(job),
    assigned_reviewer_id: job.assigned_reviewer_id || null,
    assigned_reviewer_role: job.assigned_reviewer_role || "",
    review_submitted_at: job.review_submitted_at || null,
    reviewed_at: job.reviewed_at || null,
    review_decision: job.review_decision || "",
    review_comment: job.review_comment || "",
    change_request_reason: job.change_request_reason || "",
    change_requested_at: job.change_requested_at || null,
    ...(isReviewerRole ? { internal_review_notes: job.internal_review_notes || "" } : {}),
    review_history: [...(job.review_history || [])].sort(
      (a, b) => new Date(b.changed_at) - new Date(a.changed_at),
    ),
  };
}

// ---------------------------------------------------------------------------
// S3-09: Authoritative Application Deadline Management
// ---------------------------------------------------------------------------

/**
 * Updates `application_deadline` safely with authorization, lifecycle state checks,
 * internship date consistency, optimistic concurrency, and audit logging.
 */
export async function updateJobDeadline(jobId, rawDeadline, actor, { expected_version } = {}) {
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid job ID");
  }
  if (!actor || !["Admin", "Company", "Recruiter"].includes(actor.role)) {
    throw new UnauthorizedError("Only Admin, Company, or authorized Recruiter can modify deadline");
  }

  const job = await tbl_jobpost.findById(jobId);
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  if (actor.role !== "Admin") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
      mode: "write",
    });
    if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied: job belongs to another company");
    }
  }

  const currentStatus = resolveEffectiveLifecycleStatus(job);
  if (
    [
      JOB_LIFECYCLE_STATUS.CLOSED,
      JOB_LIFECYCLE_STATUS.EXPIRED,
      JOB_LIFECYCLE_STATUS.CANCELLED,
      JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
      JOB_LIFECYCLE_STATUS.ARCHIVED,
    ].includes(currentStatus)
  ) {
    throw new ConflictError(
      `Cannot modify application deadline when opportunity is in ${currentStatus} state`,
    );
  }

  if (
    expected_version !== undefined &&
    Number(expected_version) !== Number(job.lifecycle_version || 1)
  ) {
    throw new ConflictError("Job was modified concurrently; please refresh and retry");
  }

  const newDeadline = parseJobDeadline(rawDeadline);
  if (!newDeadline) {
    throw new BadRequestError("Valid application_deadline is required");
  }

  const now = new Date();
  if (newDeadline.getTime() <= now.getTime()) {
    throw new BadRequestError("Application deadline must be in the future");
  }

  if (job.job_type === JOB_TYPE.INTERNSHIP && job.internship_start_date) {
    const startDt = new Date(job.internship_start_date);
    if (!Number.isNaN(startDt.getTime()) && newDeadline.getTime() > startDt.getTime()) {
      throw new BadRequestError("Application deadline cannot be after internship start date");
    }
  }

  const oldDeadline = job.application_deadline || null;
  const currentVersion = Number(job.lifecycle_version || 1);

  const updated = await tbl_jobpost.findOneAndUpdate(
    {
      _id: job._id,
      $or: [
        { lifecycle_version: currentVersion },
        { lifecycle_version: { $exists: false } },
      ],
    },
    {
      $set: {
        application_deadline: newDeadline,
        job_reg_end_date: newDeadline.toISOString().slice(0, 10),
        updated_by:
          actor.userId && mongoose.Types.ObjectId.isValid(actor.userId)
            ? new mongoose.Types.ObjectId(actor.userId)
            : null,
      },
      $inc: { lifecycle_version: 1 },
    },
    { new: true },
  );

  if (!updated) {
    throw new ConflictError("Concurrent update detected while updating deadline");
  }

  await recordAuditLog({
    actorId: actor.userId || null,
    actorRole: actor.role,
    targetModel: "Job",
    targetId: updated._id,
    companyId: updated.job_company_id || null,
    instituteId: updated.institute_id || null,
    action: "JOB_DEADLINE_UPDATED",
    relatedEntityType: "Job",
    relatedEntityId: updated._id,
    eventTimestamp: now,
    previousValues: { application_deadline: oldDeadline },
    newValues: { application_deadline: newDeadline },
  });

  return updated;
}
