import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  validateEligibilityRule,
  validateEligibilityRuleSetPayload,
} from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-08 — Batch Conditions Unit Tests", () => {
  it("supports single batch (EQ) and multiple batches (IN, including values alias and range formats)", () => {
    const eqRule = validateEligibilityRule({
      rule_id: "batch_eq",
      conditionType: "BATCH",
      operator: "=",
      value: "2026",
    });
    const passRes = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [eqRule], groups: [] } },
      { batch: { value: "2026" } },
    );
    assert.equal(passRes.eligible, true);
    assert.match(passRes.passedRules[0].reason, /Student belongs to the 2026 batch/);

    const failRes = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [eqRule], groups: [] } },
      { batch: { value: "2025" } },
    );
    assert.equal(failRes.eligible, false);
    assert.match(failRes.failedRules[0].reason, /Student belongs to the 2025 batch/);
    assert.match(failRes.failedRules[0].reason, /restricted to 2026/);

    const inRule = validateEligibilityRule({
      rule_id: "batch_in",
      conditionType: "BATCH",
      operator: "IN",
      values: ["2025", "2026", "2022-2026"],
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
        { batch: { value: "2025" } },
      ).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
        { batch: { value: "2022-2026" } },
      ).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
        { batch: { value: "2024" } },
      ).eligible,
      false,
    );
  });

  it("rejects empty list, invalid batch strings, duplicate batches, and unsupported operators", () => {
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "b1", conditionType: "BATCH", operator: "IN", values: [] }),
    );
    assert.throws(() =>
      validateEligibilityRule({
        rule_id: "b2",
        conditionType: "BATCH",
        operator: "IN",
        values: ["invalid-batch"],
      }),
    );
    assert.throws(() =>
      validateEligibilityRule({
        rule_id: "b3",
        conditionType: "BATCH",
        operator: "IN",
        values: ["2026", "2026"],
      }),
    );
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "b4", conditionType: "BATCH", operator: "GTE", value: "2026" }),
    );
  });

  it("handles missing academic_batch as INCOMPLETE_PROFILE and never substitutes graduation/admission year", () => {
    for (const rawBatch of [null, undefined, ""]) {
      const ctx = buildStudentEligibilityContextFromData({
        student: {
          _id: "stu_no_batch",
          academic_batch: rawBatch,
          expected_graduation_year: 2026,
          admission_year: 2022,
        },
      });
      assert.equal(ctx.batch.value, null);

      const res = evaluateEligibilityRuleSet(
        {
          active: true,
          rootGroup: {
            group_id: "root",
            logic: "AND",
            rules: [{ rule_id: "b", rule_type: "BATCH", operator: "IN", value: ["2026"] }],
            groups: [],
          },
        },
        ctx,
      );
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
      assert.match(res.missingDataRules[0].reason, /Student batch could not be determined/);
    }
  });

  it("reflects authoritative student batch changes", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "b", conditionType: "BATCH", operator: "IN", value: ["2026"] }],
    });

    const ctx2026 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1", academic_batch: "2026" },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, ctx2026).eligible, true);

    const ctx2027 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1", academic_batch: "2027" },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, ctx2027).eligible, false);
  });

  it("evaluates BATCH combined with COURSE, CGPA, ACTIVE_BACKLOGS, and OR groups", () => {
    const COURSE_CSE = "65f200000000000000000001";
    const andRuleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "batch", conditionType: "BATCH", operator: "IN", value: ["2026"] },
        { rule_id: "course", conditionType: "COURSE", operator: "IN", value: [COURSE_CSE] },
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "act", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 2 },
      ],
    });

    assert.equal(
      evaluateEligibilityRuleSet(andRuleSet, {
        batch: { value: "2026" },
        course: { id: COURSE_CSE, name: "CSE" },
        academic: { cgpa: 8.0 },
        backlog: { active: 1 },
      }).eligible,
      true,
    );

    assert.equal(
      evaluateEligibilityRuleSet(andRuleSet, {
        batch: { value: "2025" },
        course: { id: COURSE_CSE, name: "CSE" },
        academic: { cgpa: 8.0 },
        backlog: { active: 1 },
      }).eligible,
      false,
    );

    const orRuleSet = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root_or",
        logic: "OR",
        rules: [
          { rule_id: "b_or", conditionType: "BATCH", operator: "IN", value: ["2025", "2026"] },
          { rule_id: "c_or", conditionType: "COURSE", operator: "IN", value: [COURSE_CSE] },
        ],
        groups: [],
      },
    });
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, {
        batch: { value: "2024" },
        course: { id: COURSE_CSE, name: "CSE" },
      }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, {
        batch: { value: "2024" },
        course: { id: "other", name: "MECH" },
      }).eligible,
      false,
    );
  });
});
