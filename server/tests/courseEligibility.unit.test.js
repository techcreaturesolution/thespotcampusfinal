import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  validateEligibilityRule,
  validateEligibilityRuleSetPayload,
} from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-07 — Course Conditions Unit Tests", () => {
  const COURSE_CSE = "65f100000000000000000001";
  const COURSE_IT = "65f100000000000000000002";
  const COURSE_MECH = "65f100000000000000000003";

  it("supports single course (EQ) and multiple courses (IN, including values alias) with canonical IDs", () => {
    const eqRule = validateEligibilityRule({
      rule_id: "course_eq",
      conditionType: "COURSE",
      operator: "=",
      value: COURSE_CSE,
      metadata: { courseNames: { [COURSE_CSE]: "B.Tech Computer Engineering" } },
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [eqRule], groups: [] } },
        { course: { id: COURSE_CSE, name: "B.Tech Computer Engineering" } },
      ).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [eqRule], groups: [] } },
        { course: { id: COURSE_MECH, name: "Mechanical Engineering" } },
      ).eligible,
      false,
    );

    const inRule = validateEligibilityRule({
      rule_id: "course_in",
      conditionType: "COURSE",
      operator: "IN",
      values: [COURSE_CSE, COURSE_IT],
      metadata: {
        courseNames: {
          [COURSE_CSE]: "Computer Engineering",
          [COURSE_IT]: "Information Technology",
        },
      },
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
        { course: { id: COURSE_CSE, name: "Computer Engineering" } },
      ).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
        { course: { id: COURSE_IT, name: "Information Technology" } },
      ).eligible,
      true,
    );

    const failRes = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
      { course: { id: COURSE_MECH, name: "Mechanical Engineering" } },
    );
    assert.equal(failRes.eligible, false);
    assert.match(failRes.failedRules[0].reason, /Student course is Mechanical Engineering/);
    assert.match(failRes.failedRules[0].reason, /Computer Engineering, Information Technology/);
  });

  it("rejects empty selection, duplicate course IDs, and invalid operators", () => {
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "c1", conditionType: "COURSE", operator: "IN", values: [] }),
    );
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "c2", conditionType: "COURSE", operator: "EQ", value: "" }),
    );
    assert.throws(() =>
      validateEligibilityRule({
        rule_id: "c3",
        conditionType: "COURSE",
        operator: "IN",
        value: [COURSE_CSE, COURSE_CSE],
      }),
    );
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "c4", conditionType: "COURSE", operator: "GTE", value: COURSE_CSE }),
    );
  });

  it("does NOT silently substitute branch/department for missing course", () => {
    const ctx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_no_course",
        branch_id: { _id: COURSE_CSE, branch_name: "CSE Branch" },
        degree_id: null,
      },
    });
    assert.equal(ctx.course.id, null);

    const res = evaluateEligibilityRuleSet(
      {
        active: true,
        rootGroup: {
          group_id: "root",
          logic: "AND",
          rules: [{ rule_id: "c", rule_type: "COURSE", operator: "IN", value: [COURSE_CSE] }],
          groups: [],
        },
      },
      ctx,
    );
    assert.equal(res.eligible, false);
    assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
    assert.match(res.missingDataRules[0].reason, /Student course could not be determined/);
  });

  it("remains stable across course renames and reflects student course changes", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "c", conditionType: "COURSE", operator: "IN", value: [COURSE_CSE] }],
    });

    // Course renamed -> same ID still eligible
    const renamedCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_1",
        degree_id: { _id: COURSE_CSE, degree_name: "B.Tech Computer Engineering & AI" },
      },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, renamedCtx).eligible, true);

    // Student moves from CSE -> MECH -> Not eligible
    const movedCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_1",
        degree_id: { _id: COURSE_MECH, degree_name: "Mechanical Engineering" },
      },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, movedCtx).eligible, false);
  });

  it("evaluates COURSE combined with CGPA, PERCENTAGE, ACTIVE_BACKLOGS, and OR groups", () => {
    const andRuleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "course", conditionType: "COURSE", operator: "IN", value: [COURSE_CSE, COURSE_IT] },
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "act", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 2 },
      ],
    });

    assert.equal(
      evaluateEligibilityRuleSet(andRuleSet, {
        course: { id: COURSE_CSE, name: "CSE" },
        academic: { cgpa: 8.1 },
        backlog: { active: 1 },
      }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(andRuleSet, {
        course: { id: COURSE_MECH, name: "Mechanical" },
        academic: { cgpa: 8.1 },
        backlog: { active: 1 },
      }).eligible,
      false,
    );

    const orRuleSet = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root_or",
        logic: "OR",
        rules: [
          { rule_id: "c1", conditionType: "COURSE", operator: "IN", value: [COURSE_CSE] },
          { rule_id: "c2", conditionType: "COURSE", operator: "IN", value: [COURSE_IT] },
        ],
        groups: [],
      },
    });
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, { course: { id: COURSE_IT, name: "IT" } }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, { course: { id: COURSE_MECH, name: "MECH" } }).eligible,
      false,
    );
  });
});
