import {
  ELIGIBILITY_CRITICALITY,
  ELIGIBILITY_GROUP_LOGIC,
  ELIGIBILITY_OPERATORS,
  MAX_ELIGIBILITY_GROUP_DEPTH,
  MAX_ELIGIBILITY_RULES_COUNT,
} from "./eligibilityRule.constants.js";
import { getRuleTypeDefinition } from "./eligibilityRule.registry.js";
import { BadRequestError } from "../../errors/customErrors.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype", "eval", "function", "script"]);
const VALID_OPERATORS = new Set(Object.values(ELIGIBILITY_OPERATORS));
const VALID_LOGIC = new Set(Object.values(ELIGIBILITY_GROUP_LOGIC));
const OPERATOR_ALIAS_MAP = Object.freeze({
  ">=": ELIGIBILITY_OPERATORS.GTE,
  "<=": ELIGIBILITY_OPERATORS.LTE,
  ">": ELIGIBILITY_OPERATORS.GT,
  "<": ELIGIBILITY_OPERATORS.LT,
  "=": ELIGIBILITY_OPERATORS.EQ,
  "==": ELIGIBILITY_OPERATORS.EQ,
  "!=": ELIGIBILITY_OPERATORS.NEQ,
});

function assertSafeObject(obj, label) {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw new BadRequestError(`${label} must be a plain object`);
  }
  for (const key of Object.keys(obj)) {
    if (key.startsWith("$") || FORBIDDEN_KEYS.has(key.toLowerCase())) {
      throw new BadRequestError(`Forbidden key '${key}' in ${label}`);
    }
  }
}

function assertSafeValue(val, label) {
  if (typeof val === "function" || typeof val === "symbol") {
    throw new BadRequestError(`Executable value not allowed in ${label}`);
  }
  if (val && typeof val === "object") {
    if (Array.isArray(val)) {
      val.forEach((item, idx) => assertSafeValue(item, `${label}[${idx}]`));
    } else {
      for (const k of Object.keys(val)) {
        if (k.startsWith("$") || FORBIDDEN_KEYS.has(k.toLowerCase())) {
          throw new BadRequestError(`Forbidden operator/key '${k}' in ${label}`);
        }
      }
    }
  }
}

/**
 * Validates and normalizes a single eligibility rule against the registry.
 */
export function validateEligibilityRule(rawRule, seenIds = new Set()) {
  assertSafeObject(rawRule, "eligibility rule");
  const rawInputValue = rawRule.value !== undefined ? rawRule.value : rawRule.values;
  assertSafeValue(rawInputValue, "rule.value");
  if (rawRule.metadata !== undefined) {
    assertSafeValue(rawRule.metadata, "rule.metadata");
  }

  const ruleId =
    typeof rawRule.rule_id === "string" && rawRule.rule_id.trim()
      ? rawRule.rule_id.trim()
      : null;
  if (!ruleId) {
    throw new BadRequestError("Each eligibility rule must have a non-empty rule_id");
  }
  if (seenIds.has(ruleId)) {
    throw new BadRequestError(`Duplicate eligibility rule_id '${ruleId}'`);
  }
  seenIds.add(ruleId);

  const rawType = rawRule.rule_type ?? rawRule.conditionType;
  const def = getRuleTypeDefinition(rawType);
  if (!def) {
    throw new BadRequestError(`Unsupported eligibility rule_type: ${rawType}`);
  }

  const rawOp = String(rawRule.operator || "").trim().toUpperCase();
  const operator = OPERATOR_ALIAS_MAP[rawOp] || rawOp;
  if (!VALID_OPERATORS.has(operator)) {
    throw new BadRequestError(`Unsupported eligibility operator: ${rawRule.operator}`);
  }
  if (!def.allowedOperators.includes(operator)) {
    throw new BadRequestError(
      `Operator '${operator}' is not compatible with rule_type '${def.ruleType}'`,
    );
  }

  let normalizedValue = rawInputValue;
  if (
    operator === ELIGIBILITY_OPERATORS.BETWEEN &&
    !Array.isArray(normalizedValue) &&
    rawRule.secondaryValue !== undefined
  ) {
    normalizedValue = [normalizedValue, rawRule.secondaryValue];
  }

  const valueErr = def.validateValue(operator, normalizedValue);
  if (valueErr) {
    throw new BadRequestError(`Invalid value for ${def.ruleType} (${operator}): ${valueErr}`);
  }

  if (def.valueType === "number") {
    if (Array.isArray(normalizedValue)) {
      normalizedValue = normalizedValue.map((v) => Number(v));
    } else {
      normalizedValue = Number(normalizedValue);
    }
  }

  const required = rawRule.required !== false;
  return {
    rule_id: ruleId,
    rule_type: def.ruleType,
    operator,
    value: normalizedValue,
    required,
    criticality: required ? ELIGIBILITY_CRITICALITY.BLOCKING : ELIGIBILITY_CRITICALITY.NON_BLOCKING,
    enabled: rawRule.enabled !== false,
    priority: Number.isFinite(Number(rawRule.priority)) ? Number(rawRule.priority) : 0,
    metadata: rawRule.metadata && typeof rawRule.metadata === "object" ? rawRule.metadata : {},
  };
}

/**
 * Validates a structured AND/OR rule group recursively with bounded depth, cycle detection, and rule count.
 */
export function validateRuleGroup(
  rawGroup,
  {
    depth = 1,
    seenIds = new Set(),
    seenGroupIds = new Set(),
    seenObjects = new Set(),
    counter = { count: 0 },
  } = {},
) {
  if (depth > MAX_ELIGIBILITY_GROUP_DEPTH) {
    throw new BadRequestError(`Eligibility rule group depth cannot exceed ${MAX_ELIGIBILITY_GROUP_DEPTH}`);
  }
  assertSafeObject(rawGroup, "rule group");
  if (seenObjects.has(rawGroup)) {
    throw new BadRequestError("Circular reference detected in eligibility rule group");
  }
  seenObjects.add(rawGroup);

  if (depth > 1 && (rawGroup.logic === undefined || rawGroup.logic === null || String(rawGroup.logic).trim() === "")) {
    throw new BadRequestError("Nested rule group must specify a logical operator (AND or OR)");
  }

  const logic = String(rawGroup.logic || ELIGIBILITY_GROUP_LOGIC.AND).trim().toUpperCase();
  if (!VALID_LOGIC.has(logic)) {
    throw new BadRequestError(`Invalid rule group logic '${rawGroup.logic}'; expected AND or OR`);
  }

  const groupId =
    typeof rawGroup.group_id === "string" && rawGroup.group_id.trim()
      ? rawGroup.group_id.trim()
      : `group_${depth}_${seenGroupIds.size + 1}`;

  if (seenGroupIds.has(groupId)) {
    throw new BadRequestError(`Duplicate eligibility group_id '${groupId}'`);
  }
  seenGroupIds.add(groupId);

  if (rawGroup.rules !== undefined && !Array.isArray(rawGroup.rules)) {
    throw new BadRequestError("Rule group 'rules' must be an array");
  }
  if (rawGroup.groups !== undefined && !Array.isArray(rawGroup.groups)) {
    throw new BadRequestError("Rule group 'groups' must be an array");
  }

  const rawRules = Array.isArray(rawGroup.rules) ? rawGroup.rules : [];
  const rules = rawRules.map((r) => {
    counter.count += 1;
    if (counter.count > MAX_ELIGIBILITY_RULES_COUNT) {
      throw new BadRequestError(`Maximum ${MAX_ELIGIBILITY_RULES_COUNT} eligibility rules allowed per rule set`);
    }
    return validateEligibilityRule(r, seenIds);
  });

  const rawChildGroups = Array.isArray(rawGroup.groups) ? rawGroup.groups : [];
  const groups = rawChildGroups.map((g) =>
    validateRuleGroup(g, {
      depth: depth + 1,
      seenIds,
      seenGroupIds,
      seenObjects,
      counter,
    }),
  );

  seenObjects.delete(rawGroup);

  if (depth > 1 && rules.length === 0 && groups.length === 0) {
    throw new BadRequestError("Nested eligibility rule groups cannot be empty");
  }

  return {
    group_id: groupId,
    logic,
    rules,
    groups,
  };
}

/**
 * Validates a full rule-set payload (supports either `rootGroup` or flat `rules` array).
 */
export function validateEligibilityRuleSetPayload(payload = {}) {
  assertSafeObject(payload, "eligibility rule set");

  const seenIds = new Set();
  const counter = { count: 0 };

  let rootGroup;
  if (payload.rootGroup) {
    rootGroup = validateRuleGroup(payload.rootGroup, { depth: 1, seenIds, counter });
  } else {
    rootGroup = validateRuleGroup(
      {
        group_id: "root",
        logic: ELIGIBILITY_GROUP_LOGIC.AND,
        rules: Array.isArray(payload.rules) ? payload.rules : [],
        groups: [],
      },
      { depth: 1, seenIds, counter },
    );
  }

  return {
    active: payload.active !== false,
    rootGroup,
  };
}
