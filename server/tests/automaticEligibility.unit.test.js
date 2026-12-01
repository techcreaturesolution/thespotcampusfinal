import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import { validateEligibilityRuleSetPayload } from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-12 — Automatic Eligibility Calculation Unit Tests", () => {
  const DEPT_CSE = "65f600000000000000000001";
  const DEPT_MECH = "65f600000000000000000002";
  const COURSE_BTECH = "65f600000000000000000011";
  const COURSE_MBA = "65f600000000000000000012";
  const SKILL_REACT = "65f600000000000000000021";
  const SKILL_ANGULAR = "65f600000000000000000022";
  const SKILL_NODE = "65f600000000000000000023";
  const NOW = new Date("2026-06-01T00:00:00.000Z");

  it("evaluates PASS and FAIL for every supported S4 condition type", () => {
    const cases = [
      {
        rule: { rule_id: "r_cgpa", rule_type: "CGPA", operator: "GTE", value: 7.0 },
        passCtx: { academic: { cgpa: 8.1 } },
        failCtx: { academic: { cgpa: 6.5 } },
      },
      {
        rule: { rule_id: "r_pct", rule_type: "PERCENTAGE", operator: "GTE", value: 60 },
        passCtx: { academic: { percentage: 72 } },
        failCtx: { academic: { percentage: 57 } },
      },
      {
        rule: { rule_id: "r_act", rule_type: "ACTIVE_BACKLOGS", operator: "LTE", value: 0 },
        passCtx: { backlog: { active: 0 } },
        failCtx: { backlog: { active: 1 } },
      },
      {
        rule: { rule_id: "r_hist", rule_type: "HISTORICAL_BACKLOGS", operator: "LTE", value: 2 },
        passCtx: { backlog: { historical: 1 } },
        failCtx: { backlog: { historical: 3 } },
      },
      {
        rule: { rule_id: "r_dept", rule_type: "DEPARTMENT", operator: "IN", value: [DEPT_CSE] },
        passCtx: { department: { id: DEPT_CSE, name: "CSE" } },
        failCtx: { department: { id: DEPT_MECH, name: "MECH" } },
      },
      {
        rule: { rule_id: "r_course", rule_type: "COURSE", operator: "IN", value: [COURSE_BTECH] },
        passCtx: { course: { id: COURSE_BTECH, name: "B.Tech" } },
        failCtx: { course: { id: COURSE_MBA, name: "MBA" } },
      },
      {
        rule: { rule_id: "r_batch", rule_type: "BATCH", operator: "IN", value: ["2026"] },
        passCtx: { batch: { value: "2026" } },
        failCtx: { batch: { value: "2025" } },
      },
      {
        rule: { rule_id: "r_sk", rule_type: "SKILLS", operator: "CONTAINS", value: [SKILL_REACT, SKILL_NODE] },
        passCtx: { skillIds: [SKILL_REACT, SKILL_NODE] },
        failCtx: { skillIds: [SKILL_REACT] },
      },
      {
        rule: { rule_id: "r_cert", rule_type: "CERTIFICATION", operator: "IN", value: ["AWS"] },
        passCtx: { certifications: [{ title: "AWS", status: "Active", doesNotExpire: true }] },
        failCtx: { certifications: [{ title: "GCP", status: "Active", doesNotExpire: true }] },
      },
    ];

    for (const c of cases) {
      const rs = validateEligibilityRuleSetPayload({ rules: [c.rule] });
      assert.equal(evaluateEligibilityRuleSet(rs, c.passCtx, { now: NOW }).eligible, true, `${c.rule.rule_type} PASS`);
      assert.equal(evaluateEligibilityRuleSet(rs, c.failCtx, { now: NOW }).eligible, false, `${c.rule.rule_type} FAIL`);
    }
  });

  it("evaluates nested AND/OR rules (CGPA >= 7 AND Dept = CSE AND (Skill = React OR Skill = Angular))", () => {
    const rs = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [
          { rule_id: "cgpa", rule_type: "CGPA", operator: "GTE", value: 7.0 },
          { rule_id: "dept", rule_type: "DEPARTMENT", operator: "EQ", value: DEPT_CSE },
        ],
        groups: [
          {
            group_id: "skill_or",
            logic: "OR",
            rules: [
              { rule_id: "sk_react", rule_type: "SKILLS", operator: "IN", value: [SKILL_REACT] },
              { rule_id: "sk_ng", rule_type: "SKILLS", operator: "IN", value: [SKILL_ANGULAR] },
            ],
            groups: [],
          },
        ],
      },
    });

    const passRes = evaluateEligibilityRuleSet(rs, {
      academic: { cgpa: 7.5 },
      department: { id: DEPT_CSE, name: "CSE" },
      skillIds: [SKILL_ANGULAR],
    });
    assert.equal(passRes.eligible, true);
    assert.equal(passRes.groupTree.groups[0].passed, true);

    const failRes = evaluateEligibilityRuleSet(rs, {
      academic: { cgpa: 7.5 },
      department: { id: DEPT_CSE, name: "CSE" },
      skillIds: [SKILL_NODE],
    });
    assert.equal(failRes.eligible, false);
  });

  it("handles missing data across all condition types safely as INCOMPLETE_PROFILE", () => {
    const emptyCtx = buildStudentEligibilityContextFromData({ student: { _id: "stu_empty" } });
    const ruleConfigs = [
      { rule_id: "m1", rule_type: "CGPA", operator: "GTE", value: 7 },
      { rule_id: "m2", rule_type: "PERCENTAGE", operator: "GTE", value: 60 },
      { rule_id: "m3", rule_type: "DEPARTMENT", operator: "IN", value: [DEPT_CSE] },
      { rule_id: "m4", rule_type: "COURSE", operator: "IN", value: [COURSE_BTECH] },
      { rule_id: "m5", rule_type: "BATCH", operator: "IN", value: ["2026"] },
      { rule_id: "m6", rule_type: "SKILLS", operator: "IN", value: [SKILL_REACT] },
      { rule_id: "m7", rule_type: "CERTIFICATION", operator: "IN", value: ["AWS"] },
      { rule_id: "m8", rule_type: "ACTIVE_BACKLOGS", operator: "LTE", value: 0 },
    ];

    for (const rule of ruleConfigs) {
      const rs = validateEligibilityRuleSetPayload({ rules: [rule] });
      const res = evaluateEligibilityRuleSet(rs, emptyCtx, { now: NOW });
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
    }
  });
});
