import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  validateEligibilityRule,
  validateEligibilityRuleSetPayload,
} from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-06 — Department Conditions Unit Tests", () => {
  const DEPT_CSE = "65f000000000000000000001";
  const DEPT_IT = "65f000000000000000000002";
  const DEPT_ECE = "65f000000000000000000003";
  const DEPT_MECH = "65f000000000000000000004";

  it("supports single department (EQ/NEQ) and multiple departments (IN/NOT_IN) using canonical IDs", () => {
    const eqRule = validateEligibilityRule({
      rule_id: "dept_eq",
      conditionType: "DEPARTMENT",
      operator: "=",
      value: DEPT_CSE,
      metadata: { departmentNames: { [DEPT_CSE]: "Computer Engineering" } },
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [eqRule], groups: [] } },
        { department: { id: DEPT_CSE, name: "Computer Engineering" } },
      ).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [eqRule], groups: [] } },
        { department: { id: DEPT_IT, name: "Information Technology" } },
      ).eligible,
      false,
    );

    const inRule = validateEligibilityRule({
      rule_id: "dept_in",
      conditionType: "DEPARTMENT",
      operator: "IN",
      value: [DEPT_CSE, DEPT_IT],
      metadata: {
        departmentNames: {
          [DEPT_CSE]: "Computer Engineering",
          [DEPT_IT]: "Information Technology",
        },
      },
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
        { department: { id: DEPT_CSE, name: "Computer Engineering" } },
      ).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
        { department: { id: DEPT_IT, name: "Information Technology" } },
      ).eligible,
      true,
    );
    const failRes = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [inRule], groups: [] } },
      { department: { id: DEPT_ECE, name: "Electronics" } },
    );
    assert.equal(failRes.eligible, false);
    assert.match(failRes.failedRules[0].reason, /Department is not eligible/);
    assert.match(failRes.failedRules[0].reason, /Computer Engineering, Information Technology/);
    assert.match(failRes.failedRules[0].reason, /Electronics/);
  });

  it("rejects empty selection, duplicate department IDs, and invalid operators", () => {
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "d1", conditionType: "DEPARTMENT", operator: "IN", value: [] }),
    );
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "d2", conditionType: "DEPARTMENT", operator: "EQ", value: "" }),
    );
    assert.throws(() =>
      validateEligibilityRule({
        rule_id: "d3",
        conditionType: "DEPARTMENT",
        operator: "IN",
        value: [DEPT_CSE, DEPT_CSE],
      }),
    );
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "d4", conditionType: "DEPARTMENT", operator: "GTE", value: DEPT_CSE }),
    );
  });

  it("remains stable across department renames and reflects student department changes", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "dept", conditionType: "DEPARTMENT", operator: "IN", value: [DEPT_CSE] }],
    });

    // Department renamed from "Computer Engineering" -> "Computer Engineering & Technology"
    const renamedCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_1",
        branch_id: { _id: DEPT_CSE, branch_name: "Computer Engineering & Technology" },
      },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, renamedCtx).eligible, true);

    // Student department change: Mechanical -> CSE
    const mechCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_2",
        branch_id: { _id: DEPT_MECH, branch_name: "Mechanical Engineering" },
      },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, mechCtx).eligible, false);

    const updatedCseCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_2",
        branch_id: { _id: DEPT_CSE, branch_name: "Computer Engineering" },
      },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, updatedCseCtx).eligible, true);
  });

  it("handles missing student department (null, undefined, missing profile) safely as INCOMPLETE_PROFILE", () => {
    for (const student of [{ _id: "m1" }, { _id: "m2", branch_id: null }, { _id: "m3", branch_id: undefined }]) {
      const ctx = buildStudentEligibilityContextFromData({ student });
      assert.equal(ctx.department.id, null);

      const res = evaluateEligibilityRuleSet(
        {
          active: true,
          rootGroup: {
            group_id: "root",
            logic: "AND",
            rules: [{ rule_id: "d", rule_type: "DEPARTMENT", operator: "IN", value: [DEPT_CSE] }],
            groups: [],
          },
        },
        ctx,
      );
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
      assert.match(res.missingDataRules[0].reason, /Student department could not be determined/);
    }
  });

  it("evaluates DEPARTMENT combined with CGPA, PERCENTAGE, ACTIVE_BACKLOGS, and HISTORICAL_BACKLOGS", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "dept", conditionType: "DEPARTMENT", operator: "IN", value: [DEPT_CSE, DEPT_IT] },
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "pct", rule_type: "PERCENTAGE", operator: ">=", value: 60 },
        { rule_id: "act", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 2 },
        { rule_id: "hist", conditionType: "HISTORICAL_BACKLOGS", operator: "<=", value: 3 },
      ],
    });

    assert.equal(
      evaluateEligibilityRuleSet(ruleSet, {
        department: { id: DEPT_CSE, name: "CSE" },
        academic: { cgpa: 7.5, percentage: 65 },
        backlog: { active: 1, historical: 2 },
      }).eligible,
      true,
    );

    const wrongDept = evaluateEligibilityRuleSet(ruleSet, {
      department: { id: DEPT_MECH, name: "MECH" },
      academic: { cgpa: 7.5, percentage: 65 },
      backlog: { active: 1, historical: 2 },
    });
    assert.equal(wrongDept.eligible, false);
    assert.equal(wrongDept.failedRules[0].ruleId, "dept");
  });
});
