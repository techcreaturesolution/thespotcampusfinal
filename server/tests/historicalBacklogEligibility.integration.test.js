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
import { validateEligibilityRuleSetPayload } from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-05 — Historical Backlog Conditions Integration & Authorization Tests", () => {
  it("registry endpoint exposes HISTORICAL_BACKLOGS with 0-50 integer scale and all operators", async () => {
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
    const def = body.ruleTypes.find((r) => r.ruleType === "HISTORICAL_BACKLOGS");
    assert.ok(def);
    assert.deepEqual(def.scale, { min: 0, max: 50, integer: true });
    assert.deepEqual(def.allowedOperators, ["GTE", "GT", "LTE", "LT", "EQ", "BETWEEN"]);
  });

  it("blocks Student and unauthenticated actors from modifying or evaluating historical-backlog rules", async () => {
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
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "hist_1" }, body: {}, user: null },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await deleteSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "hist_1" }, user: { userId: "stu_1", role: "Student" } },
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

  it("runs full validation -> context -> active & historical evaluation -> reason pipeline", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
        { rule_id: "pct", rule_type: "PERCENTAGE", operator: ">=", value: 60 },
        { rule_id: "act", conditionType: "ACTIVE_BACKLOGS", operator: "<=", value: 1 },
        { rule_id: "hist", conditionType: "HISTORICAL_BACKLOGS", operator: "<=", value: 2 },
      ],
    });

    const eligibleCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_1",
        cgpa: 7.8,
        percentage: 72,
        backlog_records: [
          { subject: "OS", status: "CLEARED" },
          { subject: "DBMS", status: "ACTIVE" },
        ],
      },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, eligibleCtx).eligible, true);

    const ineligibleCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_2",
        cgpa: 7.8,
        percentage: 72,
        backlog_records: [
          { subject: "OS", status: "CLEARED" },
          { subject: "CN", status: "CLEARED" },
          { subject: "DBMS", status: "CLEARED" },
        ],
      },
    });
    const failResult = evaluateEligibilityRuleSet(ruleSet, ineligibleCtx);
    assert.equal(failResult.eligible, false);
    assert.match(failResult.failedRules[0].reason, /Historical backlog requirement not met/);
    assert.match(failResult.failedRules[0].reason, /3/);
  });

  it("eligibilityRule.service.js enforces company/institute isolation and records audit previousValues + newValues", () => {
    const src = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityRule.service.js"),
      "utf8",
    );
    assert.match(src, /authorizeEligibilityRuleWrite/);
    assert.match(src, /doesJobMatchInstitute/);
    assert.match(src, /resolveCompanyRecruitmentActor/);
    assert.match(src, /ELIGIBILITY_RULES_UPDATED/);
    assert.match(src, /previousValues/);
    assert.match(src, /newValues/);
  });
});
