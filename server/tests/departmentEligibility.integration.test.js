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
import { validateDepartmentScope } from "../src/modules/eligibility/eligibilityRule.service.js";
import { validateEligibilityRuleSetPayload } from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-06 — Department Conditions Integration, Lifecycle & Tenant Isolation Tests", () => {
  const INST_A = "65f0000000000000000000a1";
  const INST_B = "65f0000000000000000000b1";
  const DEPT_A1 = "65f000000000000000000011";
  const DEPT_B1 = "65f000000000000000000022";
  const DEPT_INACTIVE = "65f000000000000000000033";
  const DEPT_DELETED = "65f000000000000000000044";

  it("registry endpoint exposes DEPARTMENT with EQ, NEQ, IN, NOT_IN operators", async () => {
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
    const def = body.ruleTypes.find((r) => r.ruleType === "DEPARTMENT");
    assert.ok(def);
    assert.deepEqual(def.allowedOperators, ["EQ", "NEQ", "IN", "NOT_IN"]);
  });

  it("CRITICAL tenant isolation & lifecycle: allows own-institution active dept, blocks cross-institution, inactive, deleted, and unknown", () => {
    const branches = [
      { _id: DEPT_A1, college_id: INST_A, branch_name: "CSE", branch_status: "Active" },
      { _id: DEPT_B1, college_id: INST_B, branch_name: "CSE", branch_status: "Active" },
      { _id: DEPT_INACTIVE, college_id: INST_A, branch_name: "Old", branch_status: "Inactive" },
      { _id: DEPT_DELETED, college_id: INST_A, branch_name: "Gone", is_deleted: true },
    ];

    // Institution A can reference A1
    assert.doesNotThrow(() => validateDepartmentScope(branches, [DEPT_A1], INST_A));

    // Institution A cannot reference Institution B's B1
    assert.throws(
      () => validateDepartmentScope(branches, [DEPT_B1], INST_A),
      /does not belong to this institution/i,
    );

    // Rejects inactive, deleted, and unknown department IDs
    assert.throws(() => validateDepartmentScope(branches, [DEPT_INACTIVE], INST_A), /inactive/i);
    assert.throws(() => validateDepartmentScope(branches, [DEPT_DELETED], INST_A), /deleted|does not exist/i);
    assert.throws(() => validateDepartmentScope(branches, ["65f000000000000000000099"], INST_A), /does not exist/i);
  });

  it("blocks Student and unauthenticated actors from modifying or evaluating department rules", async () => {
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
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "dept_1" }, body: {}, user: null },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await deleteSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "dept_1" }, user: { userId: "stu_1", role: "Student" } },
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

  it("runs full validation -> context -> department evaluation -> reason pipeline", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [
        {
          rule_id: "dept_in",
          conditionType: "DEPARTMENT",
          operator: "IN",
          value: [DEPT_A1],
          metadata: { departmentNames: { [DEPT_A1]: "Computer Engineering" } },
        },
        { rule_id: "cgpa", rule_type: "CGPA", operator: ">=", value: 7.0 },
      ],
    });

    const passCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_1",
        cgpa: 7.5,
        branch_id: { _id: DEPT_A1, branch_name: "Computer Engineering" },
      },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, passCtx).eligible, true);

    const failCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_2",
        cgpa: 7.5,
        branch_id: { _id: DEPT_B1, branch_name: "Mechanical Engineering" },
      },
    });
    const failRes = evaluateEligibilityRuleSet(ruleSet, failCtx);
    assert.equal(failRes.eligible, false);
    assert.match(failRes.failedRules[0].reason, /Department is not eligible/);
    assert.match(failRes.failedRules[0].reason, /Mechanical Engineering/);
  });

  it("eligibilityRule.service.js validates department tenant scope and records audit logs", () => {
    const src = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityRule.service.js"),
      "utf8",
    );
    assert.match(src, /validateDepartmentRulesAgainstTenant/);
    assert.match(src, /authorizeEligibilityRuleWrite/);
    assert.match(src, /ELIGIBILITY_RULES_UPDATED/);
  });
});
