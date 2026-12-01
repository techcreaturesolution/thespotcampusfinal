import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import { validateEligibilityRule, validateEligibilityRuleSetPayload } from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-02 — CGPA Conditions Unit Tests", () => {
  const evalSingleCgpa = (operator, value, cgpa, secondaryValue) => {
    const rule = validateEligibilityRule({
      rule_id: "cgpa_rule",
      rule_type: "CGPA",
      operator,
      value,
      ...(secondaryValue !== undefined ? { secondaryValue } : {}),
    });
    return evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [rule], groups: [] } },
      { academic: { cgpa } },
    );
  };

  it("supports GTE, LTE, GT, LT, EQ, and BETWEEN (including symbolic aliases and secondaryValue)", () => {
    assert.equal(evalSingleCgpa(">=", 7.0, 7.2).eligible, true);
    assert.equal(evalSingleCgpa(">=", 7.0, 6.9).eligible, false);
    assert.equal(evalSingleCgpa("<=", 8.0, 8.0).eligible, true);
    assert.equal(evalSingleCgpa("<=", 8.0, 8.1).eligible, false);
    assert.equal(evalSingleCgpa(">", 7.0, 7.0).eligible, false);
    assert.equal(evalSingleCgpa(">", 7.0, 7.01).eligible, true);
    assert.equal(evalSingleCgpa("<", 8.0, 8.0).eligible, false);
    assert.equal(evalSingleCgpa("<", 8.0, 7.99).eligible, true);
    assert.equal(evalSingleCgpa("=", 8.5, 8.5).eligible, true);
    assert.equal(evalSingleCgpa("=", 8.5, 8.49).eligible, false);

    // Range via array and via secondaryValue
    assert.equal(evalSingleCgpa("BETWEEN", [7.0, 9.0], 6.9).eligible, false);
    assert.equal(evalSingleCgpa("BETWEEN", [7.0, 9.0], 7.0).eligible, true);
    assert.equal(evalSingleCgpa("BETWEEN", 7.0, 8.5, 9.0).eligible, true);
    assert.equal(evalSingleCgpa("BETWEEN", 7.0, 9.0, 9.0).eligible, true);
    assert.equal(evalSingleCgpa("BETWEEN", 7.0, 9.1, 9.0).eligible, false);
  });

  it("handles boundary precision cleanly without floating-point drift", () => {
    assert.equal(evalSingleCgpa("GTE", 7.0, 7.0).eligible, true);
    assert.equal(evalSingleCgpa("GTE", 7.0, 6.99).eligible, false);
    assert.equal(evalSingleCgpa("GTE", 7.0, 7.01).eligible, true);
    assert.equal(evalSingleCgpa("EQ", 8.1, "8.10").eligible, true);
  });

  it("returns clear failure reason with required threshold and student CGPA", () => {
    const res = evalSingleCgpa("GTE", 7.0, 6.8);
    assert.equal(res.eligible, false);
    assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INELIGIBLE);
    assert.match(res.failedRules[0].reason, /CGPA requirement not met/);
    assert.match(res.failedRules[0].reason, /GTE 7/);
    assert.match(res.failedRules[0].reason, /6\.8/);
  });

  it("handles missing student CGPA (null, undefined, empty string) as INCOMPLETE_PROFILE and NEVER converts to 0", () => {
    for (const rawCgpa of [null, undefined, ""]) {
      const ctx = buildStudentEligibilityContextFromData({ student: { _id: "s1", cgpa: rawCgpa } });
      assert.equal(ctx.academic.cgpa, null);

      const res = evaluateEligibilityRuleSet(
        {
          active: true,
          rootGroup: {
            group_id: "root",
            logic: "AND",
            rules: [{ rule_id: "r1", rule_type: "CGPA", operator: "GTE", value: 0 }],
            groups: [],
          },
        },
        ctx,
      );
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
    }
  });

  it("rejects invalid CGPA inputs (NaN, Infinity, negative, >10, non-numeric, [], whitespace, reversed range)", () => {
    const badInputs = [
      { operator: "GTE", value: NaN },
      { operator: "GTE", value: Infinity },
      { operator: "GTE", value: -0.5 },
      { operator: "GTE", value: 10.5 },
      { operator: "GTE", value: "abc" },
      { operator: "GTE", value: "" },
      { operator: "GTE", value: "   " },
      { operator: "GTE", value: [] },
      { operator: "GTE", value: null },
      { operator: "CONTAINS", value: 7.0 },
      { operator: "BETWEEN", value: [7.0] },
      { operator: "BETWEEN", value: [9.0, 7.0] },
      { operator: "BETWEEN", value: 7.0, secondaryValue: 11.0 },
    ];

    for (const bad of badInputs) {
      assert.throws(() =>
        validateEligibilityRule({ rule_id: "bad_cgpa", rule_type: "CGPA", ...bad }),
      );
    }
  });

  it("supports CGPA combined with other conditions in AND/OR groups", () => {
    const payload = validateEligibilityRuleSetPayload({
      active: true,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [
          { rule_id: "cgpa_min", rule_type: "CGPA", operator: ">=", value: 7.0 },
          { rule_id: "backlogs", rule_type: "BACKLOG", operator: "<=", value: 2 },
        ],
        groups: [
          {
            group_id: "or_grp",
            logic: "OR",
            rules: [
              { rule_id: "cgpa_high", rule_type: "CGPA", operator: ">=", value: 8.0 },
              { rule_id: "branch", rule_type: "BRANCH", operator: "IN", value: ["CSE"] },
            ],
            groups: [],
          },
        ],
      },
    });

    const passCtx = { academic: { cgpa: 7.5 }, backlog: { total: 1 }, branch: { name: "CSE" } };
    assert.equal(evaluateEligibilityRuleSet(payload, passCtx).eligible, true);

    const failCtx = { academic: { cgpa: 7.5 }, backlog: { total: 1 }, branch: { name: "MECH" } };
    assert.equal(evaluateEligibilityRuleSet(payload, failCtx).eligible, false);
  });
});
