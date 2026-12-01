import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  validateEligibilityRule,
  validateEligibilityRuleSetPayload,
} from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-09 — Skills Conditions Unit Tests", () => {
  const SKILL_JAVA = "65f300000000000000000001";
  const SKILL_PYTHON = "65f300000000000000000002";
  const SKILL_REACT = "65f300000000000000000003";

  it("supports ANY (IN) and ALL (CONTAINS) and NOT_CONTAINS semantics with clear explanations", () => {
    const anyRule = validateEligibilityRule({
      rule_id: "skills_any",
      conditionType: "SKILLS",
      operator: "IN",
      values: [SKILL_JAVA, SKILL_PYTHON],
      metadata: { skillNames: { [SKILL_JAVA]: "Java", [SKILL_PYTHON]: "Python" } },
    });

    const anyPass = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [anyRule], groups: [] } },
      { skillIds: [SKILL_JAVA], skills: ["Java"] },
    );
    assert.equal(anyPass.eligible, true);
    assert.match(anyPass.passedRules[0].reason, /Student has Java/);

    const anyFail = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [anyRule], groups: [] } },
      { skillIds: [SKILL_REACT], skills: ["React"] },
    );
    assert.equal(anyFail.eligible, false);
    assert.match(anyFail.failedRules[0].reason, /does not have any of the required skills/);

    const allRule = validateEligibilityRule({
      rule_id: "skills_all",
      conditionType: "SKILLS",
      operator: "CONTAINS",
      values: [SKILL_JAVA, SKILL_PYTHON],
      metadata: { skillNames: { [SKILL_JAVA]: "Java", [SKILL_PYTHON]: "Python" } },
    });

    const allFail = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [allRule], groups: [] } },
      { skillIds: [SKILL_JAVA], skills: ["Java"] },
    );
    assert.equal(allFail.eligible, false);
    assert.match(allFail.failedRules[0].reason, /missing required skill\(s\): Python/);

    const allPass = evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [allRule], groups: [] } },
      { skillIds: [SKILL_JAVA, SKILL_PYTHON], skills: ["Java", "Python"] },
    );
    assert.equal(allPass.eligible, true);
  });

  it("rejects empty selection, duplicate skill IDs, and unsupported operators", () => {
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "s1", conditionType: "SKILLS", operator: "IN", values: [] }),
    );
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "s2", conditionType: "SKILLS", operator: "CONTAINS", value: "" }),
    );
    assert.throws(() =>
      validateEligibilityRule({
        rule_id: "s3",
        conditionType: "SKILLS",
        operator: "IN",
        values: [SKILL_JAVA, SKILL_JAVA],
      }),
    );
    assert.throws(() =>
      validateEligibilityRule({ rule_id: "s4", conditionType: "SKILLS", operator: "GTE", value: SKILL_JAVA }),
    );
  });

  it("remains stable across skill renames, deduplicates student skills, and reflects additions/removals", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "sk", conditionType: "SKILLS", operator: "IN", values: [SKILL_JAVA] }],
    });

    // Renamed skill + duplicate entries in studentSkills
    const ctxRenamed = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentSkills: [
        { skill_id: { _id: SKILL_JAVA, name: "Java SE / JDK 21" } },
        { skill_id: { _id: SKILL_JAVA, name: "Java SE / JDK 21" } },
      ],
    });
    assert.equal(ctxRenamed.skillIds.length, 1);
    assert.equal(evaluateEligibilityRuleSet(ruleSet, ctxRenamed).eligible, true);

    // Student removes Java -> Not eligible (INCOMPLETE_PROFILE because skills empty)
    const ctxRemoved = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentSkills: [{ skill_id: { _id: SKILL_REACT, name: "React" } }],
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, ctxRemoved).eligible, false);
  });

  it("handles missing student skills ([], null, undefined) as INCOMPLETE_PROFILE", () => {
    for (const studentSkills of [[], null, undefined]) {
      const ctx = buildStudentEligibilityContextFromData({
        student: { _id: "stu_no_skills" },
        studentSkills,
      });
      assert.deepEqual(ctx.skillIds, []);
      assert.deepEqual(ctx.skills, []);

      const res = evaluateEligibilityRuleSet(
        {
          active: true,
          rootGroup: {
            group_id: "root",
            logic: "AND",
            rules: [{ rule_id: "sk", rule_type: "SKILLS", operator: "IN", value: [SKILL_JAVA] }],
            groups: [],
          },
        },
        ctx,
      );
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
    }
  });

  it("evaluates SKILLS combined with COURSE, CGPA, ACTIVE_BACKLOGS, and OR groups", () => {
    const COURSE_CSE = "65f300000000000000000011";
    const andRuleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "sk", conditionType: "SKILLS", operator: "CONTAINS", values: [SKILL_JAVA, SKILL_PYTHON] },
        { rule_id: "course", conditionType: "COURSE", operator: "IN", value: [COURSE_CSE] },
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "act", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 2 },
      ],
    });

    assert.equal(
      evaluateEligibilityRuleSet(andRuleSet, {
        skillIds: [SKILL_JAVA, SKILL_PYTHON],
        course: { id: COURSE_CSE, name: "CSE" },
        academic: { cgpa: 8.0 },
        backlog: { active: 1 },
      }).eligible,
      true,
    );

    assert.equal(
      evaluateEligibilityRuleSet(andRuleSet, {
        skillIds: [SKILL_JAVA], // missing Python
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
          { rule_id: "sk1", conditionType: "SKILLS", operator: "IN", values: [SKILL_JAVA] },
          { rule_id: "sk2", conditionType: "SKILLS", operator: "IN", values: [SKILL_PYTHON] },
        ],
        groups: [],
      },
    });
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, { skillIds: [SKILL_PYTHON] }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(orRuleSet, { skillIds: [SKILL_REACT] }).eligible,
      false,
    );
  });
});
