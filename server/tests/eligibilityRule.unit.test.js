/**
 * S4-01 — Eligibility Rule Architecture
 * Unit tests for Rule Registry, Validation, Operators, Student Context, and Deterministic Engine.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  ELIGIBILITY_GROUP_LOGIC,
  ELIGIBILITY_OPERATORS,
  ELIGIBILITY_OVERALL_STATUS,
  ELIGIBILITY_RULE_OUTCOME,
} from "../src/modules/eligibility/eligibilityRule.constants.js";
import {
  getRuleTypeDefinition,
  isRegisteredRuleType,
  listRegisteredRuleTypes,
  registerEligibilityRuleType,
} from "../src/modules/eligibility/eligibilityRule.registry.js";
import {
  validateEligibilityRule,
  validateEligibilityRuleSetPayload,
} from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";

test("S4-01 registry: resolves built-in rule types, rejects unknown & duplicate registrations", () => {
  assert.equal(isRegisteredRuleType("cgpa"), true);
  assert.equal(isRegisteredRuleType("NON_EXISTENT_RULE"), false);
  assert.equal(getRuleTypeDefinition("UNKNOWN_RULE"), null);

  const types = listRegisteredRuleTypes().map((t) => t.ruleType);
  for (const expected of ["CGPA", "PERCENTAGE", "BRANCH", "PROGRAM", "GRADUATION_YEAR", "BACKLOG", "SKILL", "INSTITUTE"]) {
    assert.ok(types.includes(expected));
  }

  assert.throws(
    () =>
      registerEligibilityRuleType({
        ruleType: "CGPA",
        allowedOperators: [ELIGIBILITY_OPERATORS.GTE],
        validateValue: () => null,
        evaluate: () => ({}),
      }),
    (err) => err.statusCode === 400,
  );
});

test("S4-01 validation & security: rejects incompatible operators, malformed values, duplicates, and code/operator injection", () => {
  // Incompatible operator / value types
  for (const badRule of [
    { rule_id: "r1", rule_type: "CGPA", operator: "GTE", value: "abc" },
    { rule_id: "r2", rule_type: "GRADUATION_YEAR", operator: "BETWEEN", value: [2027] },
    { rule_id: "r3", rule_type: "BRANCH", operator: "GTE", value: "CSE" },
    { rule_id: "r4", rule_type: "UNKNOWN", operator: "EQ", value: 1 },
    { rule_id: "r5", rule_type: "CGPA", operator: "EQ", value: { $gt: 5 } },
    { rule_id: "r6", rule_type: "CGPA", operator: "EQ", value: 7, $where: "1==1" },
    { rule_id: "r7", rule_type: "CGPA", operator: "EQ", value: () => true },
  ]) {
    assert.throws(
      () => validateEligibilityRule(badRule, new Set()),
      (err) => err.statusCode === 400,
    );
  }

  // Duplicate rule_id rejected
  assert.throws(
    () =>
      validateEligibilityRuleSetPayload({
        rules: [
          { rule_id: "dup", rule_type: "CGPA", operator: "GTE", value: 7 },
          { rule_id: "dup", rule_type: "BACKLOG", operator: "LTE", value: 0 },
        ],
      }),
    (err) => err.statusCode === 400,
  );
});

test("S4-01 evaluation: supports operators, AND/OR nested groups, required vs optional, missing data, and determinism", () => {
  const ctx = buildStudentEligibilityContextFromData({
    student: {
      _id: "stu_1",
      institute_id: "inst_1",
      degree_id: { _id: "deg_1", degree_name: "B.Tech" },
      branch_id: { _id: "br_1", branch_name: "CSE" },
      cgpa: 8.1,
      percentage: 81.5,
      expected_graduation_year: 2027,
      student_total_backlog: "0",
      student_skills: "React, Node.js",
    },
    studentSkills: [{ skill_id: { skill_name: "TypeScript" } }],
  });

  const validated = validateEligibilityRuleSetPayload({
    rootGroup: {
      group_id: "root",
      logic: ELIGIBILITY_GROUP_LOGIC.AND,
      rules: [
        { rule_id: "cgpa_min", rule_type: "CGPA", operator: "GTE", value: 7.0, required: true, priority: 1 },
        { rule_id: "pct_between", rule_type: "PERCENTAGE", operator: "BETWEEN", value: [60, 100], required: true },
        { rule_id: "grad_yr", rule_type: "GRADUATION_YEAR", operator: "EQ", value: 2027, required: true },
        { rule_id: "backlog_max", rule_type: "BACKLOG", operator: "LTE", value: 2, required: true },
        { rule_id: "skill_req", rule_type: "SKILL", operator: "CONTAINS", value: ["react", "typescript"], required: true },
        { rule_id: "skill_opt", rule_type: "SKILL", operator: "CONTAINS", value: ["Rust"], required: false },
      ],
      groups: [
        {
          group_id: "branch_or",
          logic: ELIGIBILITY_GROUP_LOGIC.OR,
          rules: [
            { rule_id: "br_cse", rule_type: "BRANCH", operator: "EQ", value: "cse", required: true },
            { rule_id: "br_it", rule_type: "BRANCH", operator: "EQ", value: "IT", required: true },
          ],
        },
      ],
    },
  });

  const fixedNow = new Date("2026-12-01T10:00:00.000Z");
  const r1 = evaluateEligibilityRuleSet({ ...validated, ruleSetVersion: 2 }, ctx, { now: fixedNow });
  const r2 = evaluateEligibilityRuleSet({ ...validated, ruleSetVersion: 2 }, ctx, { now: fixedNow });

  // Deterministic
  assert.deepEqual(r1, r2);
  assert.equal(r1.eligible, true);
  assert.equal(r1.status, ELIGIBILITY_OVERALL_STATUS.ELIGIBLE);
  assert.equal(r1.warnings.length, 1); // Optional Rust skill failed -> warning only, still eligible
  assert.equal(r1.failedRules.length, 0);

  // Missing CGPA -> INCOMPLETE_PROFILE (not silently ELIGIBLE)
  const missingCtx = buildStudentEligibilityContextFromData({
    student: {
      _id: "stu_2",
      institute_id: "inst_1",
      branch_id: { _id: "br_1", branch_name: "CSE" },
      cgpa: null,
      percentage: 80,
      expected_graduation_year: 2027,
      student_total_backlog: "0",
      student_skills: "React, TypeScript",
    },
  });
  const rMissing = evaluateEligibilityRuleSet(validated, missingCtx, { now: fixedNow });
  assert.equal(rMissing.eligible, false);
  assert.equal(rMissing.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
  assert.equal(rMissing.missingDataRules[0].outcome, ELIGIBILITY_RULE_OUTCOME.MISSING_DATA);
});
