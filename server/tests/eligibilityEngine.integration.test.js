/**
 * S4-01 — Eligibility Rule Architecture
 * Integration & Security tests for authorization, IDOR, lifecycle state locks,
 * rule-set versioning, and evaluation endpoint wiring.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  evaluateStudentEligibilityForJob,
  upsertJobEligibilityRules,
} from "../src/modules/eligibility/eligibilityRule.service.js";
import { JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S4-01 security: Student cannot modify rules or evaluate another student (IDOR), and CLOSED job blocks edits", async (t) => {
  const jobId = new mongoose.Types.ObjectId();
  const instA = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const studentB = new mongoose.Types.ObjectId();

  const origJobFindById = tbl_jobpost.findById;
  t.after(() => {
    tbl_jobpost.findById = origJobFindById;
  });

  tbl_jobpost.findById = () => ({
    lean: async () => ({
      _id: jobId,
      institute_id: instA,
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    }),
  });

  // Student cannot upsert rules
  await assert.rejects(
    () =>
      upsertJobEligibilityRules(
        String(jobId),
        { rules: [{ rule_id: "r1", rule_type: "CGPA", operator: "GTE", value: 7 }] },
        { userId: String(studentA), role: "Student" },
      ),
    (err) => err.statusCode === 401 || err.statusCode === 403,
  );

  // Student A cannot evaluate Student B
  await assert.rejects(
    () =>
      evaluateStudentEligibilityForJob(String(jobId), String(studentB), {
        userId: String(studentA),
        role: "Student",
      }),
    (err) => err.statusCode === 401 || err.statusCode === 403,
  );

  // Cross-institute College cannot edit rules (404)
  await assert.rejects(
    () =>
      upsertJobEligibilityRules(
        String(jobId),
        { rules: [] },
        { userId: String(new mongoose.Types.ObjectId()), role: "College" },
      ),
    (err) => err.statusCode === 404,
  );

  // Closed job blocks non-Admin rule edits (409)
  tbl_jobpost.findById = () => ({
    lean: async () => ({
      _id: jobId,
      institute_id: instA,
      lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED,
    }),
  });
  await assert.rejects(
    () =>
      upsertJobEligibilityRules(
        String(jobId),
        { rules: [] },
        { userId: String(instA), role: "College" },
      ),
    (err) => err.statusCode === 409,
  );
});

test("S4-01 integration: upsert increments ruleSetVersion, audits, and evaluates student cleanly", async (t) => {
  const jobId = new mongoose.Types.ObjectId();
  const instA = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  const studentId = new mongoose.Types.ObjectId();

  const origJobFindById = tbl_jobpost.findById;
  const origRuleFindOne = EligibilityRuleSet.findOne;
  const origRuleFindOneAndUpdate = EligibilityRuleSet.findOneAndUpdate;
  const origStudentFindById = tbl_student.findById;
  const origSkillFind = StudentSkill.find;
  const origCertificationFind = Certification.find;
  const origAuditCreate = tbl_audit_log.create;

  t.after(() => {
    tbl_jobpost.findById = origJobFindById;
    EligibilityRuleSet.findOne = origRuleFindOne;
    EligibilityRuleSet.findOneAndUpdate = origRuleFindOneAndUpdate;
    tbl_student.findById = origStudentFindById;
    StudentSkill.find = origSkillFind;
    Certification.find = origCertificationFind;
    tbl_audit_log.create = origAuditCreate;
  });

  tbl_jobpost.findById = () => ({
    lean: async () => ({
      _id: jobId,
      job_company_id: companyId,
      institute_id: instA,
      lifecycle_status: JOB_LIFECYCLE_STATUS.DRAFT,
    }),
  });

  let storedRuleSet = {
    _id: new mongoose.Types.ObjectId(),
    job_id: jobId,
    ruleSetVersion: 2,
    active: true,
    rootGroup: { group_id: "root", logic: "AND", rules: [], groups: [] },
  };
  let auditAction = null;

  EligibilityRuleSet.findOne = () => ({
    lean: async () => storedRuleSet,
  });
  EligibilityRuleSet.findOneAndUpdate = async (_filter, update) => {
    storedRuleSet = { ...storedRuleSet, ...update.$set };
    return storedRuleSet;
  };
  tbl_audit_log.create = async (entry) => {
    auditAction = entry.action;
    return entry;
  };

  const saved = await upsertJobEligibilityRules(
    String(jobId),
    {
      rules: [{ rule_id: "min_cgpa", rule_type: "CGPA", operator: "GTE", value: 7.5 }],
    },
    { userId: String(adminId), role: "Admin" },
  );

  assert.equal(saved.ruleSetVersion, 3);
  assert.equal(auditAction, "ELIGIBILITY_RULES_UPDATED");

  // Evaluate student against saved rule set
  tbl_jobpost.findById = () => ({
    lean: async () => ({
      _id: jobId,
      job_company_id: companyId,
      institute_id: instA,
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    }),
  });
  tbl_student.findById = () => ({
    select: () => ({
      populate: () => ({
        populate: () => ({
          lean: async () => ({
            _id: studentId,
            institute_id: instA,
            cgpa: 6.9,
            is_deleted: false,
          }),
        }),
      }),
    }),
  });
  StudentSkill.find = () => ({
    select: () => ({
      populate: () => ({
        lean: async () => [],
      }),
    }),
  });
  Certification.find = () => ({
    select: () => ({
      lean: async () => [],
    }),
  });

  const evalRes = await evaluateStudentEligibilityForJob(String(jobId), null, {
    userId: String(studentId),
    role: "Student",
  });

  assert.equal(evalRes.eligible, false);
  assert.equal(evalRes.status, "INELIGIBLE");
  assert.equal(evalRes.ruleSetVersion, 3);
  assert.equal(evalRes.failedRules[0].ruleId, "min_cgpa");
});

test("S4-01 routes: job.route.js exposes eligibility-rules and evaluate endpoints", () => {
  const routeSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.route.js"), "utf8");
  assert.match(routeSrc, /\/eligibility-rules\/registry/);
  assert.match(routeSrc, /\/:id\/eligibility-rules/);
  assert.match(routeSrc, /\/:id\/eligibility\/evaluate/);
});
