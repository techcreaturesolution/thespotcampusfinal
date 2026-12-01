import {
  ELIGIBILITY_OPERATORS,
  ELIGIBILITY_RULE_OUTCOME,
} from "./eligibilityRule.constants.js";
import { BadRequestError } from "../../errors/customErrors.js";

const registry = new Map();

function normalizeStringToken(val) {
  return String(val || "").trim().toUpperCase();
}

function makeOutcome(rule, { outcome, reason, actualValue, expectedValue, metadata = {} }) {
  return {
    eligible: outcome === ELIGIBILITY_RULE_OUTCOME.PASSED,
    outcome,
    ruleId: rule.rule_id,
    ruleType: rule.rule_type,
    operator: rule.operator,
    required: rule.required !== false,
    reason,
    actualValue: actualValue ?? null,
    expectedValue: expectedValue ?? rule.value ?? null,
    metadata: { ...(rule.metadata || {}), ...metadata },
  };
}

function normalizeNumericPrecision(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return NaN;
  return Math.round(num * 1e6) / 1e6;
}

function compareNumeric(operator, actual, expected) {
  if (
    actual === null ||
    actual === undefined ||
    typeof actual === "boolean" ||
    (typeof actual === "string" && actual.trim() === "") ||
    Array.isArray(actual)
  ) {
    return { missing: true };
  }
  const num = normalizeNumericPrecision(actual);
  if (Number.isNaN(num)) {
    return { missing: true };
  }
  switch (operator) {
    case ELIGIBILITY_OPERATORS.EQ:
      return { passed: num === normalizeNumericPrecision(expected) };
    case ELIGIBILITY_OPERATORS.NEQ:
      return { passed: num !== normalizeNumericPrecision(expected) };
    case ELIGIBILITY_OPERATORS.GT:
      return { passed: num > normalizeNumericPrecision(expected) };
    case ELIGIBILITY_OPERATORS.GTE:
      return { passed: num >= normalizeNumericPrecision(expected) };
    case ELIGIBILITY_OPERATORS.LT:
      return { passed: num < normalizeNumericPrecision(expected) };
    case ELIGIBILITY_OPERATORS.LTE:
      return { passed: num <= normalizeNumericPrecision(expected) };
    case ELIGIBILITY_OPERATORS.BETWEEN: {
      const [min, max] = expected;
      return {
        passed:
          num >= normalizeNumericPrecision(min) &&
          num <= normalizeNumericPrecision(max),
      };
    }
    case ELIGIBILITY_OPERATORS.IN:
      return { passed: expected.map(normalizeNumericPrecision).includes(num) };
    case ELIGIBILITY_OPERATORS.NOT_IN:
      return { passed: !expected.map(normalizeNumericPrecision).includes(num) };
    default:
      return { passed: false };
  }
}

function compareStringToken(operator, actual, expected) {
  if (actual === null || actual === undefined || String(actual).trim() === "") {
    return { missing: true };
  }
  const token = normalizeStringToken(actual);
  switch (operator) {
    case ELIGIBILITY_OPERATORS.EQ:
      return { passed: token === normalizeStringToken(expected) };
    case ELIGIBILITY_OPERATORS.NEQ:
      return { passed: token !== normalizeStringToken(expected) };
    case ELIGIBILITY_OPERATORS.IN: {
      const set = new Set(expected.map(normalizeStringToken));
      return { passed: set.has(token) };
    }
    case ELIGIBILITY_OPERATORS.NOT_IN: {
      const set = new Set(expected.map(normalizeStringToken));
      return { passed: !set.has(token) };
    }
    default:
      return { passed: false };
  }
}

function compareTokenList(operator, actualList, expected) {
  if (!Array.isArray(actualList) || actualList.length === 0) {
    return { missing: true };
  }
  const actualSet = new Set(actualList.map(normalizeStringToken).filter(Boolean));
  if (actualSet.size === 0) return { missing: true };

  const expectedArr = Array.isArray(expected) ? expected.map(normalizeStringToken) : [normalizeStringToken(expected)];
  switch (operator) {
    case ELIGIBILITY_OPERATORS.CONTAINS:
      return { passed: expectedArr.every((item) => actualSet.has(item)) };
    case ELIGIBILITY_OPERATORS.NOT_CONTAINS:
      return { passed: expectedArr.every((item) => !actualSet.has(item)) };
    case ELIGIBILITY_OPERATORS.IN:
      return { passed: expectedArr.some((item) => actualSet.has(item)) };
    default:
      return { passed: false };
  }
}

/**
 * Registers a rule type strategy into the centralized registry.
 */
export function registerEligibilityRuleType(definition, { overwrite = false } = {}) {
  if (!definition || typeof definition !== "object") {
    throw new BadRequestError("Rule type definition must be an object");
  }
  const typeKey = normalizeStringToken(definition.ruleType);
  if (!typeKey) {
    throw new BadRequestError("Rule type key is required");
  }
  if (!overwrite && registry.has(typeKey)) {
    throw new BadRequestError(`Eligibility rule type '${typeKey}' is already registered`);
  }
  if (!Array.isArray(definition.allowedOperators) || definition.allowedOperators.length === 0) {
    throw new BadRequestError(`Rule type '${typeKey}' must define allowedOperators`);
  }
  if (typeof definition.validateValue !== "function" || typeof definition.evaluate !== "function") {
    throw new BadRequestError(`Rule type '${typeKey}' must implement validateValue and evaluate`);
  }

  const normalizedDef = Object.freeze({
    ...definition,
    ruleType: typeKey,
    allowedOperators: Object.freeze([...definition.allowedOperators]),
  });
  registry.set(typeKey, normalizedDef);
  return normalizedDef;
}

export function getRuleTypeDefinition(ruleType) {
  const key = normalizeStringToken(ruleType);
  return registry.get(key) || null;
}

export function isRegisteredRuleType(ruleType) {
  return Boolean(getRuleTypeDefinition(ruleType));
}

export function listRegisteredRuleTypes() {
  return [...registry.values()].map((def) => ({
    ruleType: def.ruleType,
    label: def.label,
    valueType: def.valueType,
    allowedOperators: def.allowedOperators,
    ...(def.scale ? { scale: def.scale } : {}),
  }));
}

// ---------------------------------------------------------------------------
// Shared Value Validators
// ---------------------------------------------------------------------------

function validateNumericRangeValue(operator, value, { min = -Infinity, max = Infinity, integer = false } = {}) {
  const checkNum = (n) => {
    if (typeof n !== "number" && (typeof n !== "string" || n.trim() === "")) {
      return false;
    }
    const parsed = Number(n);
    if (!Number.isFinite(parsed)) return false;
    if (integer && !Number.isInteger(parsed)) return false;
    return parsed >= min && parsed <= max;
  };

  if (operator === ELIGIBILITY_OPERATORS.BETWEEN) {
    if (!Array.isArray(value) || value.length !== 2 || !checkNum(value[0]) || !checkNum(value[1])) {
      return `BETWEEN requires a 2-element numeric range [${min}..${max}]`;
    }
    if (Number(value[0]) > Number(value[1])) {
      return "BETWEEN range minimum cannot exceed maximum";
    }
    return null;
  }

  if (operator === ELIGIBILITY_OPERATORS.IN || operator === ELIGIBILITY_OPERATORS.NOT_IN) {
    if (!Array.isArray(value) || value.length === 0 || !value.every(checkNum)) {
      return `${operator} requires a non-empty array of valid numbers`;
    }
    return null;
  }

  if (!checkNum(value)) {
    return `Value must be a valid ${integer ? "integer" : "number"} between ${min} and ${max}`;
  }
  return null;
}

function validateStringTokenValue(operator, value) {
  if (operator === ELIGIBILITY_OPERATORS.IN || operator === ELIGIBILITY_OPERATORS.NOT_IN) {
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every((v) => typeof v === "string" && v.trim().length > 0)
    ) {
      return `${operator} requires a non-empty array of strings`;
    }
    return null;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    return "Value must be a non-empty string";
  }
  return null;
}

function validateDepartmentValue(operator, value) {
  if (operator === ELIGIBILITY_OPERATORS.IN || operator === ELIGIBILITY_OPERATORS.NOT_IN) {
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every((v) => typeof v === "string" && v.trim().length > 0)
    ) {
      return `${operator} requires a non-empty array of department IDs`;
    }
    const normalized = value.map((v) => v.trim().toLowerCase());
    if (new Set(normalized).size !== normalized.length) {
      return "Duplicate department IDs are not allowed";
    }
    return null;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    return "Department ID must be a non-empty string";
  }
  return null;
}

function validateCourseValue(operator, value) {
  if (operator === ELIGIBILITY_OPERATORS.IN || operator === ELIGIBILITY_OPERATORS.NOT_IN) {
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every((v) => typeof v === "string" && v.trim().length > 0)
    ) {
      return `${operator} requires a non-empty array of course IDs`;
    }
    const normalized = value.map((v) => v.trim().toLowerCase());
    if (new Set(normalized).size !== normalized.length) {
      return "Duplicate course IDs are not allowed";
    }
    return null;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    return "Course ID must be a non-empty string";
  }
  return null;
}

const BATCH_VALUE_REGEX = /^((19|20)\d{2}-(19|20)\d{2}|(19|20)\d{2}-\d{2}|(19|20)\d{2})$/;

function validateBatchValue(operator, value) {
  if (operator === ELIGIBILITY_OPERATORS.IN || operator === ELIGIBILITY_OPERATORS.NOT_IN) {
    if (
      !Array.isArray(value) ||
      value.length === 0 ||
      !value.every((v) => typeof v === "string" && BATCH_VALUE_REGEX.test(v.trim()))
    ) {
      return `${operator} requires a non-empty array of valid batch values (e.g. 2026 or 2022-2026)`;
    }
    const normalized = value.map((v) => v.trim().toLowerCase());
    if (new Set(normalized).size !== normalized.length) {
      return "Duplicate batch values are not allowed";
    }
    return null;
  }
  if (typeof value !== "string" || !BATCH_VALUE_REGEX.test(value.trim())) {
    return "Batch must be a valid year or range (e.g. 2026 or 2022-2026)";
  }
  return null;
}

function validateTokenListValue(operator, value) {
  if (Array.isArray(value)) {
    if (value.length === 0 || !value.every((v) => typeof v === "string" && v.trim().length > 0)) {
      return `${operator} array must contain non-empty strings`;
    }
    const normalized = value.map((v) => v.trim().toLowerCase());
    if (new Set(normalized).size !== normalized.length) {
      return "Duplicate skill values are not allowed";
    }
    return null;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    return "Value must be a non-empty string or array of strings";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Built-in Foundational S4 Rule Registrations
// ---------------------------------------------------------------------------

registerEligibilityRuleType({
  ruleType: "CGPA",
  label: "Minimum / Target CGPA",
  valueType: "number",
  scale: { min: 0, max: 10 },
  allowedOperators: [
    ELIGIBILITY_OPERATORS.GTE,
    ELIGIBILITY_OPERATORS.GT,
    ELIGIBILITY_OPERATORS.LTE,
    ELIGIBILITY_OPERATORS.LT,
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.BETWEEN,
  ],
  validateValue: (op, val) => validateNumericRangeValue(op, val, { min: 0, max: 10 }),
  evaluate: (rule, ctx) => {
    const actual = ctx?.academic?.cgpa;
    const res = compareNumeric(rule.operator, actual, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Eligibility cannot be confirmed because CGPA is missing",
        actualValue: null,
      });
    }
    const reqLabel =
      rule.operator === ELIGIBILITY_OPERATORS.BETWEEN && Array.isArray(rule.value)
        ? `BETWEEN ${rule.value[0]} and ${rule.value[1]}`
        : `${rule.operator} ${rule.value}`;
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed
        ? "CGPA requirement satisfied"
        : `CGPA requirement not met (required ${reqLabel}, student CGPA: ${actual})`,
      actualValue: actual,
    });
  },
});

registerEligibilityRuleType({
  ruleType: "PERCENTAGE",
  label: "Academic Percentage",
  valueType: "number",
  scale: { min: 0, max: 100 },
  allowedOperators: [
    ELIGIBILITY_OPERATORS.GTE,
    ELIGIBILITY_OPERATORS.GT,
    ELIGIBILITY_OPERATORS.LTE,
    ELIGIBILITY_OPERATORS.LT,
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.BETWEEN,
  ],
  validateValue: (op, val) => validateNumericRangeValue(op, val, { min: 0, max: 100 }),
  evaluate: (rule, ctx) => {
    const actual = ctx?.academic?.percentage;
    const res = compareNumeric(rule.operator, actual, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Eligibility cannot be confirmed because percentage is missing",
        actualValue: null,
      });
    }
    const reqLabel =
      rule.operator === ELIGIBILITY_OPERATORS.BETWEEN && Array.isArray(rule.value)
        ? `${rule.value[0]}%–${rule.value[1]}%`
        : `${rule.operator} ${rule.value}%`;
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed
        ? "Percentage requirement satisfied"
        : `Percentage requirement not met (required ${reqLabel}, student percentage: ${actual}%)`,
      actualValue: actual,
    });
  },
});

registerEligibilityRuleType({
  ruleType: "BRANCH",
  label: "Academic Branch",
  valueType: "string_list",
  allowedOperators: [
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.NEQ,
    ELIGIBILITY_OPERATORS.IN,
    ELIGIBILITY_OPERATORS.NOT_IN,
  ],
  validateValue: validateStringTokenValue,
  evaluate: (rule, ctx) => {
    const actual = ctx?.branch?.name || ctx?.branch?.id;
    const res = compareStringToken(rule.operator, actual, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Eligibility cannot be confirmed because branch is missing",
        actualValue: null,
      });
    }
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed ? "Branch requirement satisfied" : "Branch requirement not satisfied",
      actualValue: actual,
    });
  },
});

registerEligibilityRuleType({
  ruleType: "DEPARTMENT",
  label: "Department / Branch",
  valueType: "id_list",
  allowedOperators: [
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.NEQ,
    ELIGIBILITY_OPERATORS.IN,
    ELIGIBILITY_OPERATORS.NOT_IN,
  ],
  validateValue: validateDepartmentValue,
  evaluate: (rule, ctx) => {
    const actualId = ctx?.department?.id ?? ctx?.branch?.id;
    const actualName = ctx?.department?.name ?? ctx?.branch?.name;
    const res = compareStringToken(rule.operator, actualId, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Student department could not be determined",
        actualValue: null,
      });
    }
    const nameMap = rule.metadata?.departmentNames || {};
    const formatDept = (id) => nameMap[id] || id;
    const requiredLabel = Array.isArray(rule.value)
      ? rule.value.map(formatDept).join(", ")
      : formatDept(rule.value);
    const studentLabel = actualName || formatDept(actualId);
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed
        ? "Department requirement satisfied"
        : `Department is not eligible for this opportunity (required: ${requiredLabel}, student department: ${studentLabel})`,
      actualValue: actualId,
    });
  },
});

registerEligibilityRuleType({
  ruleType: "COURSE",
  label: "Course / Degree",
  valueType: "id_list",
  allowedOperators: [
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.NEQ,
    ELIGIBILITY_OPERATORS.IN,
    ELIGIBILITY_OPERATORS.NOT_IN,
  ],
  validateValue: validateCourseValue,
  evaluate: (rule, ctx) => {
    const actualId = ctx?.course?.id ?? ctx?.program?.id;
    const actualName = ctx?.course?.name ?? ctx?.program?.name;
    const res = compareStringToken(rule.operator, actualId, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Student course could not be determined",
        actualValue: null,
      });
    }
    const nameMap = rule.metadata?.courseNames || {};
    const formatCourse = (id) => nameMap[id] || id;
    const requiredLabel = Array.isArray(rule.value)
      ? rule.value.map(formatCourse).join(", ")
      : formatCourse(rule.value);
    const studentLabel = actualName || formatCourse(actualId);
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed
        ? `Course is ${studentLabel}, which matches the configured eligible courses`
        : `Student course is ${studentLabel}, while the opportunity requires ${requiredLabel}`,
      actualValue: actualId,
    });
  },
});

registerEligibilityRuleType({
  ruleType: "PROGRAM",
  label: "Degree / Program",
  valueType: "string_list",
  allowedOperators: [
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.NEQ,
    ELIGIBILITY_OPERATORS.IN,
    ELIGIBILITY_OPERATORS.NOT_IN,
  ],
  validateValue: validateStringTokenValue,
  evaluate: (rule, ctx) => {
    const actual = ctx?.program?.name || ctx?.program?.id;
    const res = compareStringToken(rule.operator, actual, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Eligibility cannot be confirmed because degree/program is missing",
        actualValue: null,
      });
    }
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed ? "Program requirement satisfied" : "Program requirement not satisfied",
      actualValue: actual,
    });
  },
});

registerEligibilityRuleType({
  ruleType: "BATCH",
  label: "Academic Batch",
  valueType: "string_list",
  allowedOperators: [
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.NEQ,
    ELIGIBILITY_OPERATORS.IN,
    ELIGIBILITY_OPERATORS.NOT_IN,
  ],
  validateValue: validateBatchValue,
  evaluate: (rule, ctx) => {
    const actual = ctx?.batch?.value;
    const res = compareStringToken(rule.operator, actual, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Student batch could not be determined",
        actualValue: null,
      });
    }
    const requiredLabel = Array.isArray(rule.value) ? rule.value.join(", ") : rule.value;
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed
        ? `Student belongs to the ${actual} batch, which matches the configured eligibility requirement`
        : `Student belongs to the ${actual} batch, while the opportunity is restricted to ${requiredLabel}`,
      actualValue: actual,
    });
  },
});

registerEligibilityRuleType({
  ruleType: "GRADUATION_YEAR",
  label: "Expected Graduation Year",
  valueType: "integer",
  allowedOperators: [
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.NEQ,
    ELIGIBILITY_OPERATORS.IN,
    ELIGIBILITY_OPERATORS.NOT_IN,
    ELIGIBILITY_OPERATORS.GTE,
    ELIGIBILITY_OPERATORS.LTE,
    ELIGIBILITY_OPERATORS.BETWEEN,
  ],
  validateValue: (op, val) => validateNumericRangeValue(op, val, { min: 1990, max: 2100, integer: true }),
  evaluate: (rule, ctx) => {
    const actual = ctx?.graduation?.expectedYear;
    const res = compareNumeric(rule.operator, actual, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Eligibility cannot be confirmed because graduation year is missing",
        actualValue: null,
      });
    }
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed
        ? "Graduation year requirement satisfied"
        : "Graduation year requirement not satisfied",
      actualValue: actual,
    });
  },
});

function createBacklogRuleDefinition(ruleType, label) {
  return {
    ruleType,
    label,
    valueType: "integer",
    scale: { min: 0, max: 50, integer: true },
    allowedOperators: [
      ELIGIBILITY_OPERATORS.GTE,
      ELIGIBILITY_OPERATORS.GT,
      ELIGIBILITY_OPERATORS.LTE,
      ELIGIBILITY_OPERATORS.LT,
      ELIGIBILITY_OPERATORS.EQ,
      ELIGIBILITY_OPERATORS.BETWEEN,
    ],
    validateValue: (op, val) => validateNumericRangeValue(op, val, { min: 0, max: 50, integer: true }),
    evaluate: (rule, ctx) => {
      const actual = ctx?.backlog?.active ?? ctx?.backlog?.total;
      const res = compareNumeric(rule.operator, actual, rule.value);
      if (res.missing || !Number.isInteger(Number(actual)) || Number(actual) < 0) {
        return makeOutcome(rule, {
          outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
          reason: "Eligibility cannot be confirmed because active backlog count is missing",
          actualValue: null,
        });
      }
      let failureReason;
      if (rule.operator === ELIGIBILITY_OPERATORS.EQ && Number(rule.value) === 0) {
        failureReason = `No active backlogs are allowed (current active backlogs: ${actual})`;
      } else if (rule.operator === ELIGIBILITY_OPERATORS.BETWEEN && Array.isArray(rule.value)) {
        failureReason = `Active backlog requirement not met (required: ${rule.value[0]}–${rule.value[1]} active backlogs, current active backlogs: ${actual})`;
      } else {
        failureReason = `Active backlog requirement not met (required: ${rule.operator} ${rule.value} active backlogs, current active backlogs: ${actual})`;
      }
      return makeOutcome(rule, {
        outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
        reason: res.passed ? "Active backlog requirement satisfied" : failureReason,
        actualValue: actual,
      });
    },
  };
}

registerEligibilityRuleType(createBacklogRuleDefinition("BACKLOG", "Active / Total Backlogs"));
registerEligibilityRuleType(createBacklogRuleDefinition("ACTIVE_BACKLOGS", "Active Backlogs"));

registerEligibilityRuleType({
  ruleType: "HISTORICAL_BACKLOGS",
  label: "Historical Backlogs",
  valueType: "integer",
  scale: { min: 0, max: 50, integer: true },
  allowedOperators: [
    ELIGIBILITY_OPERATORS.GTE,
    ELIGIBILITY_OPERATORS.GT,
    ELIGIBILITY_OPERATORS.LTE,
    ELIGIBILITY_OPERATORS.LT,
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.BETWEEN,
  ],
  validateValue: (op, val) => validateNumericRangeValue(op, val, { min: 0, max: 50, integer: true }),
  evaluate: (rule, ctx) => {
    const actual = ctx?.backlog?.historical;
    const res = compareNumeric(rule.operator, actual, rule.value);
    if (res.missing || !Number.isInteger(Number(actual)) || Number(actual) < 0) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Eligibility cannot be confirmed because historical backlog count is missing",
        actualValue: null,
      });
    }
    let failureReason;
    if (rule.operator === ELIGIBILITY_OPERATORS.EQ && Number(rule.value) === 0) {
      failureReason = `No historical backlogs are allowed (historical backlogs: ${actual})`;
    } else if (rule.operator === ELIGIBILITY_OPERATORS.BETWEEN && Array.isArray(rule.value)) {
      failureReason = `Historical backlog requirement not met (required: ${rule.value[0]}–${rule.value[1]} historical backlogs, historical backlogs: ${actual})`;
    } else {
      failureReason = `Historical backlog requirement not met (required: ${rule.operator} ${rule.value} historical backlogs, historical backlogs: ${actual})`;
    }
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed ? "Historical backlog requirement satisfied" : failureReason,
      actualValue: actual,
    });
  },
});

function createSkillsRuleDefinition(ruleType, label) {
  return {
    ruleType,
    label,
    valueType: "string_list",
    allowedOperators: [
      ELIGIBILITY_OPERATORS.CONTAINS,
      ELIGIBILITY_OPERATORS.NOT_CONTAINS,
      ELIGIBILITY_OPERATORS.IN,
      ELIGIBILITY_OPERATORS.EQ,
    ],
    validateValue: validateTokenListValue,
    evaluate: (rule, ctx) => {
      const combinedActual = [
        ...(Array.isArray(ctx?.skillIds) ? ctx.skillIds : []),
        ...(Array.isArray(ctx?.skills) ? ctx.skills : []),
      ];
      const op =
        rule.operator === ELIGIBILITY_OPERATORS.EQ ? ELIGIBILITY_OPERATORS.CONTAINS : rule.operator;
      const res = compareTokenList(op, combinedActual, rule.value);
      if (res.missing) {
        return makeOutcome(rule, {
          outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
          reason: "Eligibility cannot be confirmed because student skills are missing",
          actualValue: [],
        });
      }

      const nameMap = rule.metadata?.skillNames || {};
      const formatSkill = (id) => nameMap[id] || id;
      const actualSet = new Set(combinedActual.map(normalizeStringToken));
      const expectedArr = Array.isArray(rule.value) ? rule.value : [rule.value];
      const matched = expectedArr.filter((v) => actualSet.has(normalizeStringToken(v)));
      const missing = expectedArr.filter((v) => !actualSet.has(normalizeStringToken(v)));

      let reason;
      if (res.passed) {
        reason =
          op === ELIGIBILITY_OPERATORS.IN
            ? `Student has ${matched.map(formatSkill).join(", ")}, which matches the required skills`
            : "Skill requirement satisfied";
      } else if (op === ELIGIBILITY_OPERATORS.NOT_CONTAINS) {
        reason = `Student has excluded skill(s): ${matched.map(formatSkill).join(", ")}`;
      } else if (op === ELIGIBILITY_OPERATORS.IN) {
        reason = `Student does not have any of the required skills: ${expectedArr.map(formatSkill).join(", ")}`;
      } else {
        reason = `Student is missing required skill(s): ${missing.map(formatSkill).join(", ")}`;
      }

      return makeOutcome(rule, {
        outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
        reason,
        actualValue: combinedActual,
      });
    },
  };
}

registerEligibilityRuleType(createSkillsRuleDefinition("SKILL", "Required Skills"));
registerEligibilityRuleType(createSkillsRuleDefinition("SKILLS", "Required Skills"));

function parseCertificationSpec(rawSpec, issuerMap = {}) {
  const raw = String(rawSpec || "").trim();
  if (raw.includes("|")) {
    const [titlePart, ...rest] = raw.split("|");
    return {
      raw,
      title: titlePart.trim(),
      issuer: rest.join("|").trim(),
    };
  }
  return {
    raw,
    title: raw,
    issuer: String(issuerMap[raw] || "").trim(),
  };
}

function isCertificationMatch(cert, spec) {
  const titleNorm = spec.title.toLowerCase();
  const certTitle = String(cert.normalizedTitle || cert.title || "").trim().toLowerCase();
  const certId = cert.id ? String(cert.id).trim().toLowerCase() : "";
  const titleMatches = certTitle === titleNorm || (certId && certId === titleNorm);
  if (!titleMatches) return false;
  if (spec.issuer) {
    const certIssuer = String(cert.normalizedIssuer || cert.issuer || "").trim().toLowerCase();
    return certIssuer === spec.issuer.toLowerCase();
  }
  return true;
}

registerEligibilityRuleType({
  ruleType: "CERTIFICATION",
  label: "Required Certifications",
  valueType: "string_list",
  allowedOperators: [
    ELIGIBILITY_OPERATORS.IN,
    ELIGIBILITY_OPERATORS.CONTAINS,
    ELIGIBILITY_OPERATORS.NOT_CONTAINS,
    ELIGIBILITY_OPERATORS.EQ,
  ],
  validateValue: validateTokenListValue,
  evaluate: (rule, ctx, options = {}) => {
    const rawCerts = ctx?.certifications;
    if (!Array.isArray(rawCerts) || rawCerts.length === 0) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Eligibility cannot be confirmed because student certifications are missing",
        actualValue: [],
      });
    }

    const nowMs =
      options?.now instanceof Date
        ? options.now.getTime()
        : options?.now
          ? new Date(options.now).getTime()
          : Date.now();

    const ownedCerts = rawCerts.filter(
      (c) => !c.studentId || !ctx?.studentId || String(c.studentId) === String(ctx.studentId),
    );

    const issuerMap = rule.metadata?.issuers || {};
    const expectedList = Array.isArray(rule.value) ? rule.value : [rule.value];
    const specs = expectedList.map((v) => parseCertificationSpec(v, issuerMap));
    const op =
      rule.operator === ELIGIBILITY_OPERATORS.EQ ? ELIGIBILITY_OPERATORS.CONTAINS : rule.operator;

    let expiredMatch = null;
    let inactiveMatch = null;
    const matchedSpecs = [];
    const missingSpecs = [];

    for (const spec of specs) {
      const candidates = ownedCerts.filter((c) => isCertificationMatch(c, spec));
      const activeValid = candidates.find((c) => {
        const statusOk = !c.status || String(c.status).trim().toLowerCase() === "active";
        if (!statusOk) return false;
        if (c.doesNotExpire === true || !c.expiryDate) return true;
        const expMs = new Date(c.expiryDate).getTime();
        return Number.isFinite(expMs) && expMs >= nowMs;
      });

      if (activeValid) {
        matchedSpecs.push(spec);
      } else {
        missingSpecs.push(spec);
        const expiredCandidate = candidates.find((c) => {
          const statusOk = !c.status || String(c.status).trim().toLowerCase() === "active";
          if (!statusOk || c.doesNotExpire === true || !c.expiryDate) return false;
          const expMs = new Date(c.expiryDate).getTime();
          return Number.isFinite(expMs) && expMs < nowMs;
        });
        if (expiredCandidate && !expiredMatch) {
          expiredMatch = expiredCandidate;
        } else if (candidates.length > 0 && !inactiveMatch) {
          inactiveMatch = candidates[0];
        }
      }
    }

    let passed;
    if (op === ELIGIBILITY_OPERATORS.IN) {
      passed = matchedSpecs.length > 0;
    } else if (op === ELIGIBILITY_OPERATORS.NOT_CONTAINS) {
      passed = matchedSpecs.length === 0;
    } else {
      passed = missingSpecs.length === 0;
    }

    let reason;
    if (passed) {
      reason =
        op === ELIGIBILITY_OPERATORS.IN
          ? `Student has ${matchedSpecs.map((s) => s.title).join(", ")}, which matches one of the configured certifications`
          : "Student has all required certifications";
    } else if (op === ELIGIBILITY_OPERATORS.NOT_CONTAINS) {
      reason = `Student has excluded certification(s): ${matchedSpecs.map((s) => s.title).join(", ")}`;
    } else if (expiredMatch) {
      reason = `The required certification is expired (${expiredMatch.title})`;
    } else if (inactiveMatch) {
      reason = `The required certification (${inactiveMatch.title}) is not active`;
    } else if (op === ELIGIBILITY_OPERATORS.IN) {
      reason = `Student does not have any of the required certifications: ${specs.map((s) => s.title).join(", ")}`;
    } else {
      reason = `Student is missing required certification(s): ${missingSpecs.map((s) => s.title).join(", ")}`;
    }

    return makeOutcome(rule, {
      outcome: passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason,
      actualValue: ownedCerts.map((c) => c.title),
    });
  },
});

registerEligibilityRuleType({
  ruleType: "INSTITUTE",
  label: "Institute Scope",
  valueType: "string_list",
  allowedOperators: [
    ELIGIBILITY_OPERATORS.EQ,
    ELIGIBILITY_OPERATORS.IN,
    ELIGIBILITY_OPERATORS.NOT_IN,
  ],
  validateValue: validateStringTokenValue,
  evaluate: (rule, ctx) => {
    const actual = ctx?.institute?.id;
    const res = compareStringToken(rule.operator, actual, rule.value);
    if (res.missing) {
      return makeOutcome(rule, {
        outcome: ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
        reason: "Eligibility cannot be confirmed because institute is missing",
        actualValue: null,
      });
    }
    return makeOutcome(rule, {
      outcome: res.passed ? ELIGIBILITY_RULE_OUTCOME.PASSED : ELIGIBILITY_RULE_OUTCOME.FAILED,
      reason: res.passed ? "Institute requirement satisfied" : "Institute requirement not satisfied",
      actualValue: actual,
    });
  },
});
