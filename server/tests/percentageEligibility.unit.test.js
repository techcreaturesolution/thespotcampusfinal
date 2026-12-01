import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  validateEligibilityRule,
  validateEligibilityRuleSetPayload,
} from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-03 — Percentage Conditions Unit Tests", () => {
  const evalSinglePercentage = (operator, value, percentage, secondaryValue) => {
    const rule = validateEligibilityRule({
      rule_id: "pct_rule",
      conditionType: "PERCENTAGE",
      operator,
      value,
      ...(secondaryValue !== undefined ? { secondaryValue } : {}),
    });
    return evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [rule], groups: [] } },
      { academic: { percentage } },
    );
  };

  it("supports GTE, LTE, GT, LT, EQ, and BETWEEN (including symbolic aliases and secondaryValue)", () => {
    assert.equal(evalSinglePercentage(">=", 60, 72.5).eligible, true);
    assert.equal(evalSinglePercentage(">=", 60, 59.99).eligible, false);
    assert.equal(evalSinglePercentage("<=", 80, 80).eligible, true);
    assert.equal(evalSinglePercentage("<=", 80, 80.01).eligible, false);
    assert.equal(evalSinglePercentage(">", 60, 60).eligible, false);
    assert.equal(evalSinglePercentage(">", 60, 60.01).eligible, true);
    assert.equal(evalSinglePercentage("<", 80, 80).eligible, false);
    assert.equal(evalSinglePercentage("<", 80, 79.99).eligible, true);
    assert.equal(evalSinglePercentage("=", 75, 75).eligible, true);
    assert.equal(evalSinglePercentage("=", 75, 74.99).eligible, false);

    // Range via array and via secondaryValue
    assert.equal(evalSinglePercentage("BETWEEN", [60, 80], 59.99).eligible, false);
    assert.equal(evalSinglePercentage("BETWEEN", [60, 80], 60).eligible, true);
    assert.equal(evalSinglePercentage("BETWEEN", 60, 70, 80).eligible, true);
    assert.equal(evalSinglePercentage("BETWEEN", 60, 80, 80).eligible, true);
    assert.equal(evalSinglePercentage("BETWEEN", 60, 80.01, 80).eligible, false);
  });

  it("handles decimal boundaries cleanly without floating-point drift", () => {
    assert.equal(evalSinglePercentage("GTE", 60, 59.99).eligible, false);
    assert.equal(evalSinglePercentage("GTE", 60, 60.0).eligible, true);
    assert.equal(evalSinglePercentage("GTE", 60, 60.01).eligible, true);
    assert.equal(evalSinglePercentage("EQ", 72.75, "72.75").eligible, true);
    assert.equal(evalSinglePercentage("GTE", 87.25, 87.25).eligible, true);
  });

  it("returns clear failure reason with required percentage and student percentage", () => {
    const singleFail = evalSinglePercentage("GTE", 60, 57.5);
    assert.equal(singleFail.eligible, false);
    assert.equal(singleFail.status, ELIGIBILITY_OVERALL_STATUS.INELIGIBLE);
    assert.match(singleFail.failedRules[0].reason, /Percentage requirement not met/);
    assert.match(singleFail.failedRules[0].reason, /GTE 60%/);
    assert.match(singleFail.failedRules[0].reason, /57\.5%/);

    const rangeFail = evalSinglePercentage("BETWEEN", 60, 82.5, 80);
    assert.equal(rangeFail.eligible, false);
    assert.match(rangeFail.failedRules[0].reason, /60%–80%/);
    assert.match(rangeFail.failedRules[0].reason, /82\.5%/);
  });

  it("handles missing student percentage (null, undefined, empty string) as INCOMPLETE_PROFILE and NEVER converts to 0", () => {
    for (const rawPct of [null, undefined, ""]) {
      const ctx = buildStudentEligibilityContextFromData({
        student: { _id: "s1", percentage: rawPct },
      });
      assert.equal(ctx.academic.percentage, null);

      const res = evaluateEligibilityRuleSet(
        {
          active: true,
          rootGroup: {
            group_id: "root",
            logic: "AND",
            rules: [{ rule_id: "r1", rule_type: "PERCENTAGE", operator: "GTE", value: 0 }],
            groups: [],
          },
        },
        ctx,
      );
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
    }
  });

  it("rejects invalid percentage inputs, out-of-range values, bad ranges, and malformed payloads", () => {
    const invalidPayloads = [
      { rule_id: "r1", rule_type: "PERCENTAGE", operator: "GTE", value: null },
      { rule_id: "r2", rule_type: "PERCENTAGE", operator: "GTE", value: undefined },
      { rule_id: "r3", rule_type: "PERCENTAGE", operator: "GTE", value: "" },
      { rule_id: "r4", rule_type: "PERCENTAGE", operator: "GTE", value: "abc" },
      { rule_id: "r5", rule_type: "PERCENTAGE", operator: "GTE", value: NaN },
      { rule_id: "r6", rule_type: "PERCENTAGE", operator: "GTE", value: -1 },
      { rule_id: "r7", rule_type: "PERCENTAGE", operator: "GTE", value: 101 },
      { rule_id: "r8", rule_type: "PERCENTAGE", operator: "BETWEEN", value: [60] },
      { rule_id: "r9", rule_type: "PERCENTAGE", operator: "BETWEEN", value: [undefined, 80] },
      { rule_id: "r10", rule_type: "PERCENTAGE", operator: "BETWEEN", value: [80, 60] },
      { rule_id: "r11", rule_type: "PERCENTAGE", operator: "CONTAINS", value: 60 },
      { rule_id: "r12", rule_type: "INVALID_TYPE", operator: "GTE", value: 60 },
      "not_an_object",
    ];

    for (const payload of invalidPayloads) {
      assert.throws(() => validateEligibilityRule(payload));
    }
  });

  it("evaluates PERCENTAGE combined with CGPA, BACKLOG, BRANCH (AND + OR groups)", () => {
    const andRuleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "pct", rule_type: "PERCENTAGE", operator: ">=", value: 60 },
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "backlogs", rule_type: "BACKLOG", operator: "<=", value: 2 },
        { rule_id: "branch", rule_type: "BRANCH", operator: "EQ", value: "CSE" },
      ],
    });

    const eligibleCtx = {
      academic: { percentage: 68.5, cgpa: 7.5 },
      backlog: { total: 1 },
      branch: { name: "CSE" },
    };
    assert.equal(evaluateEligibilityRuleSet(andRuleSet, eligibleCtx).eligible, true);

    const lowPctCtx = {
      academic: { percentage: 58.0, cgpa: 7.5 },
      backlog: { total: 1 },
      branch: { name: "CSE" },
    };
    const lowPctRes = evaluateEligibilityRuleSet(andRuleSet, lowPctCtx);
    assert.equal(lowPctRes.eligible, false);
    assert.equal(lowPctRes.failedRules[0].ruleId, "pct");

    const orRuleSet = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root_or",
        logic: "OR",
        rules: [
          { rule_id: "pct_or", rule_type: "PERCENTAGE", operator: ">=", value: 75 },
          { rule_id: "cgpa_or", rule_type: "CGPA", operator: ">=", value: 8.0 },
        ],
        groups: [],
      },
    });
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, { academic: { percentage: 76, cgpa: 7.1 } }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, { academic: { percentage: 70, cgpa: 8.2 } }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, { academic: { percentage: 70, cgpa: 7.5 } }).eligible,
      false,
    );
  });
});
