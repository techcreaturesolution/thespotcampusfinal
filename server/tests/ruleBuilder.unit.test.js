import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  validateEligibilityRuleSetPayload,
  validateRuleGroup,
} from "../src/modules/eligibility/eligibilityRule.validation.js";

describe("S4-11 — AND/OR Rule Builder Unit Tests", () => {
  const cgpa7 = { rule_id: "cgpa_7", rule_type: "CGPA", operator: "GTE", value: 7.0 };
  const pct75 = { rule_id: "pct_75", rule_type: "PERCENTAGE", operator: "GTE", value: 75 };
  const bk1 = { rule_id: "bk_1", rule_type: "ACTIVE_BACKLOGS", operator: "LTE", value: 1 };
  const batch2025 = { rule_id: "batch_2025", rule_type: "BATCH", operator: "IN", value: ["2025"] };

  it("evaluates basic AND, basic OR, and single-child groups deterministically", () => {
    const andSet = validateEligibilityRuleSetPayload({
      rootGroup: { group_id: "root", logic: "AND", rules: [cgpa7, pct75], groups: [] },
    });
    assert.equal(
      evaluateEligibilityRuleSet(andSet, { academic: { cgpa: 7.5, percentage: 80 } }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(andSet, { academic: { cgpa: 7.5, percentage: 70 } }).eligible,
      false,
    );

    const orSet = validateEligibilityRuleSetPayload({
      rootGroup: { group_id: "root", logic: "OR", rules: [cgpa7, pct75], groups: [] },
    });
    assert.equal(
      evaluateEligibilityRuleSet(orSet, { academic: { cgpa: 7.5, percentage: 60 } }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(orSet, { academic: { cgpa: 6.5, percentage: 75 } }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(orSet, { academic: { cgpa: 6.5, percentage: 70 } }).eligible,
      false,
    );

    // One-child AND / OR
    const oneChildOr = validateEligibilityRuleSetPayload({
      rootGroup: { group_id: "root", logic: "OR", rules: [cgpa7], groups: [] },
    });
    assert.equal(evaluateEligibilityRuleSet(oneChildOr, { academic: { cgpa: 7.0 } }).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(oneChildOr, { academic: { cgpa: 6.9 } }).eligible, false);
  });

  it("evaluates nested (A AND B) OR (C AND D) and (A OR B) AND (C OR D) preserving explicit grouping", () => {
    const orOfAnds = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root_or",
        logic: "OR",
        rules: [],
        groups: [
          { group_id: "g1", logic: "AND", rules: [cgpa7, pct75], groups: [] },
          { group_id: "g2", logic: "AND", rules: [bk1, batch2025], groups: [] },
        ],
      },
    });

    const branch1Pass = evaluateEligibilityRuleSet(orOfAnds, {
      academic: { cgpa: 7.5, percentage: 80 },
      backlog: { active: 3 },
      batch: { value: "2026" },
    });
    assert.equal(branch1Pass.eligible, true);
    assert.equal(branch1Pass.groupTree.logic, "OR");
    assert.equal(branch1Pass.groupTree.groups[0].passed, true);
    assert.equal(branch1Pass.groupTree.groups[1].passed, false);

    const branch2Pass = evaluateEligibilityRuleSet(orOfAnds, {
      academic: { cgpa: 6.0, percentage: 55 },
      backlog: { active: 0 },
      batch: { value: "2025" },
    });
    assert.equal(branch2Pass.eligible, true);
    assert.equal(branch2Pass.groupTree.groups[0].passed, false);
    assert.equal(branch2Pass.groupTree.groups[1].passed, true);

    const bothFail = evaluateEligibilityRuleSet(orOfAnds, {
      academic: { cgpa: 7.5, percentage: 60 },
      backlog: { active: 0 },
      batch: { value: "2026" },
    });
    assert.equal(bothFail.eligible, false);

    const andOfOrs = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root_and",
        logic: "AND",
        rules: [],
        groups: [
          { group_id: "g1", logic: "OR", rules: [cgpa7, pct75], groups: [] },
          { group_id: "g2", logic: "OR", rules: [bk1, batch2025], groups: [] },
        ],
      },
    });
    assert.equal(
      evaluateEligibilityRuleSet(andOfOrs, {
        academic: { cgpa: 7.2, percentage: 55 },
        backlog: { active: 2 },
        batch: { value: "2025" },
      }).eligible,
      true,
    );
    assert.equal(
      evaluateEligibilityRuleSet(andOfOrs, {
        academic: { cgpa: 7.2, percentage: 55 },
        backlog: { active: 2 },
        batch: { value: "2026" },
      }).eligible,
      false,
    );
  });

  it("rejects empty nested groups, missing/invalid logic, duplicate group_ids, cycles, and excessive depth", () => {
    // Empty nested group
    assert.throws(() =>
      validateEligibilityRuleSetPayload({
        rootGroup: {
          group_id: "root",
          logic: "AND",
          rules: [],
          groups: [{ group_id: "empty_child", logic: "OR", rules: [], groups: [] }],
        },
      }),
    );

    // Missing logic on nested group
    assert.throws(() =>
      validateEligibilityRuleSetPayload({
        rootGroup: {
          group_id: "root",
          logic: "AND",
          rules: [],
          groups: [{ group_id: "no_logic", rules: [cgpa7], groups: [] }],
        },
      }),
    );

    // Invalid logic
    assert.throws(() =>
      validateEligibilityRuleSetPayload({
        rootGroup: { group_id: "root", logic: "XOR", rules: [cgpa7], groups: [] },
      }),
    );

    // Duplicate group_id
    assert.throws(() =>
      validateEligibilityRuleSetPayload({
        rootGroup: {
          group_id: "dup_g",
          logic: "AND",
          rules: [],
          groups: [{ group_id: "dup_g", logic: "OR", rules: [cgpa7], groups: [] }],
        },
      }),
    );

    // Circular reference
    const cyclic = { group_id: "cyc", logic: "AND", rules: [], groups: [] };
    cyclic.groups.push(cyclic);
    assert.throws(() => validateRuleGroup(cyclic), /Circular reference/i);

    // Excessive depth (> 4)
    assert.throws(() =>
      validateEligibilityRuleSetPayload({
        rootGroup: {
          group_id: "d1",
          logic: "AND",
          rules: [],
          groups: [
            {
              group_id: "d2",
              logic: "OR",
              rules: [],
              groups: [
                {
                  group_id: "d3",
                  logic: "AND",
                  rules: [],
                  groups: [
                    {
                      group_id: "d4",
                      logic: "OR",
                      rules: [],
                      groups: [{ group_id: "d5", logic: "AND", rules: [cgpa7], groups: [] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      }),
    );
  });

  it("composes all S4-02..S4-10 condition types cleanly in AND/OR groups", () => {
    const DEPT_CSE = "65f500000000000000000001";
    const COURSE_BTECH = "65f500000000000000000002";
    const SKILL_JAVA = "65f500000000000000000003";

    const ruleSet = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [
          { rule_id: "dept", rule_type: "DEPARTMENT", operator: "IN", value: [DEPT_CSE] },
          { rule_id: "course", rule_type: "COURSE", operator: "IN", value: [COURSE_BTECH] },
        ],
        groups: [
          {
            group_id: "score_or",
            logic: "OR",
            rules: [
              { rule_id: "cgpa", rule_type: "CGPA", operator: "GTE", value: 7.5 },
              { rule_id: "pct", rule_type: "PERCENTAGE", operator: "GTE", value: 75 },
            ],
            groups: [],
          },
          {
            group_id: "profile_and",
            logic: "AND",
            rules: [
              { rule_id: "sk", rule_type: "SKILLS", operator: "IN", value: [SKILL_JAVA] },
              { rule_id: "cert", rule_type: "CERTIFICATION", operator: "IN", value: ["AWS"] },
            ],
            groups: [],
          },
        ],
      },
    });

    const eligible = evaluateEligibilityRuleSet(ruleSet, {
      department: { id: DEPT_CSE, name: "CSE" },
      course: { id: COURSE_BTECH, name: "B.Tech" },
      academic: { cgpa: 6.8, percentage: 78 },
      skillIds: [SKILL_JAVA],
      certifications: [{ title: "AWS", status: "Active", doesNotExpire: true }],
    });
    assert.equal(eligible.eligible, true);
  });
});
