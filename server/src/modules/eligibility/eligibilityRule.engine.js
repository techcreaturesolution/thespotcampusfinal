import {
  ELIGIBILITY_ENGINE_VERSION,
  ELIGIBILITY_GROUP_LOGIC,
  ELIGIBILITY_OVERALL_STATUS,
  ELIGIBILITY_RULE_OUTCOME,
} from "./eligibilityRule.constants.js";
import { getRuleTypeDefinition } from "./eligibilityRule.registry.js";
import { generateRejectionReasons } from "./rejectionReason.service.js";

/**
 * S4-01 — Pure Deterministic Eligibility Evaluation Engine
 * Operates exclusively on a normalized RuleSet + StudentEligibilityContext (zero DB queries).
 */

function evaluateRuleNode(rule, studentContext, options = {}, evalCache = null) {
  if (rule.enabled === false) {
    return null;
  }
  const cacheKey = evalCache
    ? `${rule.rule_type}:${rule.operator}:${JSON.stringify(rule.value)}:${rule.required !== false}`
    : null;
  if (cacheKey && evalCache.has(cacheKey)) {
    const cached = evalCache.get(cacheKey);
    return { ...cached, ruleId: rule.rule_id };
  }

  const def = getRuleTypeDefinition(rule.rule_type);
  if (!def) {
    return {
      eligible: false,
      outcome: ELIGIBILITY_RULE_OUTCOME.FAILED,
      ruleId: rule.rule_id,
      ruleType: rule.rule_type,
      operator: rule.operator,
      required: rule.required !== false,
      reason: `Unregistered rule type: ${rule.rule_type}`,
      actualValue: null,
      expectedValue: rule.value ?? null,
      metadata: {},
    };
  }
  const evaluated = def.evaluate(rule, studentContext, options);
  if (cacheKey && evalCache) {
    evalCache.set(cacheKey, evaluated);
  }
  return evaluated;
}

function evaluateGroupNode(group, studentContext, collector, options = {}, evalCache = null) {
  const logic = String(group?.logic || ELIGIBILITY_GROUP_LOGIC.AND).toUpperCase();
  const sortedRules = [...(group?.rules || [])].sort((a, b) => {
    const pDiff = Number(a.priority || 0) - Number(b.priority || 0);
    if (pDiff !== 0) return pDiff;
    return String(a.rule_id || "").localeCompare(String(b.rule_id || ""));
  });

  const blockingResults = [];
  const localFailed = [];
  const localMissing = [];
  const ruleTrees = [];

  for (const rule of sortedRules) {
    const res = evaluateRuleNode(rule, studentContext, options, evalCache);
    if (!res) continue;

    collector.evaluatedRules.push(res);
    ruleTrees.push({
      ruleId: res.ruleId,
      ruleType: res.ruleType,
      operator: res.operator,
      passed: res.outcome === ELIGIBILITY_RULE_OUTCOME.PASSED,
      outcome: res.outcome,
      reason: res.reason,
    });

    if (res.outcome === ELIGIBILITY_RULE_OUTCOME.PASSED) {
      collector.passedRules.push(res);
    } else if (res.required === false) {
      collector.warnings.push(res);
    } else if (res.outcome === ELIGIBILITY_RULE_OUTCOME.MISSING_DATA) {
      localMissing.push(res);
    } else {
      localFailed.push(res);
    }

    // Only blocking (required) rules determine group boolean satisfaction
    if (res.required !== false) {
      blockingResults.push({
        passed: res.outcome === ELIGIBILITY_RULE_OUTCOME.PASSED,
        missing: res.outcome === ELIGIBILITY_RULE_OUTCOME.MISSING_DATA,
      });
    }
  }

  const childTrees = [];
  for (const childGroup of group?.groups || []) {
    const childRes = evaluateGroupNode(childGroup, studentContext, collector, options, evalCache);
    if (childRes.hasBlockingCriteria) {
      childTrees.push(childRes.tree);
      blockingResults.push({
        passed: childRes.passed,
        missing: childRes.missing,
      });
    }
  }

  if (blockingResults.length === 0) {
    return {
      passed: true,
      missing: false,
      hasBlockingCriteria: false,
      tree: {
        groupId: group?.group_id || "root",
        logic,
        passed: true,
        missing: false,
        rules: ruleTrees,
        groups: childTrees,
      },
    };
  }

  if (logic === ELIGIBILITY_GROUP_LOGIC.OR) {
    const anyPassed = blockingResults.some((r) => r.passed);
    const anyMissing = !anyPassed && blockingResults.some((r) => r.missing);
    if (!anyPassed) {
      collector.failedRules.push(...localFailed);
      collector.missingDataRules.push(...localMissing);
    }
    return {
      passed: anyPassed,
      missing: anyMissing,
      hasBlockingCriteria: true,
      tree: {
        groupId: group?.group_id || "root",
        logic,
        passed: anyPassed,
        missing: anyMissing,
        rules: ruleTrees,
        groups: childTrees,
      },
    };
  }

  // AND logic
  collector.failedRules.push(...localFailed);
  collector.missingDataRules.push(...localMissing);
  const allPassed = blockingResults.every((r) => r.passed);
  const anyFailed = blockingResults.some((r) => !r.passed && !r.missing);
  const anyMissing = !allPassed && !anyFailed && blockingResults.some((r) => r.missing);
  return {
    passed: allPassed,
    missing: anyMissing,
    hasBlockingCriteria: true,
    tree: {
      groupId: group?.group_id || "root",
      logic,
      passed: allPassed,
      missing: anyMissing,
      rules: ruleTrees,
      groups: childTrees,
    },
  };
}

/**
 * Evaluates a structured EligibilityRuleSet against a StudentEligibilityContext.
 */
export function evaluateEligibilityRuleSet(ruleSet, studentContext, { now = new Date() } = {}) {
  const evaluatedAt = now instanceof Date ? now.toISOString() : new Date(now).toISOString();

  if (!ruleSet || ruleSet.active === false) {
    return {
      eligible: true,
      status: ELIGIBILITY_OVERALL_STATUS.ELIGIBLE,
      evaluatedRules: [],
      passedRules: [],
      failedRules: [],
      missingDataRules: [],
      warnings: [],
      evaluatedAt,
      engineVersion: ELIGIBILITY_ENGINE_VERSION,
      ruleSetVersion: ruleSet?.ruleSetVersion || 1,
      rejection_reasons: [],
    };
  }

  const rootGroup = ruleSet.rootGroup || {
    group_id: "root",
    logic: ELIGIBILITY_GROUP_LOGIC.AND,
    rules: ruleSet.rules || [],
    groups: [],
  };

  const collector = {
    evaluatedRules: [],
    passedRules: [],
    failedRules: [],
    missingDataRules: [],
    warnings: [],
  };

  const evalOptions = { now: now instanceof Date ? now : new Date(now) };
  const evalCache = new Map();
  const rootOutcome = evaluateGroupNode(rootGroup, studentContext, collector, evalOptions, evalCache);

  let status = ELIGIBILITY_OVERALL_STATUS.ELIGIBLE;
  if (!rootOutcome.passed) {
    status = rootOutcome.missing
      ? ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE
      : ELIGIBILITY_OVERALL_STATUS.INELIGIBLE;
  }

  const rawEvalResult = {
    eligible: rootOutcome.passed,
    status,
    groupTree: rootOutcome.tree,
    evaluatedRules: collector.evaluatedRules,
    passedRules: collector.passedRules,
    failedRules: collector.failedRules,
    missingDataRules: collector.missingDataRules,
    warnings: collector.warnings,
    evaluatedAt,
    engineVersion: ELIGIBILITY_ENGINE_VERSION,
    ruleSetVersion: ruleSet.ruleSetVersion || 1,
  };

  return {
    ...rawEvalResult,
    rejection_reasons: generateRejectionReasons(rawEvalResult),
  };
}
