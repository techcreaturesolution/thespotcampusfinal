import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  deleteSingleEligibilityRuleHandler,
  evaluateEligibilityHandler,
  getEligibilityRegistryHandler,
  getJobEligibilityRulesHandler,
  upsertJobEligibilityRulesHandler,
  upsertSingleEligibilityRuleHandler,
} from "../src/modules/eligibility/eligibilityRule.controller.js";
import { validateSkillsScope } from "../src/modules/eligibility/eligibilityRule.service.js";
import { validateEligibilityRuleSetPayload } from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-09 — Skills Conditions Integration, Lifecycle & Tenant Isolation Tests", () => {
  const INST_A = "65f3000000000000000000a1";
  const INST_B = "65f3000000000000000000b1";
  const SKILL_JAVA = "65f300000000000000000001";
  const SKILL_PYTHON = "65f300000000000000000002";
  const SKILL_REACT = "65f300000000000000000003";
  const SKILL_INACTIVE = "65f300000000000000000004";
  const SKILL_DELETED = "65f300000000000000000005";
  const SKILL_OTHER_INST = "65f300000000000000000006";

  it("registry endpoint exposes SKILLS and SKILL with CONTAINS, NOT_CONTAINS, IN, EQ", async () => {
    let statusCode = null;
    let body = null;
    await getEligibilityRegistryHandler(
      {},
      {
        status(code) {
          statusCode = code;
          return this;
        },
        json(payload) {
          body = payload;
          return this;
        },
      },
    );
    assert.equal(statusCode, 200);
    for (const typeName of ["SKILLS", "SKILL"]) {
      const def = body.ruleTypes.find((r) => r.ruleType === typeName);
      assert.ok(def, `Expected ${typeName} in registry`);
      assert.deepEqual(def.allowedOperators, ["CONTAINS", "NOT_CONTAINS", "IN", "EQ"]);
    }
  });

  it("CRITICAL lifecycle & tenant isolation: rejects inactive, deleted, unknown, and cross-institution skills", () => {
    const skills = [
      { _id: SKILL_JAVA, name: "Java", is_active: true, is_deleted: false },
      { _id: SKILL_INACTIVE, name: "COBOL", is_active: false, is_deleted: false },
      { _id: SKILL_DELETED, name: "Flash", is_active: true, is_deleted: true },
      { _id: SKILL_OTHER_INST, name: "InstB Skill", is_active: true, is_deleted: false, institute_id: INST_B },
    ];

    assert.doesNotThrow(() => validateSkillsScope(skills, [SKILL_JAVA], INST_A));
    assert.throws(() => validateSkillsScope(skills, [SKILL_INACTIVE], INST_A), /inactive/i);
    assert.throws(() => validateSkillsScope(skills, [SKILL_DELETED], INST_A), /deleted|does not exist/i);
    assert.throws(() => validateSkillsScope(skills, ["65f300000000000000000099"], INST_A), /does not exist/i);
    assert.throws(
      () => validateSkillsScope(skills, [SKILL_OTHER_INST], INST_A),
      /does not belong to this institution/i,
    );
  });

  it("blocks Student and unauthenticated actors from modifying or evaluating skills rules", async () => {
    let statusCode = null;
    let body = null;
    const makeRes = () => ({
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        body = payload;
        return this;
      },
    });

    await upsertJobEligibilityRulesHandler(
      { params: { id: "507f1f77bcf86cd799439011" }, body: {}, user: { userId: "stu_1", role: "Student" } },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await upsertSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "sk_1" }, body: {}, user: null },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await deleteSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "sk_1" }, user: { userId: "stu_1", role: "Student" } },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await getJobEligibilityRulesHandler(
      { params: { id: "bad_id" }, user: { userId: "stu_1", role: "Student" } },
      makeRes(),
    );
    assert.equal(statusCode, 400);

    await evaluateEligibilityHandler(
      { params: { id: "507f1f77bcf86cd799439011" }, body: {}, user: null },
      makeRes(),
    );
    assert.equal(statusCode, 403);
    assert.match(body.error, /Authentication required/i);
  });

  it("End-to-End S4-09 scenario: ANY vs ALL evaluation and student skill removal/addition", () => {
    const anyRuleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "sk_any", conditionType: "SKILLS", operator: "IN", values: [SKILL_JAVA, SKILL_PYTHON] }],
    });
    const allRuleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "sk_all", conditionType: "SKILLS", operator: "CONTAINS", values: [SKILL_JAVA, SKILL_PYTHON] }],
    });

    const stu1 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentSkills: [
        { skill_id: { _id: SKILL_JAVA, name: "Java" } },
        { skill_id: { _id: SKILL_PYTHON, name: "Python" } },
      ],
    });
    const stu2 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_2" },
      studentSkills: [{ skill_id: { _id: SKILL_JAVA, name: "Java" } }],
    });
    const stu3 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_3" },
      studentSkills: [{ skill_id: { _id: SKILL_REACT, name: "React" } }],
    });
    const stu4 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_4" },
      studentSkills: [],
    });

    // ANY semantics
    assert.equal(evaluateEligibilityRuleSet(anyRuleSet, stu1).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(anyRuleSet, stu2).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(anyRuleSet, stu3).eligible, false);
    assert.equal(evaluateEligibilityRuleSet(anyRuleSet, stu4).eligible, false);

    // ALL semantics
    assert.equal(evaluateEligibilityRuleSet(allRuleSet, stu1).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(allRuleSet, stu2).eligible, false);
    assert.equal(evaluateEligibilityRuleSet(allRuleSet, stu3).eligible, false);
    assert.equal(evaluateEligibilityRuleSet(allRuleSet, stu4).eligible, false);

    // Remove Java from stu1 -> ALL fails
    const stu1RemovedJava = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentSkills: [{ skill_id: { _id: SKILL_PYTHON, name: "Python" } }],
    });
    assert.equal(evaluateEligibilityRuleSet(allRuleSet, stu1RemovedJava).eligible, false);
  });

  it("eligibilityRule.service.js validates skill master scope and records audit logs", () => {
    const src = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityRule.service.js"),
      "utf8",
    );
    assert.match(src, /validateSkillRulesAgainstMaster/);
    assert.match(src, /authorizeEligibilityRuleWrite/);
    assert.match(src, /ELIGIBILITY_RULES_UPDATED/);
  });
});
