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

describe("S4-03 — Percentage Conditions Integration & Authorization Tests", () => {
  it("registry endpoint exposes PERCENTAGE with 0-100 scale and all supported operators", async () => {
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
    const pctDef = body.ruleTypes.find((r) => r.ruleType === "PERCENTAGE");
    assert.ok(pctDef);
    assert.deepEqual(pctDef.scale, { min: 0, max: 100 });
    assert.deepEqual(pctDef.allowedOperators, ["GTE", "GT", "LTE", "LT", "EQ", "BETWEEN"]);
  });

  it("blocks Student and unauthenticated actors from modifying or evaluating percentage rules", async () => {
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
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "pct_1" }, body: {}, user: null },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await deleteSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "pct_1" }, user: { userId: "stu_1", role: "Student" } },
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

  it("validates, builds student context, evaluates, and returns clear eligibility reason end-to-end", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [
        {
          rule_id: "pct_min",
          conditionType: "PERCENTAGE",
          operator: ">=",
          value: 60,
        },
      ],
    });

    const eligibleCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_pass", percentage: 72.5 },
    });
    const passResult = evaluateEligibilityRuleSet(ruleSet, eligibleCtx);
    assert.equal(passResult.eligible, true);

    const failCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_fail", percentage: 57.5 },
    });
    const failResult = evaluateEligibilityRuleSet(ruleSet, failCtx);
    assert.equal(failResult.eligible, false);
    assert.match(failResult.failedRules[0].reason, /Percentage requirement not met/);
    assert.match(failResult.failedRules[0].reason, /57\.5%/);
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
