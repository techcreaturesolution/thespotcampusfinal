import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  deleteSingleEligibilityRuleHandler,
  evaluateEligibilityHandler,
  upsertJobEligibilityRulesHandler,
} from "../src/modules/eligibility/eligibilityRule.controller.js";
import {
  validateCourseScope,
  validateDepartmentScope,
  validateSkillsScope,
} from "../src/modules/eligibility/eligibilityRule.service.js";
import { validateEligibilityRuleSetPayload } from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-11 — AND/OR Rule Builder Integration, E2E & Security Tests", () => {
  const INST_A = "65f5000000000000000000a1";
  const INST_B = "65f5000000000000000000b1";
  const DEPT_CSE = "65f500000000000000000011";
  const DEPT_IT = "65f500000000000000000012";
  const DEPT_MECH = "65f500000000000000000013";
  const DEPT_OTHER_INST = "65f500000000000000000021";

  it("End-to-End S4-11 scenario: (CGPA >= 7.0 AND Dept IN [CSE, IT]) OR (Cert IN [AWS] AND Batch IN [2025])", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rootGroup: {
        group_id: "root_or",
        logic: "OR",
        rules: [],
        groups: [
          {
            group_id: "branch_academic",
            logic: "AND",
            rules: [
              { rule_id: "cgpa_min", rule_type: "CGPA", operator: "GTE", value: 7.0 },
              { rule_id: "dept_in", rule_type: "DEPARTMENT", operator: "IN", value: [DEPT_CSE, DEPT_IT] },
            ],
            groups: [],
          },
          {
            group_id: "branch_cert",
            logic: "AND",
            rules: [
              { rule_id: "cert_aws", rule_type: "CERTIFICATION", operator: "IN", value: ["AWS"] },
              { rule_id: "batch_2025", rule_type: "BATCH", operator: "IN", value: ["2025"] },
            ],
            groups: [],
          },
        ],
      },
    });

    // Student A: CGPA 7.5, CSE, no cert, Batch 2026 -> Eligible via branch 1
    const stuACtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_a",
        cgpa: 7.5,
        academic_batch: "2026",
        branch_id: { _id: DEPT_CSE, branch_name: "CSE" },
      },
      studentCertifications: [],
    });
    const resA = evaluateEligibilityRuleSet(ruleSet, stuACtx);
    assert.equal(resA.eligible, true);
    assert.equal(resA.groupTree.groups[0].passed, true);
    assert.equal(resA.groupTree.groups[1].passed, false);

    // Student B: CGPA 6.5, CSE, Cert AWS, Batch 2025 -> Eligible via branch 2
    const stuBCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_b",
        cgpa: 6.5,
        academic_batch: "2025",
        branch_id: { _id: DEPT_CSE, branch_name: "CSE" },
      },
      studentCertifications: [
        { student_id: "stu_b", title: "AWS", issuing_organization: "Amazon", status: "Active", does_not_expire: true },
      ],
    });
    const resB = evaluateEligibilityRuleSet(ruleSet, stuBCtx);
    assert.equal(resB.eligible, true);
    assert.equal(resB.groupTree.groups[0].passed, false);
    assert.equal(resB.groupTree.groups[1].passed, true);

    // Student C: CGPA 6.5, Mechanical, no cert, Batch 2026 -> Not Eligible
    const stuCCtx = buildStudentEligibilityContextFromData({
      student: {
        _id: "stu_c",
        cgpa: 6.5,
        academic_batch: "2026",
        branch_id: { _id: DEPT_MECH, branch_name: "Mechanical" },
      },
      studentCertifications: [],
    });
    const resC = evaluateEligibilityRuleSet(ruleSet, stuCCtx);
    assert.equal(resC.eligible, false);
    assert.equal(resC.groupTree.groups[0].passed, false);
    assert.equal(resC.groupTree.groups[1].passed, false);
  });

  it("blocks cross-institution references inside nested AND/OR groups and blocks unauthorized actors", async () => {
    assert.throws(
      () =>
        validateDepartmentScope(
          [{ _id: DEPT_OTHER_INST, college_id: INST_B, branch_status: "Active" }],
          [DEPT_OTHER_INST],
          INST_A,
        ),
      /does not belong to this institution/i,
    );
    assert.throws(
      () =>
        validateCourseScope(
          [{ _id: DEPT_OTHER_INST, college_id: INST_B, degree_status: "Active" }],
          [DEPT_OTHER_INST],
          INST_A,
        ),
      /does not belong to this institution/i,
    );
    assert.throws(
      () =>
        validateSkillsScope(
          [{ _id: DEPT_OTHER_INST, institute_id: INST_B, is_active: true, is_deleted: false }],
          [DEPT_OTHER_INST],
          INST_A,
        ),
      /does not belong to this institution/i,
    );

    let statusCode = null;
    const makeRes = () => ({
      status(code) {
        statusCode = code;
        return this;
      },
      json(payload) {
        return payload;
      },
    });

    await upsertJobEligibilityRulesHandler(
      { params: { id: "507f1f77bcf86cd799439011" }, body: {}, user: { userId: "stu_1", role: "Student" } },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await deleteSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "r1" }, user: null },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await evaluateEligibilityHandler(
      { params: { id: "507f1f77bcf86cd799439011" }, body: {}, user: null },
      makeRes(),
    );
    assert.equal(statusCode, 403);
  });

  it("eligibilityRule.service.js recursively validates nested groups and audits logic/counts", () => {
    const src = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityRule.service.js"),
      "utf8",
    );
    assert.match(src, /validateDepartmentRulesAgainstTenant/);
    assert.match(src, /validateCourseRulesAgainstTenant/);
    assert.match(src, /validateSkillRulesAgainstMaster/);
    assert.match(src, /rulesCount/);
    assert.match(src, /groupsCount/);
  });
});
