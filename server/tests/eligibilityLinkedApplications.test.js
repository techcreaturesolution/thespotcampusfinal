import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_payment from "../src/modules/subscription/payment.model.js";
import tbl_resume from "../src/modules/student/resume.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import EligibilityResult from "../src/modules/eligibility/eligibilityResult.model.js";
import JobResumeConfig from "../src/modules/resumeVersions/jobResumeConfig.model.js";
import ResumeVersion from "../src/modules/resumeVersions/resumeVersion.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  createApplication,
  getApplicationEligibilityPreview,
} from "../src/modules/application/application.controller.js";
import { PLACEMENT_DRIVE_STATUS } from "../src/utils/constants.js";

const origAppFindOne = tbl_application.findOne;
const origAppCreate = tbl_application.create;
const origStudentFindById = tbl_student.findById;
const origJobFindById = tbl_jobpost.findById;
const origPaymentFindOne = tbl_payment.findOne;
const origResumeFindOne = tbl_resume.findOne;
const origDriveFindOne = PlacementDrive.findOne;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origResultFindOne = EligibilityResult.findOne;
const origResultFindOneAndUpdate = EligibilityResult.findOneAndUpdate;
const origResultCreate = EligibilityResult.create;
const origJobResumeConfigFindOne = JobResumeConfig.findOne;
const origResumeVersionFindOne = ResumeVersion.findOne;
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
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  EligibilityResult.findOne = origResultFindOne;
  EligibilityResult.findOneAndUpdate = origResultFindOneAndUpdate;
  EligibilityResult.create = origResultCreate;
  JobResumeConfig.findOne = origJobResumeConfigFindOne;
  ResumeVersion.findOne = origResumeVersionFindOne;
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

function setupCommonStubs({
  studentId,
  instId,
  jobId,
  driveId,
  studentCgpa = 8.5,
  minCgpa = 7.0,
  driveStatus = PLACEMENT_DRIVE_STATUS.PUBLISHED,
  driveLinkedJobId = jobId,
  driveRegistrations = [{ student_id: studentId, status: "REGISTERED" }],
  existingApp = null,
  createFn = null,
  auditEvents = [],
}) {
  const companyId = new mongoose.Types.ObjectId();
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  tbl_jobpost.findById = (id) => {
    const doc =
      String(id) === String(jobId)
        ? {
            _id: jobId,
            job_title: "Software Engineer",
            job_company_id: companyId,
            institute_id: instId,
            job_status: "Active",
            lifecycle_status: "PUBLISHED",
            job_type: "Full-Time",
            application_deadline: futureDate,
            is_deleted: false,
            min_cgpa: minCgpa,
          }
        : null;
    return {
      ...chainLean(doc),
      then(resolve, reject) {
        return Promise.resolve(doc).then(resolve, reject);
      },
    };
  };

  tbl_student.findById = (id) => {
    const doc =
      String(id) === String(studentId)
        ? {
            _id: studentId,
            institute_id: instId,
            college_id: instId,
            is_deleted: false,
            student_cgpa: studentCgpa,
            cgpa: studentCgpa,
            active_backlogs: 0,
            historical_backlogs: 0,
            is_placed: false,
          }
        : null;
    return {
      ...chainLean(doc),
      then(resolve, reject) {
        return Promise.resolve(doc).then(resolve, reject);
      },
    };
  };

  PlacementDrive.findOne = () =>
    chainLean({
      _id: driveId,
      institute_id: instId,
      title: "Spring Campus Drive",
      status: driveStatus,
      job_id: driveLinkedJobId,
      job_ids: driveLinkedJobId ? [driveLinkedJobId] : [],
      registrations: driveRegistrations,
    });

  tbl_application.findOne = async () => existingApp;

  EligibilityRuleSet.findOne = () =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      job_id: jobId,
      institute_id: instId,
      active: true,
      ruleSetVersion: 3,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [
          {
            rule_id: "r1",
            rule_type: "CGPA",
            operator: "GTE",
            value: minCgpa,
          },
        ],
        groups: [],
      },
    });

  EligibilityResult.findOne = () => chainLean(null);
  EligibilityResult.findOneAndUpdate = () =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      opportunity_id: jobId,
      student_id: studentId,
    });
  EligibilityResult.create = async (doc) => ({
    _id: new mongoose.Types.ObjectId(),
    ...doc,
  });

  JobResumeConfig.findOne = () => chainLean(null);
  ResumeVersion.findOne = () => chainLean(null);
  StudentSkill.find = () => chainLean([]);
  Certification.find = () => chainLean([]);

  tbl_payment.findOne = () =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      user_id: studentId,
      status: "Paid",
      expires_at: futureDate,
    });

  tbl_resume.findOne = () => {
    const doc = {
      _id: new mongoose.Types.ObjectId(),
      student_id: studentId,
      ai_compiled_html: "<p>Resume</p>",
    };
    return {
      ...chainLean(doc),
      then(resolve, reject) {
        return Promise.resolve(doc).then(resolve, reject);
      },
    };
  };

  tbl_audit_log.create = async (payload) => {
    auditEvents.push(payload);
    return payload;
  };

  tbl_application.create =
    createFn ||
    (async (doc) => ({
      _id: new mongoose.Types.ObjectId(),
      ...doc,
    }));
}

describe("S6-01 Eligibility-Linked Applications", () => {
  it("rejects non-Student role with 403", async () => {
    const res = makeRes();
    await createApplication(
      {
        user: { userId: new mongoose.Types.ObjectId().toString(), role: "TPO" },
        params: { id: new mongoose.Types.ObjectId().toString() },
        body: {},
      },
      res,
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, "FORBIDDEN");
  });

  it("rejects spoofed student_id in request body", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const otherStudentId = new mongoose.Types.ObjectId();
    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: new mongoose.Types.ObjectId().toString() },
        body: { student_id: otherStudentId.toString() },
      },
      res,
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, "FORBIDDEN");
  });

  it("rejects cross-institute job application with 404 tenant isolation", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();

    setupCommonStubs({ studentId, instId: instA, jobId, driveId });
    tbl_jobpost.findById = async () => ({
      _id: jobId,
      institute_id: instB,
      job_status: "Active",
      lifecycle_status: "PUBLISHED",
      application_deadline: new Date(Date.now() + 86400000),
      is_deleted: false,
    });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: {},
      },
      res,
    );
    assert.equal(res.statusCode, 404);
  });

  it("rejects when placement_drive_id is not linked to the target job", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const otherJobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();

    setupCommonStubs({
      studentId,
      instId,
      jobId,
      driveId,
      driveLinkedJobId: otherJobId,
    });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { placement_drive_id: driveId.toString() },
      },
      res,
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, "JOB_NOT_LINKED_TO_DRIVE");
  });

  it("rejects when drive is DRAFT / closed with 409 DRIVE_CLOSED", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();

    setupCommonStubs({
      studentId,
      instId,
      jobId,
      driveId,
      driveStatus: PLACEMENT_DRIVE_STATUS.DRAFT,
    });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { placement_drive_id: driveId.toString() },
      },
      res,
    );
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "DRIVE_CLOSED");
  });

  it("rejects when student does not have an active drive registration", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();

    setupCommonStubs({
      studentId,
      instId,
      jobId,
      driveId,
      driveRegistrations: [],
    });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { placement_drive_id: driveId.toString() },
      },
      res,
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, "REGISTRATION_REQUIRED");
  });

  it("rejects ineligible student with 403 ELIGIBILITY_CRITERIA_NOT_MET and logs audit event", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();
    const auditEvents = [];

    setupCommonStubs({
      studentId,
      instId,
      jobId,
      driveId,
      studentCgpa: 5.5,
      minCgpa: 7.5,
      auditEvents,
    });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { placement_drive_id: driveId.toString() },
      },
      res,
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, "ELIGIBILITY_CRITERIA_NOT_MET");
    assert.ok(Array.isArray(res.body.rejection_reasons));
    assert.ok(res.body.rejection_reasons.length > 0);
    assert.ok(auditEvents.some((e) => e.action === "APPLICATION_REJECTED_INELIGIBLE"));
  });

  it("returns 409 ALREADY_APPLIED on concurrent duplicate key error (11000)", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();

    setupCommonStubs({
      studentId,
      instId,
      jobId,
      driveId,
      createFn: async () => {
        const err = new Error("Duplicate key");
        err.code = 11000;
        throw err;
      },
    });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { placement_drive_id: driveId.toString() },
      },
      res,
    );
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "ALREADY_APPLIED");
  });

  it("creates application for eligible registered student with snapshot and audit log", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();
    const auditEvents = [];
    let createdPayload = null;

    setupCommonStubs({
      studentId,
      instId,
      jobId,
      driveId,
      studentCgpa: 8.6,
      minCgpa: 7.0,
      auditEvents,
      createFn: async (doc) => {
        createdPayload = doc;
        return { _id: new mongoose.Types.ObjectId(), ...doc };
      },
    });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { placement_drive_id: driveId.toString() },
      },
      res,
    );
    assert.equal(res.statusCode, 201);
    assert.equal(String(createdPayload.institute_id), String(instId));
    assert.equal(String(createdPayload.placement_drive_id), String(driveId));
    assert.equal(createdPayload.eligibility_status, "ELIGIBLE");
    assert.equal(createdPayload.eligibility_rule_version, 3);
    assert.ok(
      createdPayload.eligibility_evaluated_at &&
        !Number.isNaN(new Date(createdPayload.eligibility_evaluated_at).getTime()),
    );
    assert.ok(auditEvents.some((e) => e.action === "APPLICATION_CREATED"));
  });

  it("getApplicationEligibilityPreview returns eligibility and drive registration status", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const driveId = new mongoose.Types.ObjectId();

    setupCommonStubs({
      studentId,
      instId,
      jobId,
      driveId,
      studentCgpa: 8.8,
      minCgpa: 7.0,
      driveRegistrations: [{ student_id: studentId, status: "REGISTERED" }],
    });

    const res = makeRes();
    await getApplicationEligibilityPreview(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        query: { placement_drive_id: driveId.toString() },
      },
      res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.eligible, true);
    assert.equal(res.body.rule_version, 3);
    assert.equal(res.body.drive_registration_status, "REGISTERED");
  });
});
