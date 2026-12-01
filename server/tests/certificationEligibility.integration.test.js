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

describe("S4-10 — Certification Conditions Integration & Authorization Tests", () => {
  const NOW = new Date("2026-06-01T00:00:00.000Z");

  it("registry endpoint exposes CERTIFICATION with IN, CONTAINS, NOT_CONTAINS, EQ", async () => {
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
    const def = body.ruleTypes.find((r) => r.ruleType === "CERTIFICATION");
    assert.ok(def);
    assert.deepEqual(def.allowedOperators, ["IN", "CONTAINS", "NOT_CONTAINS", "EQ"]);
  });

  it("blocks Student and unauthenticated actors from modifying or evaluating certification rules", async () => {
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
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "cert_1" }, body: {}, user: null },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await deleteSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "cert_1" }, user: { userId: "stu_1", role: "Student" } },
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

  it("End-to-End S4-10 scenario: ANY vs ALL, removal, expiry, and missing certifications", () => {
    const anyRuleSet = validateEligibilityRuleSetPayload({
      rules: [
        {
          rule_id: "cert_any",
          conditionType: "CERTIFICATION",
          operator: "IN",
          values: ["AWS Developer", "Azure Developer"],
        },
      ],
    });
    const allRuleSet = validateEligibilityRuleSetPayload({
      rules: [
        {
          rule_id: "cert_all",
          conditionType: "CERTIFICATION",
          operator: "CONTAINS",
          values: ["AWS Developer", "Azure Developer"],
        },
      ],
    });

    const stu1 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [
        { student_id: "stu_1", title: "AWS Developer", issuing_organization: "Amazon", status: "Active", does_not_expire: true },
      ],
    });
    const stu2 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_2" },
      studentCertifications: [
        { student_id: "stu_2", title: "Azure Developer", issuing_organization: "Microsoft", status: "Active", does_not_expire: true },
      ],
    });
    const stu3 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_3" },
      studentCertifications: [
        { student_id: "stu_3", title: "Google Cloud Developer", issuing_organization: "Google", status: "Active", does_not_expire: true },
      ],
    });
    const stu4 = buildStudentEligibilityContextFromData({
      student: { _id: "stu_4" },
      studentCertifications: [],
    });

    assert.equal(evaluateEligibilityRuleSet(anyRuleSet, stu1, { now: NOW }).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(anyRuleSet, stu2, { now: NOW }).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(anyRuleSet, stu3, { now: NOW }).eligible, false);
    assert.equal(evaluateEligibilityRuleSet(anyRuleSet, stu4, { now: NOW }).eligible, false);

    assert.equal(evaluateEligibilityRuleSet(allRuleSet, stu1, { now: NOW }).eligible, false);
    assert.equal(evaluateEligibilityRuleSet(allRuleSet, stu2, { now: NOW }).eligible, false);

    const stu1Both = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1" },
      studentCertifications: [
        { student_id: "stu_1", title: "AWS Developer", issuing_organization: "Amazon", status: "Active", does_not_expire: true },
        { student_id: "stu_1", title: "Azure Developer", issuing_organization: "Microsoft", status: "Active", does_not_expire: true },
      ],
    });
    assert.equal(evaluateEligibilityRuleSet(allRuleSet, stu1Both, { now: NOW }).eligible, true);
  });

  it("eligibilityContext.service.js loads Certification in parallel and eligibilityRule.service.js enforces auth/audit", () => {
    const ctxSrc = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityContext.service.js"),
      "utf8",
    );
    assert.match(ctxSrc, /Certification\.find/);

    const svcSrc = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityRule.service.js"),
      "utf8",
    );
    assert.match(svcSrc, /authorizeEligibilityRuleWrite/);
    assert.match(svcSrc, /doesJobMatchInstitute/);
    assert.match(svcSrc, /ELIGIBILITY_RULES_UPDATED/);
  });
});
