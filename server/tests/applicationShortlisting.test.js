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
  bulkShortlistApplicationsHandler,
  createApplication,
  shortlistApplicationHandler,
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

function setupShortlistEnv({ instId, companyA, companyB, minCgpa = 7.0, studentCgpa = 8.5 }) {
  const apps = new Map();
  const histories = [];
  const audits = [];
  const notifs = [];
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const jobCompanyMap = new Map();

  tbl_jobpost.findById = (id) =>
    chainLean({
      _id: id,
      job_title: "Software Engineer",
      job_company_id: jobCompanyMap.get(String(id)) || companyA,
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
      cgpa: studentCgpa,
      active_backlogs: 0,
      historical_backlogs: 0,
    });

  tbl_company.findById = (id) =>
    chainLean({
      _id: id,
      company_name: String(id) === String(companyB) ? "Company B" : "Company A",
      status: "ACTIVE",
      verification_status: "VERIFIED",
      is_deleted: false,
    });

  tbl_application.findOne = () => chainLean(null);
  tbl_application.create = async (doc) => {
    const id = new mongoose.Types.ObjectId();
    const row = { _id: id, status_version: 0, ...doc };
    apps.set(String(id), row);
    return row;
  };
  tbl_application.findById = (id) => {
    const row = apps.get(String(id));
    if (!row) return chainLean(null);
    const compId = jobCompanyMap.get(String(row.job_id)) || companyA;
    return chainLean({
      ...row,
      job_id: {
        _id: row.job_id,
        job_title: "Software Engineer",
        job_company_id: compId,
        institute_id: instId,
        lifecycle_status: "PUBLISHED",
      },
    });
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

  EligibilityRuleSet.findOne = (q) =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      job_id: q.job_id,
      institute_id: instId,
      active: true,
      ruleSetVersion: 1,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [{ rule_id: "r1", rule_type: "CGPA", operator: "GTE", value: minCgpa }],
        groups: [],
      },
    });
  EligibilityResult.findOneAndUpdate = () => chainLean({ _id: new mongoose.Types.ObjectId() });
  StudentSkill.find = () => chainLean([]);
  Certification.find = () => chainLean([]);
  JobResumeConfig.findOne = () => chainLean(null);
  ResumeVersion.findOne = () => chainLean(null);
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

  return { apps, histories, audits, notifs, jobCompanyMap };
}

describe("S6-06 — Application Shortlisting", () => {
  it("shortlists eligible application, preserves resume, creates history/audit/notification, and handles no-op idempotently", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps, histories, audits, notifs } = setupShortlistEnv({ instId, companyA, companyB });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();
    const originalResumeSnap = apps.get(appId).submitted_resume_snapshot;

    const sRes = makeRes();
    await shortlistApplicationHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        params: { id: appId },
        body: { reason: "Passed technical screening" },
      },
      sRes,
    );
    assert.equal(sRes.statusCode, 200);
    assert.equal(sRes.body.application.canonical_status, "SHORTLISTED");
    assert.deepEqual(sRes.body.application.submitted_resume_snapshot, originalResumeSnap);

    const sHist = histories.find((h) => h.new_status === "SHORTLISTED");
    assert.equal(sHist.previous_status, "APPLIED");
    assert.equal(sHist.source, "SHORTLISTING");
    assert.equal(sHist.reason, "Passed technical screening");
    assert.ok(audits.some((a) => a.action === "APPLICATION_SHORTLISTED"));
    assert.equal(notifs.filter((n) => n.event_type === "APPLICATION_SHORTLISTED").length, 1);

    // No-op repeat shortlist does not duplicate history or notification
    const sRes2 = makeRes();
    await shortlistApplicationHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        params: { id: appId },
        body: {},
      },
      sRes2,
    );
    assert.equal(sRes2.statusCode, 200);
    assert.equal(sRes2.body.alreadyShortlisted, true);
    assert.equal(histories.filter((h) => h.new_status === "SHORTLISTED").length, 1);
    assert.equal(notifs.filter((n) => n.event_type === "APPLICATION_SHORTLISTED").length, 1);
  });

  it("blocks shortlisting withdrawn, rejected, and ineligible applications", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const stu1 = new mongoose.Types.ObjectId();
    const stu2 = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps, notifs } = setupShortlistEnv({ instId, companyA, companyB, minCgpa: 7.0, studentCgpa: 8.5 });

    const c1 = makeRes();
    await createApplication(
      { user: { userId: stu1.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      c1,
    );
    const app1Id = c1.body.application._id.toString();

    await withdrawApplicationHandler(
      { user: { userId: stu1.toString(), role: "Student" }, params: { id: app1Id }, body: {} },
      makeRes(),
    );

    const wShortlist = makeRes();
    await shortlistApplicationHandler(
      { user: { userId: companyA.toString(), role: "Company" }, params: { id: app1Id }, body: {} },
      wShortlist,
    );
    assert.equal(wShortlist.statusCode, 409);
    assert.equal(wShortlist.body.code, "INVALID_STATUS");

    // Ineligible revalidation check
    const c2 = makeRes();
    await createApplication(
      { user: { userId: stu2.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      c2,
    );
    const app2Id = c2.body.application._id.toString();

    // Student CGPA drops below threshold before shortlisting
    tbl_student.findById = (id) =>
      chainLean({ _id: id, institute_id: instId, college_id: instId, is_deleted: false, cgpa: 5.0, active_backlogs: 0, historical_backlogs: 0 });
    const eligRes = makeRes();
    await shortlistApplicationHandler(
      { user: { userId: companyA.toString(), role: "Company" }, params: { id: app2Id }, body: {} },
      eligRes,
    );
    assert.equal(eligRes.statusCode, 409);
    assert.equal(eligRes.body.code, "ELIGIBILITY_NOT_MET");
    assert.equal(apps.get(app2Id).canonical_status, "APPLIED");
    assert.equal(notifs.length, 0);
  });

  it("SECURITY & IDOR: blocks Student, Company B, cross-institute College, and forged companyId", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps } = setupShortlistEnv({ instId: instA, companyA, companyB });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    // Student blocked
    const stuRes = makeRes();
    await shortlistApplicationHandler(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: appId }, body: {} },
      stuRes,
    );
    assert.ok([401, 403].includes(stuRes.statusCode));

    // Company B blocked
    const compBRes = makeRes();
    await shortlistApplicationHandler(
      { user: { userId: companyB.toString(), role: "Company" }, params: { id: appId }, body: {} },
      compBRes,
    );
    assert.ok([401, 403].includes(compBRes.statusCode));

    // Cross-institute College B blocked
    const colBRes = makeRes();
    await shortlistApplicationHandler(
      { user: { userId: instB.toString(), role: "College" }, params: { id: appId }, body: {} },
      colBRes,
    );
    assert.ok([401, 403].includes(colBRes.statusCode));

    // Forged companyId blocked
    const forgedRes = makeRes();
    await shortlistApplicationHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        params: { id: appId },
        body: { companyId: companyB.toString() },
      },
      forgedRes,
    );
    assert.ok([401, 403].includes(forgedRes.statusCode));
    assert.equal(apps.get(appId).canonical_status, "APPLIED");
  });

  it("BULK SHORTLIST: validates each application individually, handles mixed/duplicate IDs, and blocks unauthorized items", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const stu1 = new mongoose.Types.ObjectId();
    const stu2 = new mongoose.Types.ObjectId();
    const stu3 = new mongoose.Types.ObjectId();
    const jobA = new mongoose.Types.ObjectId();
    const jobB = new mongoose.Types.ObjectId();
    const { apps, jobCompanyMap } = setupShortlistEnv({ instId, companyA, companyB });
    jobCompanyMap.set(String(jobA), companyA);
    jobCompanyMap.set(String(jobB), companyB);

    const r1 = makeRes();
    await createApplication(
      { user: { userId: stu1.toString(), role: "Student" }, params: { id: jobA.toString() }, body: {} },
      r1,
    );
    const appA1 = r1.body.application._id.toString();

    const r2 = makeRes();
    await createApplication(
      { user: { userId: stu2.toString(), role: "Student" }, params: { id: jobA.toString() }, body: {} },
      r2,
    );
    const appA2Withdrawn = r2.body.application._id.toString();
    await withdrawApplicationHandler(
      { user: { userId: stu2.toString(), role: "Student" }, params: { id: appA2Withdrawn }, body: {} },
      makeRes(),
    );

    const r3 = makeRes();
    await createApplication(
      { user: { userId: stu3.toString(), role: "Student" }, params: { id: jobB.toString() }, body: {} },
      r3,
    );
    const appB = r3.body.application._id.toString();

    const bulkRes = makeRes();
    await bulkShortlistApplicationsHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        body: {
          applicationIds: [appA1, appA1, appA2Withdrawn, appB],
          reason: "Bulk round 1",
        },
      },
      bulkRes,
    );

    assert.equal(bulkRes.statusCode, 200);
    assert.equal(bulkRes.body.shortlisted, 1);
    assert.equal(bulkRes.body.failed, 2);
    assert.equal(apps.get(appA1).canonical_status, "SHORTLISTED");
    assert.equal(apps.get(appA2Withdrawn).canonical_status, "WITHDRAWN");
    assert.equal(apps.get(appB).canonical_status, "APPLIED");
  });

  it("CONCURRENCY: simultaneous shortlists and shortlist vs withdraw race keep history and notifications consistent", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const stu1 = new mongoose.Types.ObjectId();
    const stu2 = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps, histories, notifs } = setupShortlistEnv({ instId, companyA, companyB });

    const c1 = makeRes();
    await createApplication(
      { user: { userId: stu1.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      c1,
    );
    const app1Id = c1.body.application._id.toString();

    const s1 = makeRes();
    const s2 = makeRes();
    await Promise.all([
      shortlistApplicationHandler(
        { user: { userId: companyA.toString(), role: "Company" }, params: { id: app1Id }, body: {} },
        s1,
      ),
      shortlistApplicationHandler(
        { user: { userId: companyA.toString(), role: "Company" }, params: { id: app1Id }, body: {} },
        s2,
      ),
    ]);
    assert.deepEqual([s1.statusCode, s2.statusCode].sort((a, b) => a - b), [200, 409]);
    assert.equal(apps.get(app1Id).canonical_status, "SHORTLISTED");
    assert.equal(histories.filter((h) => String(h.application_id) === app1Id && h.new_status === "SHORTLISTED").length, 1);
    assert.equal(notifs.filter((n) => n.event_type === "APPLICATION_SHORTLISTED").length, 1);

    // Race: shortlist vs withdraw on app2
    const c2 = makeRes();
    await createApplication(
      { user: { userId: stu2.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      c2,
    );
    const app2Id = c2.body.application._id.toString();

    const rShort = makeRes();
    const rWithdraw = makeRes();
    await Promise.all([
      shortlistApplicationHandler(
        { user: { userId: companyA.toString(), role: "Company" }, params: { id: app2Id }, body: {} },
        rShort,
      ),
      withdrawApplicationHandler(
        { user: { userId: stu2.toString(), role: "Student" }, params: { id: app2Id }, body: {} },
        rWithdraw,
      ),
    ]);
    assert.deepEqual([rShort.statusCode, rWithdraw.statusCode].sort((a, b) => a - b), [200, 409]);
    const app2Hist = histories.filter((h) => String(h.application_id) === app2Id);
    assert.equal(app2Hist.length, 2);
    assert.equal(apps.get(app2Id).canonical_status, app2Hist[1].new_status);
  });
});
