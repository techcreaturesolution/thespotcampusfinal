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
  bulkUpdateApplicationStatusHandler,
  createApplication,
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

function setupEnv({ instId, companyA, companyB }) {
  const apps = new Map();
  const histories = [];
  const audits = [];
  const notifs = [];
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const jobCompanyMap = new Map();

  tbl_jobpost.findById = (id) =>
    chainLean({
      _id: id,
      job_title: "Full Stack Engineer",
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
      cgpa: 8.5,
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
    return chainLean({
      ...row,
      job_id: {
        _id: row.job_id,
        job_title: "Full Stack Engineer",
        job_company_id: jobCompanyMap.get(String(row.job_id)) || companyA,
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

  EligibilityRuleSet.findOne = () => chainLean(null);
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

describe("S6-07 — Bulk Status Updates", () => {
  it("handles partial success accurately (2 updated, 1 already in target, 2 failed), deduplicates IDs, preserves resume, logs audit & notifications", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const jobA = new mongoose.Types.ObjectId();
    const jobB = new mongoose.Types.ObjectId();
    const { apps, histories, audits, notifs, jobCompanyMap } = setupEnv({ instId, companyA, companyB });
    jobCompanyMap.set(String(jobA), companyA);
    jobCompanyMap.set(String(jobB), companyB);

    const makeApp = async (jobId) => {
      const stu = new mongoose.Types.ObjectId();
      const res = makeRes();
      await createApplication(
        { user: { userId: stu.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
        res,
      );
      return { appId: res.body.application._id.toString(), stu };
    };

    const a1 = await makeApp(jobA);
    const a2 = await makeApp(jobA);
    const a3Already = await makeApp(jobA);
    const a4Withdrawn = await makeApp(jobA);
    const a5OtherCompany = await makeApp(jobB);

    const origSnapA1 = apps.get(a1.appId).submitted_resume_snapshot;

    // Move a3Already -> UNDER_REVIEW first
    await bulkUpdateApplicationStatusHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        body: { applicationIds: [a3Already.appId], status: "UNDER_REVIEW" },
      },
      makeRes(),
    );
    // Withdraw a4Withdrawn
    await withdrawApplicationHandler(
      { user: { userId: a4Withdrawn.stu.toString(), role: "Student" }, params: { id: a4Withdrawn.appId }, body: {} },
      makeRes(),
    );

    const notifsBefore = notifs.length;
    const bulkRes = makeRes();
    await bulkUpdateApplicationStatusHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        body: {
          applicationIds: [
            a1.appId,
            a1.appId, // duplicate ID
            a2.appId,
            a3Already.appId,
            a4Withdrawn.appId,
            a5OtherCompany.appId,
          ],
          status: "UNDER_REVIEW",
          reason: "Initial review batch",
        },
      },
      bulkRes,
    );

    assert.equal(bulkRes.statusCode, 200);
    assert.equal(bulkRes.body.success, true);
    assert.equal(bulkRes.body.updatedCount, 2);
    assert.equal(bulkRes.body.alreadyInTargetStatusCount, 1);
    assert.equal(bulkRes.body.failedCount, 2);
    assert.deepEqual(bulkRes.body.updated, [a1.appId, a2.appId]);
    assert.deepEqual(bulkRes.body.alreadyInTargetStatus, [a3Already.appId]);

    // Resume preserved
    assert.deepEqual(apps.get(a1.appId).submitted_resume_snapshot, origSnapA1);

    // S6-04 history recorded with BULK_STATUS_UPDATE source & server actor
    const a1Hist = histories.filter((h) => String(h.application_id) === a1.appId);
    assert.equal(a1Hist.length, 2);
    assert.equal(a1Hist[1].source, "BULK_STATUS_UPDATE");
    assert.equal(a1Hist[1].reason, "Initial review batch");
    assert.equal(a1Hist[1].changed_by_role, "COMPANY");

    // Notifications ONLY for the 2 real updates (not already-in-target or failed)
    assert.equal(notifs.length - notifsBefore, 2);

    // Grouped bulk audit record
    assert.ok(
      audits.some(
        (a) =>
          a.action === "APPLICATION_BULK_STATUS_UPDATED" &&
          a.new_values?.updatedCount === 2 &&
          a.new_values?.bulkOperationId,
      ),
    );

    // Company B application untouched
    assert.equal(apps.get(a5OtherCompany.appId).canonical_status, "APPLIED");
  });

  it("validates empty list, unsupported status (WITHDRAWN/BOGUS), Student role, and spoofed studentId", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    setupEnv({ instId, companyA, companyB });

    const rEmpty = makeRes();
    await bulkUpdateApplicationStatusHandler(
      { user: { userId: companyA.toString(), role: "Company" }, body: { applicationIds: [], status: "SHORTLISTED" } },
      rEmpty,
    );
    assert.equal(rEmpty.statusCode, 400);

    const rWithdrawn = makeRes();
    await bulkUpdateApplicationStatusHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        body: { applicationIds: [new mongoose.Types.ObjectId().toString()], status: "WITHDRAWN" },
      },
      rWithdrawn,
    );
    assert.equal(rWithdrawn.statusCode, 400);

    const rStu = makeRes();
    await bulkUpdateApplicationStatusHandler(
      {
        user: { userId: new mongoose.Types.ObjectId().toString(), role: "Student" },
        body: { applicationIds: [new mongoose.Types.ObjectId().toString()], status: "SHORTLISTED" },
      },
      rStu,
    );
    assert.ok([401, 403].includes(rStu.statusCode));

    const rSpoof = makeRes();
    await bulkUpdateApplicationStatusHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        body: {
          applicationIds: [new mongoose.Types.ObjectId().toString()],
          status: "SHORTLISTED",
          studentId: new mongoose.Types.ObjectId().toString(),
        },
      },
      rSpoof,
    );
    assert.ok([401, 403].includes(rSpoof.statusCode));
  });

  it("reports success: false when all items fail (missing/invalid IDs)", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    setupEnv({ instId, companyA, companyB });

    const rFail = makeRes();
    await bulkUpdateApplicationStatusHandler(
      {
        user: { userId: companyA.toString(), role: "Company" },
        body: {
          applicationIds: ["not-an-id", new mongoose.Types.ObjectId().toString()],
          status: "REJECTED",
        },
      },
      rFail,
    );
    assert.equal(rFail.statusCode, 200);
    assert.equal(rFail.body.success, false);
    assert.equal(rFail.body.updatedCount, 0);
    assert.equal(rFail.body.failedCount, 2);
  });

  it("CONCURRENCY: overlapping concurrent bulk updates (SHORTLISTED vs REJECTED) leave consistent state and history", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const jobA = new mongoose.Types.ObjectId();
    const stu = new mongoose.Types.ObjectId();
    const { apps, histories } = setupEnv({ instId, companyA, companyB });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: stu.toString(), role: "Student" }, params: { id: jobA.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    const r1 = makeRes();
    const r2 = makeRes();
    await Promise.all([
      bulkUpdateApplicationStatusHandler(
        {
          user: { userId: companyA.toString(), role: "Company" },
          body: { applicationIds: [appId], status: "SHORTLISTED" },
        },
        r1,
      ),
      bulkUpdateApplicationStatusHandler(
        {
          user: { userId: companyA.toString(), role: "Company" },
          body: { applicationIds: [appId], status: "REJECTED" },
        },
        r2,
      ),
    ]);

    const totalUpdated = (r1.body.updatedCount || 0) + (r2.body.updatedCount || 0);
    const totalFailed = (r1.body.failedCount || 0) + (r2.body.failedCount || 0);
    assert.equal(totalUpdated, 1);
    assert.equal(totalFailed, 1);

    const appHist = histories.filter((h) => String(h.application_id) === appId);
    assert.equal(appHist.length, 2);
    assert.equal(apps.get(appId).canonical_status, appHist[1].new_status);
  });
});
