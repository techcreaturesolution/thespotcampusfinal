import { ELIGIBILITY_OPERATORS, ELIGIBILITY_RULE_OUTCOME } from "./eligibilityRule.constants.js";

/**
 * S4-14 — Centralized Rejection Reason Generation
 *
 * Pure, deterministic, zero-DB-query service that consumes S4-12 evaluation
 * results (including nested AND/OR groupTree) and produces structured,
 * privacy-safe, human-readable rejection reasons.
 */

export const REJECTION_REASON_CODES = Object.freeze({
  CGPA_BELOW_REQUIRED: "CGPA_BELOW_REQUIRED",
  CGPA_ABOVE_REQUIRED: "CGPA_ABOVE_REQUIRED",
  CGPA_DATA_UNAVAILABLE: "CGPA_DATA_UNAVAILABLE",

  PERCENTAGE_BELOW_REQUIRED: "PERCENTAGE_BELOW_REQUIRED",
  PERCENTAGE_ABOVE_REQUIRED: "PERCENTAGE_ABOVE_REQUIRED",
  PERCENTAGE_DATA_UNAVAILABLE: "PERCENTAGE_DATA_UNAVAILABLE",

  ACTIVE_BACKLOG_EXCEEDED: "ACTIVE_BACKLOG_EXCEEDED",
  ACTIVE_BACKLOG_DATA_UNAVAILABLE: "ACTIVE_BACKLOG_DATA_UNAVAILABLE",

  HISTORICAL_BACKLOG_EXCEEDED: "HISTORICAL_BACKLOG_EXCEEDED",
  HISTORICAL_BACKLOG_DATA_UNAVAILABLE: "HISTORICAL_BACKLOG_DATA_UNAVAILABLE",

  DEPARTMENT_MISMATCH: "DEPARTMENT_MISMATCH",
  DEPARTMENT_DATA_UNAVAILABLE: "DEPARTMENT_DATA_UNAVAILABLE",

  COURSE_MISMATCH: "COURSE_MISMATCH",
  COURSE_DATA_UNAVAILABLE: "COURSE_DATA_UNAVAILABLE",

  BATCH_MISMATCH: "BATCH_MISMATCH",
  BATCH_DATA_UNAVAILABLE: "BATCH_DATA_UNAVAILABLE",

  REQUIRED_SKILL_MISSING: "REQUIRED_SKILL_MISSING",
  SKILL_DATA_UNAVAILABLE: "SKILL_DATA_UNAVAILABLE",

  REQUIRED_CERTIFICATION_MISSING: "REQUIRED_CERTIFICATION_MISSING",
  CERTIFICATION_DATA_UNAVAILABLE: "CERTIFICATION_DATA_UNAVAILABLE",

  INSTITUTE_MISMATCH: "INSTITUTE_MISMATCH",
  INSTITUTE_DATA_UNAVAILABLE: "INSTITUTE_DATA_UNAVAILABLE",
});

const CONDITION_TYPE_ALIAS = Object.freeze({
  CGPA: "CGPA",
  PERCENTAGE: "PERCENTAGE",
  ACTIVE_BACKLOGS: "ACTIVE_BACKLOG",
  ACTIVE_BACKLOG: "ACTIVE_BACKLOG",
  BACKLOG: "ACTIVE_BACKLOG",
  HISTORICAL_BACKLOGS: "HISTORICAL_BACKLOG",
  HISTORICAL_BACKLOG: "HISTORICAL_BACKLOG",
  DEPARTMENT: "DEPARTMENT",
  BRANCH: "DEPARTMENT",
  COURSE: "COURSE",
  PROGRAM: "COURSE",
  BATCH: "BATCH",
  GRADUATION_YEAR: "BATCH",
  SKILLS: "SKILLS",
  SKILL: "SKILLS",
  CERTIFICATION: "CERTIFICATION",
  CERTIFICATIONS: "CERTIFICATION",
  INSTITUTE: "INSTITUTE",
});

const CONDITION_PRIORITY_ORDER = Object.freeze({
  CGPA: 1,
  PERCENTAGE: 2,
  ACTIVE_BACKLOG: 3,
  HISTORICAL_BACKLOG: 4,
  DEPARTMENT: 5,
  COURSE: 6,
  BATCH: 7,
  SKILLS: 8,
  CERTIFICATION: 9,
  INSTITUTE: 10,
});

function normalizeConditionType(ruleType) {
  const key = String(ruleType || "").trim().toUpperCase();
  return CONDITION_TYPE_ALIAS[key] || key || "UNKNOWN";
}

function resolveUpperBoundFailure(operator, actualValue, expectedValue) {
  const op = String(operator || "").toUpperCase();
  if (op === ELIGIBILITY_OPERATORS.LTE || op === ELIGIBILITY_OPERATORS.LT) {
    return true;
  }
  if (
    op === ELIGIBILITY_OPERATORS.BETWEEN &&
    Array.isArray(expectedValue) &&
    expectedValue.length >= 2
  ) {
    const actualNum = Number(actualValue);
    const maxNum = Number(expectedValue[1]);
    if (Number.isFinite(actualNum) && Number.isFinite(maxNum) && actualNum > maxNum) {
      return true;
    }
  }
  return false;
}

function isObjectIdLike(val) {
  return typeof val === "string" && /^[a-f\d]{24}$/i.test(val.trim());
}

function mapTokenWithLookup(val, nameMap = {}) {
  if (val === null || val === undefined) return null;
  const str = String(val).trim();
  if (!str) return null;
  if (nameMap && nameMap[str]) return String(nameMap[str]);
  if (isObjectIdLike(str)) return null;
  return str;
}

function extractLabelsList(rawVal, nameMap = {}) {
  const arr = Array.isArray(rawVal) ? rawVal : rawVal !== null && rawVal !== undefined ? [rawVal] : [];
  const mapped = arr
    .map((item) => {
      if (item && typeof item === "object") {
        return item.name || item.title || mapTokenWithLookup(item.id || item._id, nameMap);
      }
      const str = String(item).trim();
      const titlePart = str.includes("|") ? str.split("|")[0].trim() : str;
      return mapTokenWithLookup(titlePart, nameMap);
    })
    .filter(Boolean);
  return [...new Set(mapped)];
}

function extractMissingListFromOutcome(outcomeObj, nameMap = {}) {
  const required = extractLabelsList(outcomeObj.expectedValue, nameMap);
  const actual = extractLabelsList(outcomeObj.actualValue, nameMap);
  if (required.length === 0) return { required, missing: [] };

  const op = String(outcomeObj.operator || "").toUpperCase();
  if (op === ELIGIBILITY_OPERATORS.NOT_CONTAINS) {
    return { required, missing: [] };
  }

  const actualLower = new Set(actual.map((v) => v.toLowerCase()));
  const missing = required.filter((req) => !actualLower.has(req.toLowerCase()));
  return { required, missing };
}

function formatNumericRequired(operator, expectedValue, suffix = "") {
  const op = String(operator || "").toUpperCase();
  if (op === ELIGIBILITY_OPERATORS.BETWEEN && Array.isArray(expectedValue) && expectedValue.length >= 2) {
    return `${expectedValue[0]}${suffix}–${expectedValue[1]}${suffix}`;
  }
  if (expectedValue !== null && expectedValue !== undefined) {
    return `${expectedValue}${suffix}`;
  }
  return null;
}

function buildReasonFromOutcome(outcomeObj) {
  const conditionType = normalizeConditionType(outcomeObj.ruleType);
  const isMissing = outcomeObj.outcome === ELIGIBILITY_RULE_OUTCOME.MISSING_DATA;
  const op = String(outcomeObj.operator || "").toUpperCase();
  const actual = outcomeObj.actualValue ?? null;
  const expected = outcomeObj.expectedValue ?? null;
  const meta = outcomeObj.metadata || {};

  switch (conditionType) {
    case "CGPA": {
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.CGPA_DATA_UNAVAILABLE,
          message: "CGPA data is unavailable in the student profile.",
          actual_value: null,
          required_value: expected,
        };
      }
      const aboveMax = resolveUpperBoundFailure(op, actual, expected);
      return {
        condition_type: conditionType,
        code: aboveMax
          ? REJECTION_REASON_CODES.CGPA_ABOVE_REQUIRED
          : REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED,
        message: aboveMax
          ? `CGPA (${actual}) exceeds the required maximum (${formatNumericRequired(op, expected)}).`
          : `CGPA (${actual}) is below the required minimum (${formatNumericRequired(op, expected)}).`,
        actual_value: actual,
        required_value: expected,
      };
    }

    case "PERCENTAGE": {
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.PERCENTAGE_DATA_UNAVAILABLE,
          message: "Percentage data is unavailable in the student profile.",
          actual_value: null,
          required_value: expected,
        };
      }
      const aboveMax = resolveUpperBoundFailure(op, actual, expected);
      return {
        condition_type: conditionType,
        code: aboveMax
          ? REJECTION_REASON_CODES.PERCENTAGE_ABOVE_REQUIRED
          : REJECTION_REASON_CODES.PERCENTAGE_BELOW_REQUIRED,
        message: aboveMax
          ? `Percentage (${actual}%) exceeds the required maximum (${formatNumericRequired(op, expected, "%")}).`
          : `Percentage (${actual}%) is below the required minimum (${formatNumericRequired(op, expected, "%")}).`,
        actual_value: actual,
        required_value: expected,
      };
    }

    case "ACTIVE_BACKLOG": {
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.ACTIVE_BACKLOG_DATA_UNAVAILABLE,
          message: "Active backlog information is unavailable in the student profile.",
          actual_value: null,
          required_value: expected,
        };
      }
      return {
        condition_type: conditionType,
        code: REJECTION_REASON_CODES.ACTIVE_BACKLOG_EXCEEDED,
        message:
          expected === 0 && (op === ELIGIBILITY_OPERATORS.EQ || op === ELIGIBILITY_OPERATORS.LTE)
            ? `No active backlogs are allowed, but student has ${actual} active backlog(s).`
            : `Active backlog count (${actual}) does not satisfy the allowed limit (${formatNumericRequired(op, expected)}).`,
        actual_value: actual,
        required_value: expected,
      };
    }

    case "HISTORICAL_BACKLOG": {
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.HISTORICAL_BACKLOG_DATA_UNAVAILABLE,
          message: "Historical backlog information is unavailable in the student profile.",
          actual_value: null,
          required_value: expected,
        };
      }
      return {
        condition_type: conditionType,
        code: REJECTION_REASON_CODES.HISTORICAL_BACKLOG_EXCEEDED,
        message:
          expected === 0 && (op === ELIGIBILITY_OPERATORS.EQ || op === ELIGIBILITY_OPERATORS.LTE)
            ? `No historical backlogs are allowed, but student has ${actual} historical backlog(s).`
            : `Historical backlog count (${actual}) does not satisfy the allowed limit (${formatNumericRequired(op, expected)}).`,
        actual_value: actual,
        required_value: expected,
      };
    }

    case "DEPARTMENT": {
      const nameMap = meta.departmentNames || {};
      const requiredLabels = extractLabelsList(expected, nameMap);
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.DEPARTMENT_DATA_UNAVAILABLE,
          message: "Department information is unavailable in the student profile.",
          actual_value: null,
          required_value: requiredLabels.length > 0 ? requiredLabels : null,
        };
      }
      const actualLabel = mapTokenWithLookup(actual, nameMap);
      return {
        condition_type: conditionType,
        code: REJECTION_REASON_CODES.DEPARTMENT_MISMATCH,
        message: "Student department does not satisfy the eligibility requirement.",
        actual_value: actualLabel,
        required_value: requiredLabels.length === 1 ? requiredLabels[0] : requiredLabels,
      };
    }

    case "COURSE": {
      const nameMap = meta.courseNames || {};
      const requiredLabels = extractLabelsList(expected, nameMap);
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.COURSE_DATA_UNAVAILABLE,
          message: "Course information is unavailable in the student profile.",
          actual_value: null,
          required_value: requiredLabels.length > 0 ? requiredLabels : null,
        };
      }
      const actualLabel = mapTokenWithLookup(actual, nameMap);
      return {
        condition_type: conditionType,
        code: REJECTION_REASON_CODES.COURSE_MISMATCH,
        message: "Student course does not satisfy the eligibility requirement.",
        actual_value: actualLabel,
        required_value: requiredLabels.length === 1 ? requiredLabels[0] : requiredLabels,
      };
    }

    case "BATCH": {
      const requiredLabels = extractLabelsList(expected);
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.BATCH_DATA_UNAVAILABLE,
          message: "Batch information is unavailable in the student profile.",
          actual_value: null,
          required_value: requiredLabels.length > 0 ? requiredLabels : null,
        };
      }
      return {
        condition_type: conditionType,
        code: REJECTION_REASON_CODES.BATCH_MISMATCH,
        message: "Student batch does not satisfy the required batch.",
        actual_value: actual,
        required_value: requiredLabels.length === 1 ? requiredLabels[0] : requiredLabels,
      };
    }

    case "SKILLS": {
      const nameMap = meta.skillNames || {};
      const { required, missing } = extractMissingListFromOutcome(outcomeObj, nameMap);
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.SKILL_DATA_UNAVAILABLE,
          message: "Skill information is unavailable in the student profile.",
          actual_value: null,
          required_value: required,
          required_values: required,
        };
      }
      const actualLabels = extractLabelsList(actual, nameMap);
      const missingSkills = missing.length > 0 ? missing : required;
      return {
        condition_type: conditionType,
        code: REJECTION_REASON_CODES.REQUIRED_SKILL_MISSING,
        message:
          op === ELIGIBILITY_OPERATORS.NOT_CONTAINS
            ? "Student profile includes an excluded skill."
            : "Required skills are missing.",
        actual_value: actualLabels,
        required_value: required,
        required_values: required,
        missing_values: missingSkills,
        missing_skills: missingSkills,
      };
    }

    case "CERTIFICATION": {
      const { required, missing } = extractMissingListFromOutcome(outcomeObj);
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.CERTIFICATION_DATA_UNAVAILABLE,
          message: "Certification information is unavailable in the student profile.",
          actual_value: null,
          required_value: required,
          required_values: required,
        };
      }
      const actualLabels = extractLabelsList(actual);
      const missingCerts = missing.length > 0 ? missing : required;
      return {
        condition_type: conditionType,
        code: REJECTION_REASON_CODES.REQUIRED_CERTIFICATION_MISSING,
        message:
          op === ELIGIBILITY_OPERATORS.NOT_CONTAINS
            ? "Student profile includes an excluded certification."
            : "Required certifications are missing.",
        actual_value: actualLabels,
        required_value: required,
        required_values: required,
        missing_values: missingCerts,
        missing_certifications: missingCerts,
      };
    }

    case "INSTITUTE": {
      if (isMissing) {
        return {
          condition_type: conditionType,
          code: REJECTION_REASON_CODES.INSTITUTE_DATA_UNAVAILABLE,
          message: "Institute information is unavailable in the student profile.",
          actual_value: null,
          required_value: null,
        };
      }
      return {
        condition_type: conditionType,
        code: REJECTION_REASON_CODES.INSTITUTE_MISMATCH,
        message: "Student institute does not satisfy the eligibility requirement.",
        actual_value: null,
        required_value: null,
      };
    }

    default: {
      return {
        condition_type: conditionType,
        code: isMissing
          ? `${conditionType}_DATA_UNAVAILABLE`
          : `${conditionType}_REQUIREMENT_NOT_MET`,
        message: isMissing
          ? `${conditionType} information is unavailable in the student profile.`
          : outcomeObj.reason || `${conditionType} eligibility requirement not met.`,
        actual_value: null,
        required_value: null,
      };
    }
  }
}

/**
 * Walks the evaluated AND/OR groupTree and collects only causal failing/missing
 * blocking leaf outcomes. Successful OR branches (group.passed === true) are pruned.
 */
function collectCausalFailedOutcomes(evalResult) {
  const evaluated = Array.isArray(evalResult.evaluatedRules) ? evalResult.evaluatedRules : [];
  const byRuleId = new Map();
  for (const item of evaluated) {
    if (item && item.ruleId) {
      byRuleId.set(String(item.ruleId), item);
    }
  }

  if (evalResult.groupTree && typeof evalResult.groupTree === "object") {
    const causal = [];
    const visitGroup = (groupNode) => {
      if (!groupNode || groupNode.passed === true) {
        return;
      }
      for (const ruleNode of groupNode.rules || []) {
        if (ruleNode.passed === true) continue;
        const full = (ruleNode.ruleId && byRuleId.get(String(ruleNode.ruleId))) || {
          ruleId: ruleNode.ruleId,
          ruleType: ruleNode.ruleType,
          operator: ruleNode.operator,
          outcome: ruleNode.outcome,
          reason: ruleNode.reason,
          required: true,
        };
        if (full.required === false) continue;
        causal.push(full);
      }
      for (const childGroup of groupNode.groups || []) {
        if (childGroup && childGroup.passed !== true) {
          visitGroup(childGroup);
        }
      }
    };
    visitGroup(evalResult.groupTree);
    return causal;
  }

  return [
    ...(Array.isArray(evalResult.failedRules) ? evalResult.failedRules : []),
    ...(Array.isArray(evalResult.missingDataRules) ? evalResult.missingDataRules : []),
  ].filter((r) => r && r.required !== false);
}

/**
 * Generates deterministic, deduplicated, human-readable & machine-coded
 * rejection reasons from an S4-12 evaluationResult without re-evaluating rules.
 */
export function generateRejectionReasons(evalResult) {
  try {
    if (!evalResult || evalResult.eligible === true) {
      return [];
    }

    const causalOutcomes = collectCausalFailedOutcomes(evalResult);
    if (causalOutcomes.length === 0) {
      return [];
    }

    const seenKeys = new Set();
    const reasonsWithOrder = [];

    causalOutcomes.forEach((outcomeObj, idx) => {
      const reason = buildReasonFromOutcome(outcomeObj);
      const dedupeKey = `${reason.condition_type}::${reason.code}::${JSON.stringify(reason.required_value ?? null)}`;
      const ruleDedupeKey = outcomeObj.ruleId
        ? `${String(outcomeObj.ruleId)}::${reason.code}`
        : dedupeKey;

      if (seenKeys.has(ruleDedupeKey) || seenKeys.has(dedupeKey)) {
        return;
      }
      seenKeys.add(ruleDedupeKey);
      seenKeys.add(dedupeKey);

      reasonsWithOrder.push({
        priority: CONDITION_PRIORITY_ORDER[reason.condition_type] ?? 999,
        index: idx,
        reason,
      });
    });

    reasonsWithOrder.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.index - b.index;
    });

    return reasonsWithOrder.map((entry) => entry.reason);
  } catch (err) {
    // Section 21: Never mark an eligible student ineligible or fabricate reasons.
    console.error("[S4-14] generateRejectionReasons internal error:", err?.message || err);
    return [];
  }
}

/**
 * Returns a student-safe view of an evaluation or stored eligibility result
 * without exposing internal rule IDs or internal group tree structure.
 */
export function sanitizeEligibilityResultForStudent(result) {
  if (!result || typeof result !== "object") return result;
  const plain = typeof result.toObject === "function" ? result.toObject() : { ...result };
  const safeRejectionReasons = Array.isArray(plain.rejection_reasons)
    ? plain.rejection_reasons.map((r) => ({
        condition_type: r.condition_type,
        code: r.code,
        message: r.message,
        actual_value: r.actual_value ?? null,
        required_value: r.required_value ?? null,
        ...(r.required_values ? { required_values: r.required_values } : {}),
        ...(r.missing_values ? { missing_values: r.missing_values } : {}),
        ...(r.missing_skills ? { missing_skills: r.missing_skills } : {}),
        ...(r.missing_certifications ? { missing_certifications: r.missing_certifications } : {}),
      }))
    : [];

  const sanitized = {
    student_id: plain.student_id ? String(plain.student_id) : null,
    opportunity_id: plain.opportunity_id ? String(plain.opportunity_id) : null,
    eligible: Boolean(plain.eligible),
    result: plain.result || plain.status,
    status: plain.status,
    ruleSetVersion: plain.ruleSetVersion || plain.rules_version || 1,
    evaluated_at: plain.evaluated_at || plain.evaluatedAt || null,
    is_current: plain.is_current !== undefined ? Boolean(plain.is_current) : true,
    rejection_reasons: safeRejectionReasons,
    failure_reasons: Array.isArray(plain.failure_reasons)
      ? plain.failure_reasons
      : safeRejectionReasons.map((r) => r.message),
    ...(plain.automatic_result ? { automatic_result: plain.automatic_result } : {}),
    ...(plain.effective_result ? { effective_result: plain.effective_result } : {}),
    ...(plain.override?.active
      ? {
          override: {
            active: true,
            eligible: Boolean(plain.override.eligible),
            status: plain.override.status,
            reason: plain.override.reason || "",
            overridden_at: plain.override.overridden_at || null,
          },
        }
      : {}),
  };
  return sanitized;
}
