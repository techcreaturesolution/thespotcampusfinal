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
  resolveHistoricalBacklogCount,
} from "../src/modules/eligibility/eligibilityContext.service.js";
import { ELIGIBILITY_OVERALL_STATUS } from "../src/modules/eligibility/eligibilityRule.constants.js";

describe("S4-05 — Historical Backlog Conditions Unit Tests", () => {
  const evalSingleHistorical = (operator, value, historicalBacklogs, secondaryValue) => {
    const rule = validateEligibilityRule({
      rule_id: "hist_rule",
      conditionType: "HISTORICAL_BACKLOGS",
      operator,
      value,
      ...(secondaryValue !== undefined ? { secondaryValue } : {}),
    });
    return evaluateEligibilityRuleSet(
      { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [rule], groups: [] } },
      { backlog: { historical: historicalBacklogs } },
    );
  };

  it("supports <=, =, <, >=, >, and BETWEEN (including symbolic aliases and secondaryValue)", () => {
    assert.equal(evalSingleHistorical("<=", 2, 0).eligible, true);
    assert.equal(evalSingleHistorical("<=", 2, 2).eligible, true);
    assert.equal(evalSingleHistorical("<=", 2, 3).eligible, false);

    assert.equal(evalSingleHistorical("=", 0, 0).eligible, true);
    assert.equal(evalSingleHistorical("=", 0, 1).eligible, false);

    assert.equal(evalSingleHistorical(">=", 2, 1).eligible, false);
    assert.equal(evalSingleHistorical(">=", 2, 2).eligible, true);
    assert.equal(evalSingleHistorical(">=", 2, 3).eligible, true);

    assert.equal(evalSingleHistorical(">", 1, 1).eligible, false);
    assert.equal(evalSingleHistorical(">", 1, 2).eligible, true);

    assert.equal(evalSingleHistorical("<", 3, 2).eligible, true);
    assert.equal(evalSingleHistorical("<", 3, 3).eligible, false);

    assert.equal(evalSingleHistorical("BETWEEN", [0, 2], 2).eligible, true);
    assert.equal(evalSingleHistorical("BETWEEN", 0, 3, 2).eligible, false);
  });

  it("returns clear failure reasons for zero and threshold/range historical backlog rules", () => {
    const zeroFail = evalSingleHistorical("=", 0, 1);
    assert.equal(zeroFail.eligible, false);
    assert.match(zeroFail.failedRules[0].reason, /No historical backlogs are allowed/);
    assert.match(zeroFail.failedRules[0].reason, /historical backlogs: 1/);

    const maxFail = evalSingleHistorical("<=", 2, 4);
    assert.equal(maxFail.eligible, false);
    assert.match(maxFail.failedRules[0].reason, /Historical backlog requirement not met/);
    assert.match(maxFail.failedRules[0].reason, /LTE 2/);
    assert.match(maxFail.failedRules[0].reason, /historical backlogs: 4/);
  });

  it("CRITICAL active-vs-historical scenarios: cleared backlogs stay counted historically", () => {
    // Scenario 1 — All cleared: Historical 3, Cleared 3, Active 0 -> HISTORICAL <= 2 fails while ACTIVE <= 2 passes
    const s1Ctx = buildStudentEligibilityContextFromData({
      student: {
        _id: "s1",
        backlog_records: [
          { subject: "Math", status: "CLEARED" },
          { subject: "Physics", status: "CLEARED" },
          { subject: "Chem", status: "CLEARED" },
        ],
      },
    });
    assert.equal(s1Ctx.backlog.historical, 3);
    assert.equal(s1Ctx.backlog.active, 0);

    const histRule2 = validateEligibilityRule({
      rule_id: "hist_max_2",
      conditionType: "HISTORICAL_BACKLOGS",
      operator: "<=",
      value: 2,
    });
    const activeRule2 = validateEligibilityRule({
      rule_id: "act_max_2",
      conditionType: "ACTIVE_BACKLOGS",
      operator: "<=",
      value: 2,
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [histRule2], groups: [] } },
        s1Ctx,
      ).eligible,
      false,
    );
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [activeRule2], groups: [] } },
        s1Ctx,
      ).eligible,
      true,
    );

    // Scenario 2 — One active, multiple cleared: Historical 4, Cleared 3, Active 1 -> HISTORICAL <= 3 fails
    const s2Ctx = buildStudentEligibilityContextFromData({
      student: {
        _id: "s2",
        backlog_records: [
          { subject: "S1", status: "CLEARED" },
          { subject: "S2", status: "CLEARED" },
          { subject: "S3", status: "CLEARED" },
          { subject: "S4", status: "ACTIVE" },
        ],
      },
    });
    assert.equal(s2Ctx.backlog.historical, 4);
    assert.equal(s2Ctx.backlog.active, 1);
    const histRule3 = validateEligibilityRule({
      rule_id: "hist_max_3",
      conditionType: "HISTORICAL_BACKLOGS",
      operator: "<=",
      value: 3,
    });
    assert.equal(
      evaluateEligibilityRuleSet(
        { active: true, rootGroup: { group_id: "root", logic: "AND", rules: [histRule3], groups: [] } },
        s2Ctx,
      ).eligible,
      false,
    );

    // Scenario 3 — Historical passes, active fails: Historical 2, Active 2 -> Historical <= 2 && Active <= 1 => Overall Not eligible
    const s3Ctx = buildStudentEligibilityContextFromData({
      student: {
        _id: "s3",
        backlog_records: [
          { subject: "S1", status: "ACTIVE" },
          { subject: "S2", status: "ACTIVE" },
        ],
      },
    });
    const bothRuleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "h", conditionType: "HISTORICAL_BACKLOGS", operator: "<=", value: 2 },
        { rule_id: "a", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 1 },
      ],
    });
    const bothRes = evaluateEligibilityRuleSet(bothRuleSet, s3Ctx);
    assert.equal(bothRes.eligible, false);
    assert.equal(bothRes.failedRules.length, 1);
    assert.equal(bothRes.failedRules[0].ruleId, "a");
  });

  it("cleared backlog lifecycle transition: active decreases to 0 while historical stays 1", () => {
    const before = { backlog_records: [{ subject_code: "CS101", status: "ACTIVE" }] };
    assert.equal(resolveHistoricalBacklogCount(before), 1);
    assert.equal(resolveActiveBacklogCount(before), 1);

    const after = { backlog_records: [{ subject_code: "CS101", status: "CLEARED" }] };
    assert.equal(resolveHistoricalBacklogCount(after), 1);
    assert.equal(resolveActiveBacklogCount(after), 0);
  });

  it("deduplicates reattempts for the same subject and ignores normal passed subjects", () => {
    const student = {
      backlog_records: [
        { subject_code: "CS101", status: "FAILED" },
        { subject_code: "CS101", status: "CLEARED" }, // reattempt cleared same subject
        { subject_code: "CS102", status: "PASSED", had_backlog: false }, // never had backlog
        { subject_code: "CS103", status: "NO_BACKLOG" },
      ],
    };
    assert.equal(resolveHistoricalBacklogCount(student), 1);
    assert.equal(resolveActiveBacklogCount(student), 0);
  });

  it("handles missing/incomplete historical backlog data as INCOMPLETE_PROFILE and never reuses active_backlogs", () => {
    const missingCases = [
      { _id: "m1" },
      { _id: "m2", historical_backlogs: null },
      { _id: "m3", active_backlogs: 0 }, // must NOT fall back to active_backlogs
      { _id: "m4", backlog_records: [{ subject: "Math" }] }, // missing status
      { _id: "m5", student_total_backlog: "abc" },
      { _id: "m6", student_total_backlog: -1 },
    ];

    for (const student of missingCases) {
      const ctx = buildStudentEligibilityContextFromData({ student });
      assert.equal(ctx.backlog.historical, null);
      const res = evaluateEligibilityRuleSet(
        {
          active: true,
          rootGroup: {
            group_id: "root",
            logic: "AND",
            rules: [{ rule_id: "r1", rule_type: "HISTORICAL_BACKLOGS", operator: "LTE", value: 2 }],
            groups: [],
          },
        },
        ctx,
      );
      assert.equal(res.eligible, false);
      assert.equal(res.status, ELIGIBILITY_OVERALL_STATUS.INCOMPLETE_PROFILE);
    }
  });

  it("rejects negative, decimal, non-numeric, NaN, out-of-range, and bad range historical backlog rules", () => {
    const invalidPayloads = [
      { rule_id: "r1", conditionType: "HISTORICAL_BACKLOGS", operator: "LTE", value: -1 },
      { rule_id: "r2", conditionType: "HISTORICAL_BACKLOGS", operator: "LTE", value: 1.5 },
      { rule_id: "r3", conditionType: "HISTORICAL_BACKLOGS", operator: "LTE", value: "abc" },
      { rule_id: "r4", conditionType: "HISTORICAL_BACKLOGS", operator: "LTE", value: NaN },
      { rule_id: "r5", conditionType: "HISTORICAL_BACKLOGS", operator: "LTE", value: 51 },
      { rule_id: "r6", conditionType: "HISTORICAL_BACKLOGS", operator: "BETWEEN", value: [3, 1] },
      { rule_id: "r7", conditionType: "HISTORICAL_BACKLOGS", operator: "CONTAINS", value: 1 },
    ];
    for (const payload of invalidPayloads) {
      assert.throws(() => validateEligibilityRule(payload));
    }
  });

  it("evaluates HISTORICAL_BACKLOGS combined with CGPA, PERCENTAGE, ACTIVE_BACKLOGS, and BRANCH", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "pct", rule_type: "PERCENTAGE", operator: ">=", value: 60 },
        { rule_id: "act", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 1 },
        { rule_id: "hist", conditionType: "HISTORICAL_BACKLOGS", operator: "<=", value: 3 },
        { rule_id: "br", rule_type: "BRANCH", operator: "EQ", value: "CSE" },
      ],
    });

    assert.equal(
      evaluateEligibilityRuleSet(ruleSet, {
        academic: { cgpa: 7.5, percentage: 70 },
        backlog: { active: 1, historical: 3 },
        branch: { name: "CSE" },
      }).eligible,
      true,
    );

    const failRes = evaluateEligibilityRuleSet(ruleSet, {
      academic: { cgpa: 7.5, percentage: 70 },
      backlog: { active: 1, historical: 4 },
      branch: { name: "CSE" },
    });
    assert.equal(failRes.eligible, false);
    assert.equal(failRes.failedRules[0].ruleId, "hist");
  });
});
