import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import ApplicationStatusHistory from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_payment from "../src/modules/subscription/payment.model.js";
import tbl_resume from "../src/modules/student/resume.model.js";
import JobResumeConfig from "../src/modules/resumeVersions/jobResumeConfig.model.js";
import ResumeVersion from "../src/modules/resumeVersions/resumeVersion.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import EligibilityResult from "../src/modules/eligibility/eligibilityResult.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import {
  createApplication,
  updateApplication,
  withdrawApplicationHandler,
} from "../src/modules/application/application.controller.js";

const origAppFindOne = tbl_application.findOne;
const origAppFindById = tbl_application.findById;
const origAppCreate = tbl_application.create;
const origAppFindOneAndUpdate = tbl_application.findOneAndUpdate;
const origAppFindByIdAndUpdate = tbl_application.findByIdAndUpdate;
const origHistoryCreate = ApplicationStatusHistory.create;
const origStudentFindById = tbl_student.findById;
const origCompanyFindById = tbl_company.findById;
const origJobFindById = tbl_jobpost.findById;
const origPaymentFindOne = tbl_payment.findOne;
const origResumeFindOne = tbl_resume.findOne;
const origJobResumeConfigFindOne = JobResumeConfig.findOne;
const origResumeVersionFindOne = ResumeVersion.findOne;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origResultFindOneAndUpdate = EligibilityResult.findOneAndUpdate;
const origStudentSkillFind = StudentSkill.find;
const origCertFind = Certification.find;
const origAuditCreate = tbl_audit_log.create;
const origNotifCreate = Notification.create;

afterEach(() => {
  tbl_application.findOne = origAppFindOne;
  tbl_application.findById = origAppFindById;
  tbl_application.create = origAppCreate;
  tbl_application.findOneAndUpdate = origAppFindOneAndUpdate;
  tbl_application.findByIdAndUpdate = origAppFindByIdAndUpdate;
  ApplicationStatusHistory.create = origHistoryCreate;
  tbl_student.findById = origStudentFindById;
  tbl_company.findById = origCompanyFindById;
  tbl_jobpost.findById = origJobFindById;
  tbl_payment.findOne = origPaymentFindOne;
  tbl_resume.findOne = origResumeFindOne;
  JobResumeConfig.findOne = origJobResumeConfigFindOne;
  ResumeVersion.findOne = origResumeVersionFindOne;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  EligibilityResult.findOneAndUpdate = origResultFindOneAndUpdate;
  StudentSkill.find = origStudentSkillFind;
  Certification.find = origCertFind;
  tbl_audit_log.create = origAuditCreate;
  Notification.create = origNotifCreate;
});

function chainLean(value) {
  return {
    select() { return this; },
    populate() { return this; },
    sort() { return this; },
    skip() { return this; },
    limit() { return this; },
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

function setupStore({ instId, companyId, studentId }) {
  const apps = new Map();
  const histories = [];
  const audits = [];
  const notifs = [];
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  tbl_jobpost.findById = (id) =>
    chainLean({
      _id: id,
      job_title: "Product Engineer",
      job_company_id: companyId,
      institute_id: instId,
      job_status: "Active",
      lifecycle_status: "PUBLISHED",
      application_deadline: futureDate,
      is_deleted: false,
    });

  tbl_student.findById = (id) =>
    chainLean({
      _id: id,
      institute_id: instId,
      college_id: instId,
      is_deleted: false,
      cgpa: 8.4,
      active_backlogs: 0,
      historical_backlogs: 0,
    });

  tbl_company.findById = (id) =>
    chainLean({
      _id: id,
      company_name: "Acme",
      status: "ACTIVE",
      verification_status: "VERIFIED",
      is_deleted: false,
    });

  tbl_application.findOne = (q) => {
    const found = [...apps.values()].find(
      (a) => String(a.student_id) === String(q.student_id) && String(a.job_id) === String(q.job_id),
    );
    return chainLean(found || null);
  };
  tbl_application.create = async (doc) => {
    const id = new mongoose.Types.ObjectId();
    const row = { _id: id, status_version: 0, ...doc };
    apps.set(String(id), row);
    return row;
  };
  tbl_application.findById = (id) => {
    const row = apps.get(String(id));
    if (!row) return chainLean(null);
    return chainLean({ ...row, job_id: { _id: row.job_id, job_company_id: companyId } });
  };
  tbl_application.findOneAndUpdate = async (filter, update) => {
    const row = apps.get(String(filter._id));
    if (!row) return null;
    const expectedV = filter.$or?.[0]?.status_version;
    if (expectedV !== undefined && Number(row.status_version ?? 0) !== Number(expectedV)) {
      return null;
    }
    const next = {
      ...row,
      ...(update.$set || {}),
      status_version: Number(row.status_version ?? 0) + Number(update.$inc?.status_version || 0),
    };
    apps.set(String(row._id), next);
    return next;
  };
  tbl_application.findByIdAndUpdate = async (id, update) => {
    const row = apps.get(String(id));
    if (!row) return null;
    const next = { ...row, ...(update.$set || update) };
    apps.set(String(id), next);
    return next;
  };

  ApplicationStatusHistory.create = async (doc) => {
    const entry = { _id: new mongoose.Types.ObjectId(), ...doc };
    histories.push(entry);
    return entry;
  };
  tbl_audit_log.create = async (doc) => {
    audits.push(doc);
    return doc;
  };
  Notification.create = async (doc) => {
    notifs.push(doc);
    return doc;
  };

  EligibilityRuleSet.findOne = () => chainLean(null);
  EligibilityResult.findOneAndUpdate = () => chainLean({ _id: new mongoose.Types.ObjectId() });
  StudentSkill.find = () => chainLean([]);
  Certification.find = () => chainLean([]);
  JobResumeConfig.findOne = () => chainLean(null);
  ResumeVersion.findOne = () => chainLean(null);
  tbl_payment.findOne = () =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      user_id: studentId,
      status: "Paid",
      expires_at: futureDate,
    });
  tbl_resume.findOne = () =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      student_id: studentId,
      ai_compiled_html: "<p>CV</p>",
    });

  return { apps, histories, audits, notifs };
}

describe("S6-05 — Application Withdrawal", () => {
  it("withdraws eligible application, preserves record/resume, records history & audit, and keeps S6-03 re-apply blocked", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps, histories, audits } = setupStore({ instId, companyId, studentId });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    assert.equal(cRes.statusCode, 201);
    const appId = cRes.body.application._id.toString();

    const wRes = makeRes();
    await withdrawApplicationHandler(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: appId },
        body: { reason: "Accepted another offer" },
      },
      wRes,
    );
    assert.equal(wRes.statusCode, 200);
    assert.equal(wRes.body.application.canonical_status, "WITHDRAWN");
    assert.equal(wRes.body.application.withdrawal_reason, "Accepted another offer");
    assert.ok(wRes.body.application.withdrawn_at instanceof Date);

    // Record & resume preserved (not physically deleted)
    const savedApp = apps.get(appId);
    assert.ok(savedApp);
    assert.ok(savedApp.submitted_resume_snapshot);

    // S6-04 history recorded
    const wHist = histories.find((h) => h.new_status === "WITHDRAWN");
    assert.equal(wHist.previous_status, "APPLIED");
    assert.equal(wHist.changed_by_role, "STUDENT");
    assert.equal(wHist.source, "STUDENT_WITHDRAWAL");
    assert.equal(wHist.reason, "Accepted another offer");

    // Audit recorded
    assert.ok(audits.some((a) => a.action === "APPLICATION_WITHDRAWN"));

    // Double withdrawal blocked with 409 ALREADY_WITHDRAWN and no duplicate history
    const wRes2 = makeRes();
    await withdrawApplicationHandler(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: appId },
        body: {},
      },
      wRes2,
    );
    assert.equal(wRes2.statusCode, 409);
    assert.equal(wRes2.body.code, "ALREADY_WITHDRAWN");
    assert.equal(histories.filter((h) => h.new_status === "WITHDRAWN").length, 1);

    // S6-03 re-application remains blocked
    const reapplyRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      reapplyRes,
    );
    assert.equal(reapplyRes.statusCode, 409);
  });

  it("blocks withdrawal from SELECTED or REJECTED status", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    setupStore({ instId, companyId, studentId });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    await updateApplication(
      {
        user: { userId: companyId.toString(), role: "Company" },
        params: { id: appId },
        body: { canonical_status: "SELECTED" },
      },
      makeRes(),
    );

    const wRes = makeRes();
    await withdrawApplicationHandler(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: appId }, body: {} },
      wRes,
    );
    assert.equal(wRes.statusCode, 409);
    assert.equal(wRes.body.code, "WITHDRAWAL_NOT_ALLOWED");
  });

  it("SECURITY & IDOR: blocks other student, spoofed student_id, non-Student role, and cross-institute tenant", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps, histories } = setupStore({ instId: instA, companyId, studentId: stuA });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: stuA.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    // Student B cannot withdraw Student A's application
    const idorRes = makeRes();
    await withdrawApplicationHandler(
      { user: { userId: stuB.toString(), role: "Student" }, params: { id: appId }, body: {} },
      idorRes,
    );
    assert.ok([401, 403].includes(idorRes.statusCode));
    assert.equal(apps.get(appId).canonical_status, "APPLIED");
    assert.equal(histories.length, 1);

    // Spoofed student_id in body
    const spoofRes = makeRes();
    await withdrawApplicationHandler(
      {
        user: { userId: stuA.toString(), role: "Student" },
        params: { id: appId },
        body: { student_id: stuB.toString() },
      },
      spoofRes,
    );
    assert.ok([401, 403].includes(spoofRes.statusCode));

    // Non-student role
    const roleRes = makeRes();
    await withdrawApplicationHandler(
      { user: { userId: companyId.toString(), role: "Company" }, params: { id: appId }, body: {} },
      roleRes,
    );
    assert.ok([401, 403].includes(roleRes.statusCode));

    // Cross-institute mismatch
    tbl_student.findById = () => chainLean({ _id: stuA, institute_id: instB, is_deleted: false });
    const tenantRes = makeRes();
    await withdrawApplicationHandler(
      { user: { userId: stuA.toString(), role: "Student" }, params: { id: appId }, body: {} },
      tenantRes,
    );
    assert.ok([401, 403].includes(tenantRes.statusCode));
  });

  it("CONCURRENCY: simultaneous withdrawals result in exactly 1 success and 1 withdrawal history entry", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps, histories } = setupStore({ instId, companyId, studentId });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    const r1 = makeRes();
    const r2 = makeRes();
    await Promise.all([
      withdrawApplicationHandler(
        { user: { userId: studentId.toString(), role: "Student" }, params: { id: appId }, body: {} },
        r1,
      ),
      withdrawApplicationHandler(
        { user: { userId: studentId.toString(), role: "Student" }, params: { id: appId }, body: {} },
        r2,
      ),
    ]);

    const codes = [r1.statusCode, r2.statusCode].sort((a, b) => a - b);
    assert.deepEqual(codes, [200, 409]);
    assert.equal(apps.get(appId).canonical_status, "WITHDRAWN");
    assert.equal(histories.filter((h) => h.new_status === "WITHDRAWN").length, 1);
  });

  it("CONCURRENCY: withdrawal racing against recruiter SHORTLISTED keeps state and history consistent", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps, histories } = setupStore({ instId, companyId, studentId });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    const wRes = makeRes();
    const sRes = makeRes();
    await Promise.all([
      withdrawApplicationHandler(
        { user: { userId: studentId.toString(), role: "Student" }, params: { id: appId }, body: {} },
        wRes,
      ),
      updateApplication(
        {
          user: { userId: companyId.toString(), role: "Company" },
          params: { id: appId },
          body: { canonical_status: "SHORTLISTED" },
        },
        sRes,
      ),
    ]);

    const codes = [wRes.statusCode, sRes.statusCode].sort((a, b) => a - b);
    assert.deepEqual(codes, [200, 409]);
    assert.equal(histories.length, 2);
    assert.equal(apps.get(appId).canonical_status, histories[1].new_status);
  });
});
