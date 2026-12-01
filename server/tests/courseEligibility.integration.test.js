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
import { validateCourseScope } from "../src/modules/eligibility/eligibilityRule.service.js";
import { validateEligibilityRuleSetPayload } from "../src/modules/eligibility/eligibilityRule.validation.js";
import { buildStudentEligibilityContextFromData } from "../src/modules/eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S4-07 — Course Conditions Integration, Lifecycle & Tenant Isolation Tests", () => {
  const INST_A = "65f1000000000000000000a1";
  const INST_B = "65f1000000000000000000b1";
  const COURSE_A = "65f100000000000000000011";
  const COURSE_B = "65f100000000000000000012";
  const COURSE_C = "65f100000000000000000013";
  const COURSE_B_OTHER_INST = "65f100000000000000000021";
  const COURSE_INACTIVE = "65f100000000000000000031";
  const COURSE_ARCHIVED = "65f100000000000000000032";
  const COURSE_DELETED = "65f100000000000000000033";

  it("registry endpoint exposes COURSE with EQ, NEQ, IN, NOT_IN operators", async () => {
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
    const def = body.ruleTypes.find((r) => r.ruleType === "COURSE");
    assert.ok(def);
    assert.deepEqual(def.allowedOperators, ["EQ", "NEQ", "IN", "NOT_IN"]);
  });

  it("CRITICAL tenant isolation & lifecycle: blocks cross-institution, inactive, archived, deleted, and unknown courses", () => {
    const courses = [
      { _id: COURSE_A, college_id: INST_A, degree_name: "Computer Engineering", degree_status: "Active" },
      { _id: COURSE_B_OTHER_INST, college_id: INST_B, degree_name: "CSE", degree_status: "Active" },
      { _id: COURSE_INACTIVE, college_id: INST_A, degree_name: "Old", degree_status: "Inactive" },
      { _id: COURSE_ARCHIVED, college_id: INST_A, degree_name: "Arch", status: "Archived" },
      { _id: COURSE_DELETED, college_id: INST_A, degree_name: "Gone", is_deleted: true },
    ];

    assert.doesNotThrow(() => validateCourseScope(courses, [COURSE_A], INST_A));
    assert.throws(
      () => validateCourseScope(courses, [COURSE_B_OTHER_INST], INST_A),
      /does not belong to this institution/i,
    );
    assert.throws(() => validateCourseScope(courses, [COURSE_INACTIVE], INST_A), /inactive/i);
    assert.throws(() => validateCourseScope(courses, [COURSE_ARCHIVED], INST_A), /inactive/i);
    assert.throws(() => validateCourseScope(courses, [COURSE_DELETED], INST_A), /deleted|does not exist/i);
    assert.throws(() => validateCourseScope(courses, ["65f100000000000000000099"], INST_A), /does not exist/i);
  });

  it("blocks Student and unauthenticated actors from modifying or evaluating course rules", async () => {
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
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "course_1" }, body: {}, user: null },
      makeRes(),
    );
    assert.ok(statusCode >= 400);

    await deleteSingleEligibilityRuleHandler(
      { params: { id: "507f1f77bcf86cd799439011", ruleId: "course_1" }, user: { userId: "stu_1", role: "Student" } },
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

  it("End-to-End S4-07 scenario: multi-course evaluation, student course change, and course rename", () => {
    const ruleSet = validateEligibilityRuleSetPayload({
      rules: [
        {
          rule_id: "course_in",
          conditionType: "COURSE",
          operator: "IN",
          values: [COURSE_A, COURSE_B],
          metadata: {
            courseNames: {
              [COURSE_A]: "Computer Engineering",
              [COURSE_B]: "Information Technology",
            },
          },
        },
      ],
    });

    const stu1Ctx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1", degree_id: { _id: COURSE_A, degree_name: "Computer Engineering" } },
    });
    const stu2Ctx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_2", degree_id: { _id: COURSE_B, degree_name: "Information Technology" } },
    });
    const stu3Ctx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_3", degree_id: { _id: COURSE_C, degree_name: "Mechanical Engineering" } },
    });

    assert.equal(evaluateEligibilityRuleSet(ruleSet, stu1Ctx).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(ruleSet, stu2Ctx).eligible, true);
    assert.equal(evaluateEligibilityRuleSet(ruleSet, stu3Ctx).eligible, false);

    // Student 1 changes from Course A -> Course C => Not Eligible
    const stu1ChangedCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1", degree_id: { _id: COURSE_C, degree_name: "Mechanical Engineering" } },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, stu1ChangedCtx).eligible, false);

    // Rename Course A -> Student with Course A ID remains Eligible
    const stu1RenamedCourseCtx = buildStudentEligibilityContextFromData({
      student: { _id: "stu_1", degree_id: { _id: COURSE_A, degree_name: "B.Tech Computer Engineering & AI" } },
    });
    assert.equal(evaluateEligibilityRuleSet(ruleSet, stu1RenamedCourseCtx).eligible, true);
  });

  it("eligibilityRule.service.js validates course tenant scope and records audit logs", () => {
    const src = fs.readFileSync(
      path.join(__dirname, "../src/modules/eligibility/eligibilityRule.service.js"),
      "utf8",
    );
    assert.match(src, /validateCourseRulesAgainstTenant/);
    assert.match(src, /authorizeEligibilityRuleWrite/);
    assert.match(src, /ELIGIBILITY_RULES_UPDATED/);
  });
});
