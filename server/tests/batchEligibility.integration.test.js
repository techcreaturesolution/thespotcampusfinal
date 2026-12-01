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

describe("S4-08 — Batch Conditions Integration & Authorization Tests", () => {
  it("registry endpoint exposes BATCH with EQ, NEQ, IN, NOT_IN operators", async () => {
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
    const def = body.ruleTypes.find((r) => r.ruleType === "BATCH");
    assert.ok(def);
    assert.deepEqual(def.allowedOperators, ["EQ", "NEQ", "IN", "NOT_IN"]);
  });

  it("blocks Student and unauthenticated actors from modifying or evaluating batch rules", async () => {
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
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "batch_1" }, body: {}, user: null },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await deleteSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "batch_1" }, user: { userId: "stu_1", role: "Student" } },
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

  it("End-to-End S4-08 scenario: single batch, multi-batch, and student batch change", () => {
    const singleBatchRuleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "batch_in", conditionType: "BATCH", operator: "IN", values: ["2026"] }],
    });

    const stu1Ctx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1", academic_batch: "2026" },
    });
    const stu2Ctx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_2", academic_batch: "2025" },
    });
    const stu3Ctx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_3", academic_batch: "2027" },
    });

    assert.equal(evaluateEligibilityRuleSet(singleBatchRuleSet, stu1Ctx).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(singleBatchRuleSet, stu2Ctx).eligible, false);
    assert.equal(evaluateEligibilityRuleSet(singleBatchRuleSet, stu3Ctx).eligible, false);

    // Multi-batch [2025, 2026]
    const multiBatchRuleSet = validateEligibilityRuleSetPayload({
      rules: [{ rule_id: "batch_in", conditionType: "BATCH", operator: "IN", values: ["2025", "2026"] }],
    });
    assert.equal(evaluateEligibilityRuleSet(multiBatchRuleSet, stu1Ctx).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(multiBatchRuleSet, stu2Ctx).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(multiBatchRuleSet, stu3Ctx).eligible, false);

    // Student 1 changes batch 2026 -> 2027 => Not Eligible
    const stu1MovedCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1", academic_batch: "2027" },
    });
    assert.equal(evaluateEligibilityRuleSet(multiBatchRuleSet, stu1MovedCtx).eligible, false);
  });

  it("eligibilityRule.service.js and eligibilityContext.service.js enforce tenant scope, audit logs, and select academic_batch", () => {
    const svcSrc = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityRule.service.js"),
      "utf8",
    );
    assert.match(svcSrc, /authorizeEligibilityRuleWrite/);
    assert.match(svcSrc, /doesJobMatchInstitute/);
    assert.match(svcSrc, /ELIGIBILITY_RULES_UPDATED/);

    const ctxSrc = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityContext.service.js"),
      "utf8",
    );
    assert.match(ctxSrc, /academic_batch/);
  });
});
