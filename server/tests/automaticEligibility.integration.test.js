import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import {
  calculateEligibleStudentsForJob,
  evaluateJobApplicationEligibility,
  evaluateStudentEligibilityForJob,
} from "../src/modules/eligibility/eligibilityRule.service.js";
import { evaluateBulkEligibilityHandler } from "../src/modules/eligibility/eligibilityRule.controller.js";
import { JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";

test("S4-12 integration: evaluateStudentEligibilityForJob enforces institute isolation and reflects live profile updates", async (t) => {
  const jobId = new mongoose.Types.ObjectId();
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();

  const origJobFindById = tbl_jobpost.findById;
  const origRuleFindOne = EligibilityRuleSet.findOne;
  const origStudentFindById = tbl_student.findById;
  const origSkillFind = StudentSkill.find;
  const origCertFind = Certification.find;

  t.after(() => {
    tbl_jobpost.findById = origJobFindById;
    EligibilityRuleSet.findOne = origRuleFindOne;
    tbl_student.findById = origStudentFindById;
    StudentSkill.find = origSkillFind;
    Certification.find = origCertFind;
  });

  tbl_jobpost.findById = () => ({
    lean: async () => ({
      _id: jobId,
      institute_id: instA,
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    }),
  });
  EligibilityRuleSet.findOne = () => ({
    lean: async () => ({
      job_id: jobId,
      active: true,
      ruleSetVersion: 2,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [{ rule_id: "cgpa_min", rule_type: "CGPA", operator: "GTE", value: 7.5 }],
        groups: [],
      },
    }),
  });
  StudentSkill.find = () => ({
    select: () => ({ populate: () => ({ lean: async () => [] }) }),
  });
  Certification.find = () => ({
    select: () => ({ lean: async () => [] }),
  });

  let studentCgpa = 6.8;
  tbl_student.findById = () => ({
    select: () => ({
      populate: () => ({
        populate: () => ({
          lean: async () => ({
            _id: stuA,
            institute_id: instA,
            cgpa: studentCgpa,
            is_deleted: false,
          }),
        }),
      }),
    }),
  });

  // Initial evaluation -> INELIGIBLE
  const res1 = await evaluateStudentEligibilityForJob(String(jobId), null, {
    userId: String(stuA),
    role: "Student",
  });
  assert.equal(res1.eligible, false);
  assert.equal(res1.result, "INELIGIBLE");
  assert.equal(res1.conditions[0].result, "FAIL");

  // Student updates CGPA -> automatically recalculated to ELIGIBLE
  studentCgpa = 8.0;
  const res2 = await evaluateStudentEligibilityForJob(String(jobId), null, {
    userId: String(stuA),
    role: "Student",
  });
  assert.equal(res2.eligible, true);
  assert.equal(res2.result, "ELIGIBLE");
  assert.equal(res2.conditions[0].result, "PASS");

  // Cross-institute student rejected
  tbl_student.findById = () => ({
    select: () => ({
      populate: () => ({
        populate: () => ({
          lean: async () => ({
            _id: stuB,
            institute_id: instB,
            cgpa: 9.0,
            is_deleted: false,
          }),
        }),
      }),
    }),
  });
  await assert.rejects(
    () =>
      evaluateStudentEligibilityForJob(String(jobId), String(stuB), {
        userId: "admin_1",
        role: "Admin",
      }),
    (err) => err.statusCode === 403,
  );
});

test("S4-12 bulk & application integration: calculateEligibleStudentsForJob batches queries and blocks Students", async (t) => {
  const jobId = new mongoose.Types.ObjectId();
  const instA = new mongoose.Types.ObjectId();
  const stu1 = new mongoose.Types.ObjectId();
  const stu2 = new mongoose.Types.ObjectId();
  const stu3 = new mongoose.Types.ObjectId();

  const origJobFindById = tbl_jobpost.findById;
  const origRuleFindOne = EligibilityRuleSet.findOne;
  const origStudentFind = tbl_student.find;
  const origSkillFind = StudentSkill.find;
  const origCertFind = Certification.find;

  t.after(() => {
    tbl_jobpost.findById = origJobFindById;
    EligibilityRuleSet.findOne = origRuleFindOne;
    tbl_student.find = origStudentFind;
    StudentSkill.find = origSkillFind;
    Certification.find = origCertFind;
  });

  tbl_jobpost.findById = () => ({
    lean: async () => ({
      _id: jobId,
      institute_id: instA,
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    }),
  });
  EligibilityRuleSet.findOne = () => ({
    lean: async () => ({
      job_id: jobId,
      active: true,
      ruleSetVersion: 1,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [
          { rule_id: "cgpa_min", rule_type: "CGPA", operator: "GTE", value: 7.0 },
          { rule_id: "bk_max", rule_type: "ACTIVE_BACKLOGS", operator: "LTE", value: 1 },
        ],
        groups: [],
      },
    }),
  });

  let studentQueries = 0;
  tbl_student.find = (query) => {
    studentQueries += 1;
    assert.equal(String(query.institute_id), String(instA));
    return {
      select: () => ({
        populate: () => ({
          populate: () => ({
            lean: async () => [
              { _id: stu1, institute_id: instA, cgpa: 8.2, student_total_backlog: "0" },
              { _id: stu2, institute_id: instA, cgpa: 6.5, student_total_backlog: "0" },
              { _id: stu3, institute_id: instA, cgpa: 7.8, student_total_backlog: "2" },
            ],
          }),
        }),
      }),
    };
  };
  StudentSkill.find = () => ({
    select: () => ({ populate: () => ({ lean: async () => [] }) }),
  });
  Certification.find = () => ({
    select: () => ({ lean: async () => [] }),
  });

  // Student actor blocked from bulk calculation
  await assert.rejects(
    () =>
      calculateEligibleStudentsForJob(String(jobId), {
        userId: String(stu1),
        role: "Student",
      }),
    (err) => err.statusCode === 403,
  );

  // Admin / TPO bulk calculation succeeds in 1 batched student query
  const bulkRes = await calculateEligibleStudentsForJob(
    String(jobId),
    { userId: "admin_1", role: "Admin" },
    { onlyEligible: false },
  );
  assert.equal(studentQueries, 1);
  assert.equal(bulkRes.totalEvaluated, 3);
  assert.equal(bulkRes.eligibleCount, 1);
  assert.deepEqual(bulkRes.eligibleStudentIds, [String(stu1)]);

  // Controller rejects unauthenticated call cleanly
  let statusCode = null;
  await evaluateBulkEligibilityHandler(
    { params: { id: String(jobId) }, body: {}, user: null },
    {
      status(c) {
        statusCode = c;
        return this;
      },
      json(p) {
        return p;
      },
    },
  );
  assert.equal(statusCode, 403);

  // evaluateJobApplicationEligibility returns eligible: true when no rules configured
  EligibilityRuleSet.findOne = () => ({ lean: async () => null });
  const noRulesApp = await evaluateJobApplicationEligibility({ _id: jobId }, String(stu2));
  assert.equal(noRulesApp.eligible, true);
});
