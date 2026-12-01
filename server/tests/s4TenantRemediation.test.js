import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import {
  evaluateStudentEligibilityForJob,
  validateCourseScope,
  validateDepartmentScope,
  validateSkillsScope,
} from "../src/modules/eligibility/eligibilityRule.service.js";
import { createEligibilityOverride } from "../src/modules/eligibility/eligibilityOverride.service.js";
import { getEligibilityHistory } from "../src/modules/eligibility/eligibilityHistory.service.js";
import { BadRequestError, NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origJobFindById = tbl_jobpost.findById;
const origStudentFindById = tbl_student.findById;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origStudentSkillFind = StudentSkill.find;
const origCertFind = Certification.find;

afterEach(() => {
  tbl_jobpost.findById = origJobFindById;
  tbl_student.findById = origStudentFindById;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  StudentSkill.find = origStudentSkillFind;
  Certification.find = origCertFind;
});

describe("S4 Final Remediation — Canonical institute_id Isolation & Anti-Forging", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const jobA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();

  it("prioritizes canonical institute_id over legacy college_id in department, course, and skill scope validators", () => {
    // Department with institute_id = instA and stale college_id = instB -> allowed for instA, rejected for instB
    validateDepartmentScope(
      [{ _id: "d1", institute_id: instA, college_id: instB, branch_status: "active" }],
      ["d1"],
      instA,
    );
    assert.throws(
      () =>
        validateDepartmentScope(
          [{ _id: "d1", institute_id: instA, college_id: instB, branch_status: "active" }],
          ["d1"],
          instB,
        ),
      UnauthorizedError,
    );

    // Course with institute_id = instA and stale college_id = instB -> allowed for instA, rejected for instB
    validateCourseScope(
      [{ _id: "c1", institute_id: instA, college_id: instB, degree_status: "active" }],
      ["c1"],
      instA,
    );
    assert.throws(
      () =>
        validateCourseScope(
          [{ _id: "c1", institute_id: instA, college_id: instB, degree_status: "active" }],
          ["c1"],
          instB,
        ),
      UnauthorizedError,
    );

    // Skill uses canonical institute_id only
    validateSkillsScope(
      [{ _id: "s1", institute_id: instA, is_active: true, is_deleted: false }],
      ["s1"],
      instA,
    );
    assert.throws(
      () =>
        validateSkillsScope(
          [{ _id: "s1", institute_id: instA, is_active: true, is_deleted: false }],
          ["s1"],
          instB,
        ),
      UnauthorizedError,
    );
  });

  it("blocks cross-institute evaluation, override, and history access even with forged client institute_id/college_id", async () => {
    tbl_jobpost.findById = () => ({
      lean: async () => ({ _id: jobA, institute_id: instA }),
    });
    tbl_student.findById = () => ({
      select: () => ({
        populate: () => ({
          populate: () => ({
            lean: async () => ({ _id: stuB, institute_id: instB }),
          }),
        }),
        lean: async () => ({ _id: stuB, institute_id: instB }),
      }),
    });
    EligibilityRuleSet.findOne = () => ({ lean: async () => null });
    StudentSkill.find = () => ({ select: () => ({ populate: () => ({ lean: async () => [] }) }) });
    Certification.find = () => ({ select: () => ({ lean: async () => [] }) });

    // Forged college_id/institute_id in override payload is rejected
    await assert.rejects(
      () =>
        createEligibilityOverride({
          opportunityId: String(jobA),
          studentId: String(stuB),
          decision: "ELIGIBLE",
          reason: "Attempting forged institute override",
          actor: { role: "College", userId: String(instA), instituteId: String(instA) },
          body: { institute_id: String(instA), college_id: String(instA) },
        }),
      BadRequestError,
    );

    // Institute B actor cannot access Institute A history even if studentId belongs to B
    await assert.rejects(
      () =>
        getEligibilityHistory(String(jobA), String(stuB), {
          role: "College",
          userId: String(instB),
          instituteId: String(instB),
        }),
      NotFoundError,
    );

    // Institute A actor cannot evaluate against Institute B student
    await assert.rejects(
      () =>
        evaluateStudentEligibilityForJob(String(jobA), String(stuB), {
          role: "College",
          userId: String(instA),
          instituteId: String(instA),
        }),
      UnauthorizedError,
    );
  });
});
