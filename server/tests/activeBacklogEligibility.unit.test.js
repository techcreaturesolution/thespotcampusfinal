import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import {
  validateEligibilityRule,
  validateEligibilityRuleSetPayload,
} from "../src/modules/eligibility/eligibilityRule.validation.js";
import {
  buildStudentEligibilityContextFromData,
  resolveActiveBacklogCount,
} from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-04 — Active Backlog Conditions Unit Tests", () => {
  const evalSingleBacklog = (operator, value, activeBacklogs, secondaryValue, ruleType = "ACTIVE_BACKLOGS") => {
    const rule = validateEligibilityRule({
      rule_id: "backlog_rule",
      conditionType: ruleType,
      operator,
      value,
      ...(secondaryValue !== undefined ? { secondaryValue } : {}),
    });
    return evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [rule], groups: [] } },
      { backlog: { active: activeBacklogs } },
    );
  };

  it("supports <=, =, <, >=, >, and BETWEEN (including symbolic aliases and secondaryValue)", () => {
    assert.equal(evalSingleBacklog("<=", 2, 0).eligible, true);
    assert.equal(evalSingleBacklog("<=", 2, 2).eligible, true);
    assert.equal(evalSingleBacklog("<=", 2, 3).eligible, false);

    assert.equal(evalSingleBacklog("=", 0, 0).eligible, true);
    assert.equal(evalSingleBacklog("=", 0, 1).eligible, false);

    assert.equal(evalSingleBacklog("<", 3, 2).eligible, true);
    assert.equal(evalSingleBacklog("<", 3, 3).eligible, false);

    assert.equal(evalSingleBacklog(">", 2, 2).eligible, false);
    assert.equal(evalSingleBacklog(">", 2, 3).eligible, true);

    assert.equal(evalSingleBacklog(">=", 1, 1).eligible, true);
    assert.equal(evalSingleBacklog(">=", 1, 0).eligible, false);

    assert.equal(evalSingleBacklog("BETWEEN", [0, 2], 0).eligible, true);
    assert.equal(evalSingleBacklog("BETWEEN", 0, 2, 2).eligible, true);
    assert.equal(evalSingleBacklog("BETWEEN", 0, 3, 2).eligible, false);
  });

  it("returns clear failure reasons for zero-backlog and threshold/range requirements", () => {
    const zeroFail = evalSingleBacklog("=", 0, 1);
    assert.equal(zeroFail.eligible, false);
    assert.match(zeroFail.failedRules[0].reason, /No active backlogs are allowed/);
    assert.match(zeroFail.failedRules[0].reason, /1/);

    const maxFail = evalSingleBacklog("<=", 2, 3);
    assert.equal(maxFail.eligible, false);
    assert.match(maxFail.failedRules[0].reason, /Active backlog requirement not met/);
    assert.match(maxFail.failedRules[0].reason, /LTE 2/);
    assert.match(maxFail.failedRules[0].reason, /3/);
  });

  it("CRITICAL active-vs-cleared scenarios: excludes cleared/passed/resolved backlogs and updates on clearance", () => {
    // Scenario 1: Historical 3, Cleared 3, Active 0 -> ACTIVE_BACKLOGS = 0 => Eligible
    const s1Ctx = buildStudentEligibilityContextFromData({
      student: {
        _id: "s1",
        backlog_records: [
          { subject: "Math", status: "CLEARED" },
          { subject: "Physics", status: "PASSED" },
          { subject: "Chem", cleared: true },
        ],
      },
    });
    assert.equal(s1Ctx.backlog.active, 0);
    const ruleZero = validateEligibilityRule({
      rule_id: "zero_bk",
      conditionType: "ACTIVE_BACKLOGS",
      operator: "=",
      value: 0,
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [ruleZero], groups: [] } },
        s1Ctx,
      ).eligible,
      true,
    );

    // Scenario 2: Historical 3, Cleared 2, Active 1 -> ACTIVE_BACKLOGS <= 1 => Eligible
    const s2Ctx = buildStudentEligibilityContextFromData({
      student: {
        _id: "s2",
        backlog_records: [
          { subject: "Math", status: "CLEARED" },
          { subject: "Physics", status: "ACTIVE" },
          { subject: "Chem", status: "CLEARED" },
        ],
      },
    });
    assert.equal(s2Ctx.backlog.active, 1);
    const ruleMax1 = validateEligibilityRule({
      rule_id: "max1_bk",
      conditionType: "ACTIVE_BACKLOGS",
      operator: "<=",
      value: 1,
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [ruleMax1], groups: [] } },
        s2Ctx,
      ).eligible,
      true,
    );

    // Scenario 3: Historical 5, Cleared 2, Active 3 -> ACTIVE_BACKLOGS <= 2 => Not eligible
    const s3Ctx = buildStudentEligibilityContextFromData({
      student: {
        _id: "s3",
        backlog_records: [
          { subject: "S1", status: "CLEARED" },
          { subject: "S2", status: "CLEARED" },
          { subject: "S3", status: "ACTIVE" },
          { subject: "S4", status: "ACTIVE" },
          { subject: "S5", cleared: false },
        ],
      },
    });
    assert.equal(s3Ctx.backlog.active, 3);
    const ruleMax2 = validateEligibilityRule({
      rule_id: "max2_bk",
      conditionType: "ACTIVE_BACKLOGS",
      operator: "<=",
      value: 2,
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [ruleMax2], groups: [] } },
        s3Ctx,
      ).eligible,
      false,
    );

    // Scenario 4: Previously active backlog is marked cleared -> count decreases and student becomes eligible
    const recordsBefore = [
      { subject: "S1", status: "ACTIVE" },
      { subject: "S2", status: "ACTIVE" },
      { subject: "S3", status: "ACTIVE" },
    ];
    assert.equal(resolveActiveBacklogCount({ backlog_records: recordsBefore }), 3);
    const recordsAfter = [
      { subject: "S1", status: "CLEARED" },
      { subject: "S2", status: "ACTIVE" },
      { subject: "S3", status: "ACTIVE" },
    ];
    const s4AfterCtx = buildStudentEligibilityContextFromData({
      student: { _id: "s4", backlog_records: recordsAfter },
    });
    assert.equal(s4AfterCtx.backlog.active, 2);
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [ruleMax2], groups: [] } },
        s4AfterCtx,
      ).eligible,
      true,
    );
  });

  it("handles missing or incomplete backlog data as INCOMPLETE_PROFILE and never converts to false 0", () => {
    const missingStudents = [
      { _id: "m1" },
      { _id: "m2", student_total_backlog: null },
      { _id: "m3", student_total_backlog: undefined },
      { _id: "m4", student_total_backlog: "" },
      { _id: "m5", student_total_backlog: "abc" },
      { _id: "m6", student_total_backlog: -1 },
      { _id: "m7", backlog_records: [{ subject: "Math" }] }, // missing status
    ];

    for (const student of missingStudents) {
      const ctx = buildStudentEligibilityContextFromData({ student });
      assert.equal(ctx.backlog.active, null);
      const res = evaluateEligibilityRuleSet(
        {
          active: true,
          rootGroup: {
            group_id: "root",
            logic: "AND",
            rules: [{ rule_id: "r1", rule_type: "ACTIVE_BACKLOGS", operator: "LTE", value: 2 }],
            groups: [],
          },
        },
        ctx,
      );
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
    }
  });

  it("rejects negative, decimal, non-numeric, NaN, out-of-range, and bad range backlog rule payloads", () => {
    const invalidPayloads = [
      { rule_id: "r1", conditionType: "ACTIVE_BACKLOGS", operator: "LTE", value: -1 },
      { rule_id: "r2", conditionType: "ACTIVE_BACKLOGS", operator: "LTE", value: 2.5 },
      { rule_id: "r3", conditionType: "ACTIVE_BACKLOGS", operator: "LTE", value: "abc" },
      { rule_id: "r4", conditionType: "ACTIVE_BACKLOGS", operator: "LTE", value: NaN },
      { rule_id: "r5", conditionType: "ACTIVE_BACKLOGS", operator: "LTE", value: null },
      { rule_id: "r6", conditionType: "ACTIVE_BACKLOGS", operator: "LTE", value: 51 },
      { rule_id: "r7", conditionType: "ACTIVE_BACKLOGS", operator: "BETWEEN", value: [0] },
      { rule_id: "r8", conditionType: "ACTIVE_BACKLOGS", operator: "BETWEEN", value: [3, 1] },
      { rule_id: "r9", conditionType: "ACTIVE_BACKLOGS", operator: "CONTAINS", value: 1 },
    ];
    for (const payload of invalidPayloads) {
      assert.throws(() => validateEligibilityRule(payload));
    }
  });

  it("evaluates ACTIVE_BACKLOGS combined with CGPA, PERCENTAGE, and BRANCH", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "pct", rule_type: "PERCENTAGE", operator: ">=", value: 60 },
        { rule_id: "bk", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 2 },
        { rule_id: "br", rule_type: "BRANCH", operator: "EQ", value: "CSE" },
      ],
    });

    assert.equal(
      evaluateEligibilityRuleSet(ruleSet, {
        academic: { cgpa: 7.5, percentage: 70 },
        backlog: { active: 2 },
        branch: { name: "CSE" },
      }).eligible,
      true,
    );

    const failRes = evaluateEligibilityRuleSet(ruleSet, {
      academic: { cgpa: 7.5, percentage: 70 },
      backlog: { active: 3 },
      branch: { name: "CSE" },
    });
    assert.equal(failRes.eligible, false);
    assert.equal(failRes.failedRules[0].ruleId, "bk");
  });
});
