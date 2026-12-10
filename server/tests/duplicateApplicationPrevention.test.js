import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_payment from "../src/modules/subscription/payment.model.js";
import tbl_resume from "../src/modules/student/resume.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import JobResumeConfig from "../src/modules/resumeVersions/jobResumeConfig.model.js";
import ResumeVersion from "../src/modules/resumeVersions/resumeVersion.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import EligibilityResult from "../src/modules/eligibility/eligibilityResult.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  createApplication,
  getApplicationStatus,
} from "../src/modules/application/application.controller.js";
import {
  precondition as dupAuditPrecondition,
  up as dupAuditUp,
} from "../src/migrations/002_check_application_duplicates.js";
import { PLACEMENT_DRIVE_STATUS } from "../src/utils/constants.js";

const origAppFindOne = tbl_application.findOne;
const origAppCreate = tbl_application.create;
const origStudentFindById = tbl_student.findById;
const origJobFindById = tbl_jobpost.findById;
const origPaymentFindOne = tbl_payment.findOne;
const origResumeFindOne = tbl_resume.findOne;
const origDriveFindOne = PlacementDrive.findOne;
const origJobResumeConfigFindOne = JobResumeConfig.findOne;
const origResumeVersionFindOne = ResumeVersion.findOne;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origResultFindOneAndUpdate = EligibilityResult.findOneAndUpdate;
const origStudentSkillFind = StudentSkill.find;
const origCertFind = Certification.find;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_application.findOne = origAppFindOne;
  tbl_application.create = origAppCreate;
  tbl_student.findById = origStudentFindById;
  tbl_jobpost.findById = origJobFindById;
  tbl_payment.findOne = origPaymentFindOne;
  tbl_resume.findOne = origResumeFindOne;
  PlacementDrive.findOne = origDriveFindOne;
  JobResumeConfig.findOne = origJobResumeConfigFindOne;
  ResumeVersion.findOne = origResumeVersionFindOne;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  EligibilityResult.findOneAndUpdate = origResultFindOneAndUpdate;
  StudentSkill.find = origStudentSkillFind;
  Certification.find = origCertFind;
  tbl_audit_log.create = origAuditCreate;
});

function chainLean(value) {
  return {
    select() {
      return this;
    },
    populate() {
      return this;
    },
    sort() {
      return this;
    },
    limit() {
      return this;
    },
    lean: async () => value,
    then(resolve, reject) {
      return Promise.resolve(value).then(resolve, reject);
    },
  };
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function setupInMemoryStore({ instId, driveId = null }) {
  const store = [];
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const companyId = new mongoose.Types.ObjectId();

  tbl_jobpost.findById = (id) =>
    chainLean({
      _id: id,
      job_title: "Software Engineer",
      job_company_id: companyId,
      institute_id: instId,
      job_status: "Active",
      lifecycle_status: "PUBLISHED",
      job_type: "Full-Time",
      application_deadline: futureDate,
      is_deleted: false,
    });

  tbl_student.findById = (id) =>
    chainLean({
      _id: id,
      institute_id: instId,
      college_id: instId,
      is_deleted: false,
      cgpa: 8.5,
      active_backlogs: 0,
      historical_backlogs: 0,
    });

  if (driveId) {
    PlacementDrive.findOne = () =>
      chainLean({
        _id: driveId,
        institute_id: instId,
        name: "Campus Drive",
        status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
        job_id: null,
        job_ids: [],
        registrations: store.map((s) => ({ student_id: s.student_id, status: "REGISTERED" })),
      });
  }

  tbl_application.findOne = (query) => {
    const match =
      store.find(
        (row) =>
          String(row.student_id) === String(query.student_id) &&
          String(row.job_id) === String(query.job_id),
      ) || null;
    return chainLean(match);
  };

  tbl_application.create = async (doc) => {
    const dup = store.some(
      (row) =>
        String(row.student_id) === String(doc.student_id) &&
        String(row.job_id) === String(doc.job_id),
    );
    if (dup) {
      const err = new Error("E11000 duplicate key error collection: tbl_applications");
      err.code = 11000;
      throw err;
    }
    const created = { _id: new mongoose.Types.ObjectId(), ...doc };
    store.push(created);
    return created;
  };

  EligibilityRuleSet.findOne = () => chainLean(null);
  EligibilityResult.findOneAndUpdate = () => chainLean({ _id: new mongoose.Types.ObjectId() });
  StudentSkill.find = () => chainLean([]);
  Certification.find = () => chainLean([]);
  JobResumeConfig.findOne = () => chainLean(null);
  ResumeVersion.findOne = () => chainLean(null);
  tbl_audit_log.create = async (d) => d;
  tbl_payment.findOne = (q) =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      user_id: q.user_id,
      status: "Paid",
      expires_at: futureDate,
    });
  tbl_resume.findOne = (q) =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      student_id: q.student_id,
      ai_compiled_html: "<p>CV</p>",
    });

  return { store };
}

describe("S6-03 — Duplicate Application Prevention", () => {
  it("allows first application and rejects second application for same Job, Internship, and Drive", async () => {
    const instId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const internshipId = new mongoose.Types.ObjectId();
    const { store } = setupInMemoryStore({ instId });

    // 1. Job: 1st allowed, 2nd rejected
    const res1 = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      res1,
    );
    assert.equal(res1.statusCode, 201);

    const res2 = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      res2,
    );
    assert.equal(res2.statusCode, 409);
    assert.equal(res2.body.code, "ALREADY_APPLIED");
    assert.equal(res2.body.duplicateCode, "DUPLICATE_APPLICATION");

    // 2. Internship: 1st allowed, 2nd rejected
    const res3 = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: internshipId.toString() }, body: {} },
      res3,
    );
    assert.equal(res3.statusCode, 201);

    const res4 = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: internshipId.toString() }, body: {} },
      res4,
    );
    assert.equal(res4.statusCode, 409);

    assert.equal(store.length, 2);
  });

  it("allows different students to apply to same job, and blocks withdrawn/rejected re-creation", async () => {
    const instId = new mongoose.Types.ObjectId();
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { store } = setupInMemoryStore({ instId });

    const resA = makeRes();
    await createApplication(
      { user: { userId: stuA.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      resA,
    );
    assert.equal(resA.statusCode, 201);

    const resB = makeRes();
    await createApplication(
      { user: { userId: stuB.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      resB,
    );
    assert.equal(resB.statusCode, 201);

    // Mark stuA's existing application as withdrawn; canonical unique record still blocks 2nd row
    store[0].round_status = "withdrawn";
    store[0].final_result = "withdrawn";
    const resA2 = makeRes();
    await createApplication(
      { user: { userId: stuA.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      resA2,
    );
    assert.equal(resA2.statusCode, 409);
    assert.equal(store.length, 2);
  });

  it("blocks duplicate placement-drive-linked application", async () => {
    const instId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();
    setupInMemoryStore({ instId });

    PlacementDrive.findOne = () =>
      chainLean({
        _id: driveId,
        institute_id: instId,
        name: "Spring Drive",
        status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
        job_id: jobId,
        job_ids: [jobId],
        registrations: [{ student_id: studentId, status: "REGISTERED" }],
      });

    const r1 = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { placement_drive_id: driveId.toString() },
      },
      r1,
    );
    assert.equal(r1.statusCode, 201);

    const r2 = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { placement_drive_id: driveId.toString() },
      },
      r2,
    );
    assert.equal(r2.statusCode, 409);
  });

  it("CONCURRENCY: simultaneous requests result in 1 created and 1 conflict without leaking raw DB errors", async () => {
    const instId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { store } = setupInMemoryStore({ instId });

    // Simulate race condition where pre-check findOne returns null for both concurrent requests
    tbl_application.findOne = () => chainLean(null);

    const req1 = {
      user: { userId: studentId.toString(), role: "Student" },
      params: { id: jobId.toString() },
      body: {},
    };
    const req2 = {
      user: { userId: studentId.toString(), role: "Student" },
      params: { id: jobId.toString() },
      body: {},
    };
    const res1 = makeRes();
    const res2 = makeRes();

    await Promise.all([createApplication(req1, res1), createApplication(req2, res2)]);

    const statuses = [res1.statusCode, res2.statusCode].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
    assert.equal(store.length, 1);

    const conflictRes = res1.statusCode === 409 ? res1 : res2;
    assert.equal(conflictRes.body.code, "ALREADY_APPLIED");
    assert.equal(conflictRes.body.duplicateCode, "DUPLICATE_APPLICATION");
    assert.ok(!String(conflictRes.body.error || "").includes("E11000"));
  });

  it("SECURITY: blocks spoofed student_id and exposes getApplicationStatus only to authenticated Student", async () => {
    const instId = new mongoose.Types.ObjectId();
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    setupInMemoryStore({ instId });

    // Attempt to apply as stuB while authenticated as stuA
    const spoofRes = makeRes();
    await createApplication(
      {
        user: { userId: stuA.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { student_id: stuB.toString() },
      },
      spoofRes,
    );
    assert.equal(spoofRes.statusCode, 403);

    // Status endpoint for non-Student blocked
    const nonStuStatus = makeRes();
    await getApplicationStatus(
      { user: { userId: stuA.toString(), role: "Company" }, params: { id: jobId.toString() } },
      nonStuStatus,
    );
    assert.equal(nonStuStatus.statusCode, 403);

    // Unapplied -> applied: false
    const statusBefore = makeRes();
    await getApplicationStatus(
      { user: { userId: stuA.toString(), role: "Student" }, params: { id: jobId.toString() } },
      statusBefore,
    );
    assert.equal(statusBefore.statusCode, 200);
    assert.equal(statusBefore.body.applied, false);

    // Apply then check status -> applied: true
    const applyRes = makeRes();
    await createApplication(
      { user: { userId: stuA.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      applyRes,
    );
    assert.equal(applyRes.statusCode, 201);

    const statusAfter = makeRes();
    await getApplicationStatus(
      { user: { userId: stuA.toString(), role: "Student" }, params: { id: jobId.toString() } },
      statusAfter,
    );
    assert.equal(statusAfter.statusCode, 200);
    assert.equal(statusAfter.body.applied, true);
    assert.ok(statusAfter.body.applicationId);
  });

  it("migration 002 audits existing duplicates safely before creating unique index", async () => {
    const mockDbWithDups = {
      collection() {
        return {
          aggregate() {
            return { toArray: async () => [{ _id: { student_id: "s1", job_id: "j1" }, count: 2 }] };
          },
        };
      },
    };
    const preBlocked = await dupAuditPrecondition(mockDbWithDups);
    assert.equal(preBlocked.ok, false);
    const dryBlocked = await dupAuditUp(mockDbWithDups, { dryRun: true });
    assert.equal(dryBlocked.action, "BLOCKED_BY_EXISTING_DUPLICATES");

    const mockDbClean = {
      collection() {
        return {
          aggregate() {
            return { toArray: async () => [] };
          },
          createIndex: async () => "student_id_1_job_id_1",
        };
      },
    };
    const dryClean = await dupAuditUp(mockDbClean, { dryRun: true });
    assert.equal(dryClean.action, "WOULD_ENSURE_UNIQUE_student_id_job_id");
    const applied = await dupAuditUp(mockDbClean, { dryRun: false });
    assert.equal(applied.uniqueIndexEnsured, true);
  });
});
