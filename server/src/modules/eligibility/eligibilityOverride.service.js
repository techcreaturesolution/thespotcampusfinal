import mongoose from "mongoose";
import EligibilityResult, { ELIGIBILITY_RESULT_STATUS } from "./eligibilityResult.model.js";
import EligibilityRuleSet from "./eligibilityRule.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import { evaluateEligibilityRuleSet } from "./eligibilityRule.engine.js";
import { loadStudentEligibilityContext } from "./eligibilityContext.service.js";
import { buildPersistableResultDoc, isStoredResultCurrent } from "./eligibilityResult.service.js";
import { sanitizeEligibilityResultForStudent } from "./rejectionReason.service.js";
import {
  ELIGIBILITY_CHANGE_SOURCE,
  ELIGIBILITY_HISTORY_EVENT_TYPES,
} from "./eligibilityHistory.model.js";
import { buildStateSnapshot, recordEligibilityHistoryEvent } from "./eligibilityHistory.service.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import {
  doesJobMatchInstitute,
  resolveCanonicalStudentInstituteId,
  resolveCanonicalTpoInstituteId,
} from "../../utils/instituteScope.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { ELIGIBILITY_PERMISSIONS, RECRUITER_PERMISSIONS } from "../../utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";

const DISALLOWED_MEANINGLESS_REASONS = new Set([
  "ok",
  "okay",
  "yes",
  "no",
  "admin",
  "override",
  "test",
  "na",
  "n/a",
  "none",
  "approved",
  "rejected",
]);

const FORBIDDEN_CLIENT_OVERRIDE_FIELDS = [
  "overridden_by",
  "overridden_at",
  "institute_id",
  "college_id",
  "effective_result",
  "automatic_result",
];

function canExecuteModelOp(model, methodName) {
  if (mongoose.connection.readyState === 1) return true;
  return model[methodName] !== mongoose.Model[methodName];
}

function rejectTamperedClientFields(body) {
  if (!body || typeof body !== "object") return;
  for (const field of FORBIDDEN_CLIENT_OVERRIDE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined) {
      throw new BadRequestError(`Client-controlled field '${field}' is not allowed`);
    }
  }
}

export function validateOverrideDecision(decision) {
  if (typeof decision === "boolean") {
    return {
      eligible: decision,
      status: decision ? ELIGIBILITY_RESULT_STATUS.ELIGIBLE : ELIGIBILITY_RESULT_STATUS.INELIGIBLE,
    };
  }
  const normalized = String(decision || "").trim().toUpperCase();
  if (normalized === "ELIGIBLE") {
    return { eligible: true, status: ELIGIBILITY_RESULT_STATUS.ELIGIBLE };
  }
  if (normalized === "INELIGIBLE") {
    return { eligible: false, status: ELIGIBILITY_RESULT_STATUS.INELIGIBLE };
  }
  throw new BadRequestError("Override decision must be ELIGIBLE, INELIGIBLE, true, or false");
}

export function validateOverrideReason(reason) {
  if (typeof reason !== "string") {
    throw new BadRequestError("Override reason is required");
  }
  const trimmed = reason.trim();
  if (!trimmed) {
    throw new BadRequestError("Override reason cannot be empty or whitespace");
  }
  if (trimmed.length < 5) {
    throw new BadRequestError("Override reason must be at least 5 characters");
  }
  if (trimmed.length > 500) {
    throw new BadRequestError("Override reason must not exceed 500 characters");
  }
  if (DISALLOWED_MEANINGLESS_REASONS.has(trimmed.toLowerCase())) {
    throw new BadRequestError("Override reason must provide a meaningful explanation");
  }
  return trimmed;
}

/**
 * Single authoritative effective eligibility calculation.
 * If an active override exists, effective_result = override; otherwise automatic_result.
 */
export function computeEffectiveEligibility(record) {
  if (!record || typeof record !== "object") return null;

  const autoEligible = Boolean(
    record.automatic_result ? record.automatic_result.eligible : record.eligible,
  );
  const autoStatus =
    record.automatic_result?.status ||
    record.status ||
    (autoEligible ? ELIGIBILITY_RESULT_STATUS.ELIGIBLE : ELIGIBILITY_RESULT_STATUS.INELIGIBLE);

  const automaticResult = {
    eligible: autoEligible,
    status: autoStatus,
  };

  const automaticRejectionReasons = Array.isArray(record.automatic_rejection_reasons)
    ? record.automatic_rejection_reasons
    : !autoEligible && Array.isArray(record.rejection_reasons)
      ? record.rejection_reasons
      : [];

  const override = record.override?.active
    ? {
        active: true,
        eligible: Boolean(record.override.eligible),
        status: record.override.eligible
          ? ELIGIBILITY_RESULT_STATUS.ELIGIBLE
          : ELIGIBILITY_RESULT_STATUS.INELIGIBLE,
        reason: record.override.reason || "",
        overridden_by: record.override.overridden_by ? String(record.override.overridden_by) : null,
        overridden_by_role: record.override.overridden_by_role || null,
        overridden_at: record.override.overridden_at || null,
      }
    : {
        active: false,
        eligible: null,
        status: null,
        reason: record.override?.revert_reason || "",
        overridden_by: null,
        overridden_at: null,
        reverted_by: record.override?.reverted_by ? String(record.override.reverted_by) : null,
        reverted_at: record.override?.reverted_at || null,
      };

  const effectiveResult = override.active
    ? { eligible: override.eligible, status: override.status }
    : { eligible: automaticResult.eligible, status: automaticResult.status };

  const effectiveRejectionReasons = override.active
    ? override.eligible
      ? []
      : [
          {
            condition_type: "MANUAL_OVERRIDE",
            code: "MANUAL_OVERRIDE_INELIGIBLE",
            message: override.reason || "Marked ineligible by authorized manual override.",
            actual_value: null,
            required_value: null,
          },
        ]
    : automaticRejectionReasons;

  return {
    student_id: record.student_id ? String(record.student_id) : null,
    opportunity_id: record.opportunity_id ? String(record.opportunity_id) : null,
    institute_id: record.institute_id ? String(record.institute_id) : null,
    automatic_result: automaticResult,
    override,
    effective_result: effectiveResult,
    eligible: effectiveResult.eligible,
    status: effectiveResult.status,
    automatic_rejection_reasons: automaticRejectionReasons,
    effective_rejection_reasons: effectiveRejectionReasons,
    rejection_reasons: effectiveRejectionReasons,
    failure_reasons: effectiveRejectionReasons.map((r) => r.message).filter(Boolean),
    evaluated_at: record.evaluated_at || null,
    rules_version: Number(record.rules_version || 1),
    is_current: record.is_current !== undefined ? Boolean(record.is_current) : !record.is_stale,
    override_history: Array.isArray(record.override_history) ? record.override_history : [],
  };
}

async function resolveActorInstituteId(actor) {
  if (actor?.role === "College") {
    return actor.instituteId || actor.userId || null;
  }
  if (actor?.role === "TPO") {
    if (actor.instituteId) return actor.instituteId;
    if (!canExecuteModelOp(tbl_tpo, "findById")) return null;
    const tpo = await tbl_tpo.findById(actor.userId).select("institute_id tpo_college_id").lean();
    return resolveCanonicalTpoInstituteId(tpo);
  }
  return null;
}

export async function authorizeEligibilityOverrideActor(job, actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }

  const allowedRoles = ["Admin", "College", "TPO", "Company", "Recruiter"];
  if (!allowedRoles.includes(actor.role)) {
    throw new UnauthorizedError(`Role ${actor.role} is not authorized to override eligibility`);
  }

  if (actor.role === "Admin") {
    return;
  }

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.ELIGIBILITY_OVERRIDE,
      mode: "write",
    });
    if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied: job belongs to another company");
    }
    return;
  }

  if (
    Array.isArray(actor.permissions) &&
    actor.permissions.length > 0 &&
    !actor.permissions.includes("*") &&
    !actor.permissions.includes(ELIGIBILITY_PERMISSIONS.OVERRIDE)
  ) {
    throw new UnauthorizedError("Missing ELIGIBILITY_OVERRIDE permission");
  }

  const actorInstituteId = await resolveActorInstituteId(actor);
  if (!actorInstituteId || !doesJobMatchInstitute(job, actorInstituteId)) {
    throw new NotFoundError("Opportunity not found");
  }
}

async function loadAndVerifyOverrideTargets(opportunityId, studentId, actor) {
  if (!opportunityId || !mongoose.Types.ObjectId.isValid(opportunityId)) {
    throw new BadRequestError("Invalid opportunity ID");
  }
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new BadRequestError("Invalid student ID");
  }

  const job = canExecuteModelOp(tbl_jobpost, "findById")
    ? await tbl_jobpost.findById(opportunityId).lean()
    : null;
  if (!job) {
    throw new NotFoundError(`No opportunity with id: ${opportunityId}`);
  }

  await authorizeEligibilityOverrideActor(job, actor);

  const student = canExecuteModelOp(tbl_student, "findById")
    ? await tbl_student.findById(studentId).select("institute_id college_id").lean()
    : null;
  if (!student) {
    throw new NotFoundError(`No student with id: ${studentId}`);
  }

  const jobInstituteId = job.institute_id ? String(job.institute_id) : null;
  const studentInstituteId = resolveCanonicalStudentInstituteId(student);
  const resolvedStudentInst = studentInstituteId ? String(studentInstituteId) : null;

  if (jobInstituteId && resolvedStudentInst && jobInstituteId !== resolvedStudentInst) {
    throw new UnauthorizedError("Student does not belong to this opportunity's institute");
  }
  if (jobInstituteId && !resolvedStudentInst) {
    throw new UnauthorizedError("Student institute could not be verified for this opportunity");
  }

  return {
    job,
    student,
    instituteId: job.institute_id || studentInstituteId || null,
  };
}

/**
 * S4-15 — Create or update an authorized manual eligibility override.
 * Preserves automatic S4-12 result & S4-14 rejection reasons, enforces institute isolation,
 * and uses optimistic version locking against concurrent updates.
 */
export async function createEligibilityOverride({
  opportunityId,
  studentId,
  decision,
  reason,
  actor,
  body = {},
} = {}) {
  rejectTamperedClientFields(body);
  const parsedDecision = validateOverrideDecision(decision);
  const cleanReason = validateOverrideReason(reason);

  const { job, instituteId } = await loadAndVerifyOverrideTargets(opportunityId, studentId, actor);

  const filter = {
    institute_id: instituteId,
    opportunity_id: job._id,
    student_id: new mongoose.Types.ObjectId(studentId),
  };

  let existing = canExecuteModelOp(EligibilityResult, "findOne")
    ? await EligibilityResult.findOne(filter).lean()
    : null;

  let baseDoc = existing;
  if (!baseDoc) {
    const [studentContext, ruleSet] = await Promise.all([
      loadStudentEligibilityContext(studentId),
      canExecuteModelOp(EligibilityRuleSet, "findOne")
        ? EligibilityRuleSet.findOne({ job_id: job._id }).lean()
        : Promise.resolve(null),
    ]);
    const autoEval = evaluateEligibilityRuleSet(ruleSet, studentContext, { now: new Date() });
    baseDoc = buildPersistableResultDoc({
      instituteId,
      opportunityId: job._id,
      studentId,
      evalResult: autoEval,
      ruleSet,
      studentInstituteId: studentContext.institute?.id || instituteId,
    });
  }

  const automaticResult = baseDoc.automatic_result || {
    eligible: Boolean(baseDoc.eligible),
    status: baseDoc.status,
  };
  const automaticRejectionReasons = Array.isArray(baseDoc.automatic_rejection_reasons)
    ? baseDoc.automatic_rejection_reasons
    : !automaticResult.eligible && Array.isArray(baseDoc.rejection_reasons)
      ? baseDoc.rejection_reasons
      : [];

  const previousEffectiveEligible = baseDoc.override?.active
    ? Boolean(baseDoc.override.eligible)
    : Boolean(automaticResult.eligible);

  const now = new Date();
  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  const currentVersion = Number(baseDoc.override?.version || 0);
  const isUpdate = Boolean(existing && existing.override?.active);

  const nextOverride = {
    active: true,
    eligible: parsedDecision.eligible,
    status: parsedDecision.status,
    reason: cleanReason,
    overridden_by: actorObjectId,
    overridden_by_role: actor.role,
    overridden_at: now,
    reverted_by: null,
    reverted_at: null,
    revert_reason: "",
    automatic_result_at_override: automaticResult,
    rules_version_at_override: Number(baseDoc.rules_version || 1),
    version: currentVersion + 1,
  };

  const historyEntry = {
    action: isUpdate ? "UPDATED" : "CREATED",
    eligible: parsedDecision.eligible,
    status: parsedDecision.status,
    reason: cleanReason,
    actor_id: actorObjectId,
    actor_role: actor.role,
    timestamp: now,
    previous_effective_eligible: previousEffectiveEligible,
    new_effective_eligible: parsedDecision.eligible,
    automatic_eligible_snapshot: Boolean(automaticResult.eligible),
    rules_version_snapshot: Number(baseDoc.rules_version || 1),
  };

  const effectiveRejectionReasons = parsedDecision.eligible
    ? []
    : [
        {
          condition_type: "MANUAL_OVERRIDE",
          code: "MANUAL_OVERRIDE_INELIGIBLE",
          message: cleanReason,
          actual_value: null,
          required_value: null,
        },
      ];

  const updateFields = {
    ...(!existing ? baseDoc : {}),
    automatic_result: automaticResult,
    automatic_rejection_reasons: automaticRejectionReasons,
    override: nextOverride,
    effective_result: parsedDecision,
    eligible: parsedDecision.eligible,
    status: parsedDecision.status,
    rejection_reasons: effectiveRejectionReasons,
    failure_reasons: effectiveRejectionReasons.map((r) => r.message),
  };

  const atomicFilter = existing
    ? { ...filter, "override.version": currentVersion }
    : filter;

  let saved;
  if (canExecuteModelOp(EligibilityResult, "findOneAndUpdate")) {
    saved = await EligibilityResult.findOneAndUpdate(
      atomicFilter,
      {
        $set: updateFields,
        $push: { override_history: historyEntry },
      },
      { new: true, upsert: !existing },
    );
    if (!saved && existing) {
      throw new ConflictError("Concurrent eligibility override modification detected. Please retry.");
    }
  } else {
    saved = {
      ...updateFields,
      override_history: [...(baseDoc.override_history || []), historyEntry],
    };
  }

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetModel: "EligibilityResult",
    targetId: saved?._id || job._id,
    instituteId,
    action: isUpdate ? "ELIGIBILITY_OVERRIDE_UPDATED" : "ELIGIBILITY_OVERRIDE_CREATED",
    relatedEntityType: "Job",
    relatedEntityId: job._id,
    previousValues: {
      effective_eligible: previousEffectiveEligible,
      automatic_eligible: Boolean(automaticResult.eligible),
      rules_version: Number(baseDoc.rules_version || 1),
    },
    newValues: {
      student_id: String(studentId),
      effective_eligible: parsedDecision.eligible,
      override_eligible: parsedDecision.eligible,
      reason: cleanReason,
      overridden_at: now.toISOString(),
    },
  }).catch(() => {});

  const prevSnapshot = buildStateSnapshot(baseDoc);
  const nextSnapshot = buildStateSnapshot(saved);
  await recordEligibilityHistoryEvent({
    instituteId,
    opportunityId: job._id,
    studentId,
    eventType: isUpdate
      ? ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_UPDATED
      : ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_CREATED,
    changeSource: ELIGIBILITY_CHANGE_SOURCE.MANUAL_OVERRIDE,
    previousState: prevSnapshot,
    newState: nextSnapshot,
    rulesVersion: Number(baseDoc.rules_version || 1),
    rulesHash: baseDoc.rules_hash || "",
    reason: cleanReason,
    actor,
    eventKey: `override:${job._id}:${studentId}:v${currentVersion + 1}`,
    metadata: { eligibility_result_id: saved?._id || null },
  });

  if (previousEffectiveEligible !== parsedDecision.eligible) {
    await recordEligibilityHistoryEvent({
      instituteId,
      opportunityId: job._id,
      studentId,
      eventType: ELIGIBILITY_HISTORY_EVENT_TYPES.EFFECTIVE_ELIGIBILITY_CHANGED,
      changeSource: ELIGIBILITY_CHANGE_SOURCE.MANUAL_OVERRIDE,
      previousState: prevSnapshot,
      newState: nextSnapshot,
      rulesVersion: Number(baseDoc.rules_version || 1),
      rulesHash: baseDoc.rules_hash || "",
      reason: cleanReason,
      actor,
      eventKey: `effective:${job._id}:${studentId}:v${currentVersion + 1}`,
      metadata: { eligibility_result_id: saved?._id || null },
    });
  }

  return computeEffectiveEligibility(saved);
}

/**
 * S4-15 — Reverts an active manual eligibility override without deleting history.
 * Restores effective eligibility to the latest automatic result.
 */
export async function revertEligibilityOverride({
  opportunityId,
  studentId,
  reason = "Override reverted by authorized user",
  actor,
  body = {},
} = {}) {
  rejectTamperedClientFields(body);
  const cleanReason = validateOverrideReason(reason);

  const { job, instituteId } = await loadAndVerifyOverrideTargets(opportunityId, studentId, actor);

  const filter = {
    institute_id: instituteId,
    opportunity_id: job._id,
    student_id: new mongoose.Types.ObjectId(studentId),
  };

  const existing = canExecuteModelOp(EligibilityResult, "findOne")
    ? await EligibilityResult.findOne(filter).lean()
    : null;

  if (!existing || !existing.override?.active) {
    throw new NotFoundError("No active eligibility override found to revert");
  }

  const automaticResult = existing.automatic_result || {
    eligible: false,
    status: ELIGIBILITY_RESULT_STATUS.INELIGIBLE,
  };
  const automaticRejectionReasons = Array.isArray(existing.automatic_rejection_reasons)
    ? existing.automatic_rejection_reasons
    : [];

  const previousEffectiveEligible = Boolean(existing.override.eligible);
  const currentVersion = Number(existing.override.version || 0);
  const now = new Date();
  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  const historyEntry = {
    action: "REVERTED",
    eligible: null,
    status: null,
    reason: cleanReason,
    actor_id: actorObjectId,
    actor_role: actor.role,
    timestamp: now,
    previous_effective_eligible: previousEffectiveEligible,
    new_effective_eligible: Boolean(automaticResult.eligible),
    automatic_eligible_snapshot: Boolean(automaticResult.eligible),
    rules_version_snapshot: Number(existing.rules_version || 1),
  };

  const updateFields = {
    "override.active": false,
    "override.reverted_by": actorObjectId,
    "override.reverted_at": now,
    "override.revert_reason": cleanReason,
    "override.version": currentVersion + 1,
    effective_result: automaticResult,
    eligible: Boolean(automaticResult.eligible),
    status: automaticResult.status,
    rejection_reasons: automaticRejectionReasons,
    failure_reasons: automaticRejectionReasons.map((r) => r.message).filter(Boolean),
  };

  let saved;
  if (canExecuteModelOp(EligibilityResult, "findOneAndUpdate")) {
    saved = await EligibilityResult.findOneAndUpdate(
      { ...filter, "override.active": true, "override.version": currentVersion },
      {
        $set: updateFields,
        $push: { override_history: historyEntry },
      },
      { new: true },
    );
    if (!saved) {
      throw new ConflictError("Concurrent eligibility override revert detected. Please retry.");
    }
  } else {
    saved = {
      ...existing,
      override: {
        ...existing.override,
        active: false,
        reverted_by: actorObjectId,
        reverted_at: now,
        revert_reason: cleanReason,
        version: currentVersion + 1,
      },
      effective_result: automaticResult,
      eligible: Boolean(automaticResult.eligible),
      status: automaticResult.status,
      rejection_reasons: automaticRejectionReasons,
      override_history: [...(existing.override_history || []), historyEntry],
    };
  }

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor.role,
    targetModel: "EligibilityResult",
    targetId: saved?._id || job._id,
    instituteId,
    action: "ELIGIBILITY_OVERRIDE_REVERTED",
    relatedEntityType: "Job",
    relatedEntityId: job._id,
    previousValues: {
      effective_eligible: previousEffectiveEligible,
      override_active: true,
    },
    newValues: {
      student_id: String(studentId),
      effective_eligible: Boolean(automaticResult.eligible),
      override_active: false,
      reason: cleanReason,
      reverted_at: now.toISOString(),
    },
  }).catch(() => {});

  const prevSnapshot = buildStateSnapshot(existing);
  const nextSnapshot = buildStateSnapshot(saved);
  await recordEligibilityHistoryEvent({
    instituteId,
    opportunityId: job._id,
    studentId,
    eventType: ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_REVERTED,
    changeSource: ELIGIBILITY_CHANGE_SOURCE.OVERRIDE_REVERT,
    previousState: prevSnapshot,
    newState: nextSnapshot,
    rulesVersion: Number(existing.rules_version || 1),
    rulesHash: existing.rules_hash || "",
    reason: cleanReason,
    actor,
    eventKey: `revert:${job._id}:${studentId}:v${currentVersion + 1}`,
    metadata: { eligibility_result_id: saved?._id || null },
  });

  if (previousEffectiveEligible !== Boolean(automaticResult.eligible)) {
    await recordEligibilityHistoryEvent({
      instituteId,
      opportunityId: job._id,
      studentId,
      eventType: ELIGIBILITY_HISTORY_EVENT_TYPES.EFFECTIVE_ELIGIBILITY_CHANGED,
      changeSource: ELIGIBILITY_CHANGE_SOURCE.OVERRIDE_REVERT,
      previousState: prevSnapshot,
      newState: nextSnapshot,
      rulesVersion: Number(existing.rules_version || 1),
      rulesHash: existing.rules_hash || "",
      reason: cleanReason,
      actor,
      eventKey: `effective-revert:${job._id}:${studentId}:v${currentVersion + 1}`,
      metadata: { eligibility_result_id: saved?._id || null },
    });
  }

  return computeEffectiveEligibility(saved);
}

/**
 * S4-15 — Retrieves automatic, override, and effective eligibility for a student/opportunity.
 */
export async function getEligibilityWithOverride(opportunityId, studentId, actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!opportunityId || !mongoose.Types.ObjectId.isValid(opportunityId)) {
    throw new BadRequestError("Invalid opportunity ID");
  }
  const job = canExecuteModelOp(tbl_jobpost, "findById")
    ? await tbl_jobpost.findById(opportunityId).lean()
    : null;
  if (!job) {
    throw new NotFoundError(`No opportunity with id: ${opportunityId}`);
  }

  let targetStudentId = studentId;
  if (actor.role === "Student") {
    if (studentId && String(studentId) !== String(actor.userId)) {
      throw new UnauthorizedError("Students can only view their own eligibility");
    }
    targetStudentId = actor.userId;
  } else {
    await authorizeEligibilityOverrideActor(job, actor).catch(async (err) => {
      // Allow read-only recruiters/company viewers with VIEW_COMPANY_RECRUITMENT to inspect override status
      if (actor.role === "Company" || actor.role === "Recruiter") {
        const ctx = await resolveCompanyRecruitmentActor(actor, {
          requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
          requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
          mode: "read",
        });
        if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
          throw new UnauthorizedError("Access denied");
        }
        return;
      }
      throw err;
    });
  }

  if (!targetStudentId || !mongoose.Types.ObjectId.isValid(targetStudentId)) {
    throw new BadRequestError("Valid studentId is required");
  }

  const [stored, currentRuleSet] = await Promise.all([
    canExecuteModelOp(EligibilityResult, "findOne")
      ? EligibilityResult.findOne({
          opportunity_id: job._id,
          student_id: new mongoose.Types.ObjectId(targetStudentId),
          ...(job.institute_id ? { institute_id: job.institute_id } : {}),
        }).lean()
      : Promise.resolve(null),
    canExecuteModelOp(EligibilityRuleSet, "findOne")
      ? EligibilityRuleSet.findOne({ job_id: job._id }).lean()
      : Promise.resolve(null),
  ]);

  if (!stored) return null;
  const annotated = {
    ...stored,
    is_current: currentRuleSet ? isStoredResultCurrent(stored, currentRuleSet) : !stored.is_stale,
  };
  const effective = computeEffectiveEligibility(annotated);
  return actor.role === "Student" ? sanitizeEligibilityResultForStudent(effective) : effective;
}
