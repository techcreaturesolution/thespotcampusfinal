import crypto from "node:crypto";
import mongoose from "mongoose";
import EligibilityResult, { ELIGIBILITY_RESULT_STATUS } from "./eligibilityResult.model.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { BadRequestError, UnauthorizedError } from "../../errors/customErrors.js";
import { generateRejectionReasons } from "./rejectionReason.service.js";
import {
  classifyCalculationTransition,
  recordEligibilityHistoryEvent,
  recordEligibilityHistoryEventsBulk,
} from "./eligibilityHistory.service.js";

function canExecuteModelOp(methodName) {
  if (mongoose.connection.readyState === 1) return true;
  return EligibilityResult[methodName] !== mongoose.Model[methodName];
}

/**
 * Computes a deterministic SHA-256 hash of an EligibilityRuleSet's logical configuration.
 */
export function computeRulesHash(ruleSet) {
  const canonical = {
    active: ruleSet ? ruleSet.active !== false : true,
    ruleSetVersion: Number(ruleSet?.ruleSetVersion || 1),
    rootGroup: ruleSet?.rootGroup || {
      group_id: "root",
      logic: "AND",
      rules: [],
      groups: [],
    },
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

/**
 * Determines whether a stored EligibilityResult is still current against the active ruleSet.
 */
export function isStoredResultCurrent(storedResult, currentRuleSet) {
  if (!storedResult) return false;
  if (storedResult.is_stale === true) return false;
  if (storedResult.status === ELIGIBILITY_RESULT_STATUS.STALE) return false;
  const expectedVersion = Number(currentRuleSet?.ruleSetVersion || 1);
  if (Number(storedResult.rules_version || 1) !== expectedVersion) return false;
  const expectedHash = computeRulesHash(currentRuleSet);
  return storedResult.rules_hash === expectedHash;
}

/**
 * Builds a validated, sanitized persistence payload from an S4-12 evaluation result.
 */
export function buildPersistableResultDoc({
  instituteId = null,
  opportunityId,
  studentId,
  evalResult,
  ruleSet = null,
  studentInstituteId = null,
} = {}) {
  if (!opportunityId || !studentId || !evalResult) {
    throw new BadRequestError("opportunityId, studentId, and evalResult are required");
  }
  if (
    instituteId &&
    studentInstituteId &&
    String(instituteId) !== String(studentInstituteId)
  ) {
    throw new UnauthorizedError("Student does not belong to this opportunity's institute");
  }

  const conditions = Array.isArray(evalResult.conditions)
    ? evalResult.conditions
    : (evalResult.evaluatedRules || []).map((r) => ({
        ruleId: r.ruleId,
        condition: r.ruleType,
        operator: r.operator,
        result:
          r.outcome === "PASSED"
            ? "PASS"
            : r.outcome === "MISSING_DATA"
              ? "MISSING_DATA"
              : "FAIL",
        reason: r.reason || "",
      }));

  const rejectionReasons = evalResult.eligible
    ? []
    : Array.isArray(evalResult.rejection_reasons)
      ? evalResult.rejection_reasons
      : generateRejectionReasons(evalResult);

  const failureReasons = evalResult.eligible
    ? []
    : rejectionReasons.length > 0
      ? rejectionReasons.map((r) => r.message).filter(Boolean)
      : [
          ...(evalResult.failedRules || []).map((r) => r.reason).filter(Boolean),
          ...(evalResult.missingDataRules || []).map((r) => r.reason).filter(Boolean),
        ];

  const status =
    evalResult.status ||
    (evalResult.eligible ? ELIGIBILITY_RESULT_STATUS.ELIGIBLE : ELIGIBILITY_RESULT_STATUS.INELIGIBLE);

  const automaticResult = {
    eligible: Boolean(evalResult.eligible),
    status,
  };

  return {
    institute_id: instituteId || null,
    opportunity_id: opportunityId,
    student_id: studentId,
    status,
    eligible: Boolean(evalResult.eligible),
    evaluated_at: evalResult.evaluatedAt ? new Date(evalResult.evaluatedAt) : new Date(),
    rules_version: Number(ruleSet?.ruleSetVersion || 1),
    rules_hash: computeRulesHash(ruleSet),
    is_stale: false,
    conditions,
    failure_reasons: failureReasons,
    rejection_reasons: rejectionReasons,
    automatic_result: automaticResult,
    automatic_rejection_reasons: rejectionReasons,
    effective_result: automaticResult,
    group_tree: evalResult.groupTree || null,
    engine_version: evalResult.engineVersion || "1.0.0",
  };
}

/**
 * Upserts a single current EligibilityResult and records audit logs on calculation/status change.
 */
export async function persistEligibilityResult({
  instituteId = null,
  opportunityId,
  studentId,
  evalResult,
  ruleSet = null,
  studentInstituteId = null,
  actor = null,
} = {}) {
  const doc = buildPersistableResultDoc({
    instituteId,
    opportunityId,
    studentId,
    evalResult,
    ruleSet,
    studentInstituteId,
  });

  if (!canExecuteModelOp("findOneAndUpdate")) {
    return { ...doc, is_current: true };
  }

  const filter = {
    institute_id: doc.institute_id,
    opportunity_id: doc.opportunity_id,
    student_id: doc.student_id,
  };

  let previous = null;
  if (canExecuteModelOp("findOne")) {
    previous = await EligibilityResult.findOne(filter)
      .select(
        "status eligible rules_version rules_hash automatic_result automatic_rejection_reasons effective_result rejection_reasons override",
      )
      .lean();
  }

  // S4-15: Preserve active manual override on automatic recalculation
  const updatePayload = { ...doc };
  if (previous?.override?.active === true) {
    const ovEligible = Boolean(previous.override.eligible);
    const ovStatus = ovEligible ? ELIGIBILITY_RESULT_STATUS.ELIGIBLE : ELIGIBILITY_RESULT_STATUS.INELIGIBLE;
    const ovReasons = ovEligible
      ? []
      : [
          {
            condition_type: "MANUAL_OVERRIDE",
            code: "MANUAL_OVERRIDE_INELIGIBLE",
            message: previous.override.reason || "Marked ineligible by authorized manual override.",
            actual_value: null,
            required_value: null,
          },
        ];
    updatePayload.override = previous.override;
    updatePayload.effective_result = { eligible: ovEligible, status: ovStatus };
    updatePayload.eligible = ovEligible;
    updatePayload.status = ovStatus;
    updatePayload.rejection_reasons = ovReasons;
    updatePayload.failure_reasons = ovReasons.map((r) => r.message);
  }

  const saved = await EligibilityResult.findOneAndUpdate(
    filter,
    { $set: updatePayload },
    { new: true, upsert: true },
  );

  // S4-16: Record immutable eligibility calculation / change history event
  const transition = classifyCalculationTransition(previous, saved || updatePayload);
  await recordEligibilityHistoryEvent({
    instituteId: doc.institute_id,
    opportunityId: doc.opportunity_id,
    studentId: doc.student_id,
    eventType: transition.event_type,
    changeSource: transition.change_source,
    previousState: transition.previous_state,
    newState: transition.new_state,
    rulesVersion: doc.rules_version,
    rulesHash: doc.rules_hash,
    actor: actor || { role: "System" },
    metadata: { eligibility_result_id: saved?._id || null },
  });

  if (actor) {
    const actorId =
      actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
        ? new mongoose.Types.ObjectId(actor.userId)
        : null;
    const action =
      previous && previous.eligible !== updatePayload.eligible
        ? "ELIGIBILITY_RESULT_CHANGED"
        : "ELIGIBILITY_RESULT_CALCULATED";
    await recordAuditLog({
      actorId,
      actorRole: actor?.role || "System",
      targetModel: "EligibilityResult",
      targetId: saved?._id || doc.opportunity_id,
      instituteId: doc.institute_id,
      action,
      relatedEntityType: "Job",
      relatedEntityId: doc.opportunity_id,
      previousValues: previous
        ? { status: previous.status, eligible: previous.eligible, rules_version: previous.rules_version }
        : null,
      newValues: {
        student_id: String(doc.student_id),
        status: updatePayload.status,
        eligible: updatePayload.eligible,
        rules_version: doc.rules_version,
      },
    }).catch(() => {});
  }

  return saved;
}

/**
 * Efficiently bulk-upserts EligibilityResult documents via bulkWrite (zero per-student round trips).
 */
export async function persistBulkEligibilityResults({
  instituteId = null,
  opportunityId,
  evaluations = [],
  ruleSet = null,
} = {}) {
  if (!Array.isArray(evaluations) || evaluations.length === 0) {
    return { upsertedCount: 0, modifiedCount: 0, matchedCount: 0 };
  }

  const ops = evaluations.map((ev) => {
    const doc = buildPersistableResultDoc({
      instituteId,
      opportunityId,
      studentId: ev.student_id,
      evalResult: ev,
      ruleSet,
    });
    return {
      updateOne: {
        filter: {
          institute_id: doc.institute_id,
          opportunity_id: doc.opportunity_id,
          student_id: doc.student_id,
        },
        update: { $set: doc },
        upsert: true,
      },
    };
  });

  if (!canExecuteModelOp("bulkWrite")) {
    return { upsertedCount: ops.length, modifiedCount: 0, matchedCount: 0 };
  }

  const studentIds = evaluations.map((ev) => ev.student_id).filter(Boolean);
  const existingDocs = canExecuteModelOp("find")
    ? await EligibilityResult.find({
        opportunity_id: opportunityId,
        ...(instituteId ? { institute_id: instituteId } : {}),
        student_id: { $in: studentIds },
      }).lean()
    : [];
  const prevByStudent = new Map(existingDocs.map((d) => [String(d.student_id), d]));

  const bulkRes = await EligibilityResult.bulkWrite(ops, { ordered: false });

  const historyEvents = ops.map((op) => {
    const doc = op.updateOne.update.$set;
    const prev = prevByStudent.get(String(doc.student_id)) || null;
    const transition = classifyCalculationTransition(prev, doc);
    return {
      instituteId: doc.institute_id,
      opportunityId: doc.opportunity_id,
      studentId: doc.student_id,
      eventType: transition.event_type,
      changeSource: transition.change_source,
      previousState: transition.previous_state,
      newState: transition.new_state,
      rulesVersion: doc.rules_version,
      rulesHash: doc.rules_hash,
      actor: { role: "System" },
    };
  });
  await recordEligibilityHistoryEventsBulk(historyEvents);

  return bulkRes;
}

/**
 * Marks all stored EligibilityResult records for an opportunity as stale when rules change.
 */
export async function markOpportunityEligibilityResultsStale(opportunityId, instituteId = null) {
  if (!opportunityId || !canExecuteModelOp("updateMany")) {
    return { modifiedCount: 0 };
  }
  const filter = { opportunity_id: opportunityId };
  if (instituteId) {
    filter.institute_id = instituteId;
  }
  return EligibilityResult.updateMany(filter, {
    $set: { is_stale: true, status: ELIGIBILITY_RESULT_STATUS.STALE },
  });
}

export async function getStoredEligibilityResult(
  opportunityId,
  studentId,
  { instituteId = null, currentRuleSet = null } = {},
) {
  if (!canExecuteModelOp("findOne")) return null;
  const filter = { opportunity_id: opportunityId, student_id: studentId };
  if (instituteId) {
    filter.institute_id = instituteId;
  }
  const doc = await EligibilityResult.findOne(filter).lean();
  if (!doc) return null;
  return {
    ...doc,
    is_current: currentRuleSet ? isStoredResultCurrent(doc, currentRuleSet) : !doc.is_stale,
  };
}

export async function getStoredEligibilityResults(
  opportunityId,
  {
    instituteId = null,
    status = null,
    eligible = null,
    page = 1,
    limit = 50,
    currentRuleSet = null,
  } = {},
) {
  if (!canExecuteModelOp("find")) {
    return { results: [], total: 0, page: 1, limit: 50 };
  }

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const safePage = Math.max(Number(page) || 1, 1);
  const filter = { opportunity_id: opportunityId };
  if (instituteId) filter.institute_id = instituteId;
  if (status) filter.status = String(status).toUpperCase();
  if (typeof eligible === "boolean") filter.eligible = eligible;

  const [docs, total] = await Promise.all([
    EligibilityResult.find(filter)
      .sort({ evaluated_at: -1, _id: 1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    canExecuteModelOp("countDocuments") ? EligibilityResult.countDocuments(filter) : Promise.resolve(0),
  ]);

  const results = docs.map((doc) => ({
    ...doc,
    is_current: currentRuleSet ? isStoredResultCurrent(doc, currentRuleSet) : !doc.is_stale,
  }));

  return { results, total, page: safePage, limit: safeLimit };
}

export async function getStoredEligibleStudents(opportunityId, opts = {}) {
  return getStoredEligibilityResults(opportunityId, { ...opts, eligible: true });
}

export async function getStoredIneligibleStudents(opportunityId, opts = {}) {
  return getStoredEligibilityResults(opportunityId, { ...opts, eligible: false });
}
