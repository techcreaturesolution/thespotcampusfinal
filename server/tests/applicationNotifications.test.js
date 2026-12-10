import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Notification, { NotificationPreference } from "../src/modules/notifications/notification.model.js";
import {
  dispatchApplicationNotification,
  getUnreadNotificationCount,
  markNotificationRead,
} from "../src/modules/notifications/notification.service.js";
import { renderDriveNotificationTemplate } from "../src/modules/notifications/notification.templates.js";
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
import {
  bulkUpdateApplicationStatusHandler,
  createApplication,
  shortlistApplicationHandler,
  updateApplication,
  withdrawApplicationHandler,
} from "../src/modules/application/application.controller.js";
import { NotFoundError } from "../src/errors/customErrors.js";

const origNotifFindOneAndUpdate = Notification.findOneAndUpdate;
const origNotifFindOne = Notification.findOne;
const origNotifCount = Notification.countDocuments;
const origPrefFind = NotificationPreference.find;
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

afterEach(() => {
  Notification.findOneAndUpdate = origNotifFindOneAndUpdate;
  Notification.findOne = origNotifFindOne;
  Notification.countDocuments = origNotifCount;
  NotificationPreference.find = origPrefFind;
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

function setupNotifEnv({ instId, companyId }) {
  const apps = new Map();
  const notifs = [];
  const notifKeys = new Set();
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  NotificationPreference.find = () => chainLean([]);
  Notification.findOne = () => chainLean(null);
  Notification.findOneAndUpdate = async (filter, update) => {
    const key = `${filter.institute_id}:${filter.idempotency_key}`;
    if (notifKeys.has(key)) {
      const err = new Error("Duplicate idempotency_key");
      err.code = 11000;
      throw err;
    }
    notifKeys.add(key);
    const doc = { _id: new mongoose.Types.ObjectId(), ...(update.$setOnInsert || {}) };
    notifs.push(doc);
    return doc;
  };

  tbl_jobpost.findById = (id) =>
    chainLean({
      _id: id,
      job_title: "Software Engineer",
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
      cgpa: 8.5,
      active_backlogs: 0,
      historical_backlogs: 0,
    });

  tbl_company.findById = () =>
    chainLean({
      _id: companyId,
      company_name: "Acme Tech",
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
        job_title: "Software Engineer",
        job_company_id: companyId,
        institute_id: instId,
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

  ApplicationStatusHistory.create = async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc });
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

  return { apps, notifs };
}

describe("S6-10 — Application Notifications", () => {
  it("dispatches submission, shortlist, withdrawal, and bulk notifications without duplicating no-ops or failed ops", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const stu1 = new mongoose.Types.ObjectId();
    const stu2 = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { notifs } = setupNotifEnv({ instId, companyId });

    // 1. Submit app 1 -> Student APPLICATION_SUBMITTED + Company APPLICATION_NEW_RECEIVED
    const c1 = makeRes();
    await createApplication(
      { user: { userId: stu1.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      c1,
    );
    const app1Id = c1.body.application._id.toString();
    assert.ok(notifs.some((n) => n.event_type === "APPLICATION_SUBMITTED" && String(n.recipient_id) === stu1.toString()));
    assert.ok(notifs.some((n) => n.event_type === "APPLICATION_NEW_RECEIVED" && String(n.recipient_id) === companyId.toString()));

    // 2. Shortlist app 1 -> Student APPLICATION_SHORTLISTED (repeat no-op does not duplicate)
    await shortlistApplicationHandler(
      { user: { userId: companyId.toString(), role: "Company" }, params: { id: app1Id }, body: {} },
      makeRes(),
    );
    await shortlistApplicationHandler(
      { user: { userId: companyId.toString(), role: "Company" }, params: { id: app1Id }, body: {} },
      makeRes(),
    );
    assert.equal(notifs.filter((n) => n.event_type === "APPLICATION_SHORTLISTED").length, 1);

    // 3. Submit app 2 and withdraw -> Student & Company APPLICATION_WITHDRAWN
    const c2 = makeRes();
    await createApplication(
      { user: { userId: stu2.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      c2,
    );
    const app2Id = c2.body.application._id.toString();
    await withdrawApplicationHandler(
      { user: { userId: stu2.toString(), role: "Student" }, params: { id: app2Id }, body: {} },
      makeRes(),
    );
    assert.equal(notifs.filter((n) => n.event_type === "APPLICATION_WITHDRAWN").length, 2);

    // 4. Bulk status update: [app1Id (eligible -> SELECTED), app2Id (withdrawn -> FAILED), missingId (FAILED)]
    const beforeBulk = notifs.length;
    await bulkUpdateApplicationStatusHandler(
      {
        user: { userId: companyId.toString(), role: "Company" },
        body: {
          applicationIds: [app1Id, app2Id, new mongoose.Types.ObjectId().toString()],
          status: "SELECTED",
        },
      },
      makeRes(),
    );
    assert.equal(notifs.length - beforeBulk, 1);
    assert.equal(notifs[notifs.length - 1].event_type, "APPLICATION_SELECTED");
  });

  it("respects NotificationPreference, prevents idempotency duplicates, and escapes HTML XSS", async () => {
    const instId = new mongoose.Types.ObjectId();
    const appId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const { notifs } = setupNotifEnv({ instId, companyId: new mongoose.Types.ObjectId() });

    // Disable in-app for non-mandatory event
    NotificationPreference.find = () =>
      chainLean([{ user_id: stuId, in_app_enabled: false, email_enabled: false }]);

    const suppressed = await dispatchApplicationNotification({
      instituteId: instId.toString(),
      applicationId: appId.toString(),
      eventType: "APPLICATION_STATUS_CHANGED",
      recipients: [{ userId: stuId.toString(), role: "Student", email: "s@test.com" }],
      context: { jobTitle: "Eng", newStatus: "UNDER_REVIEW" },
      idempotencySuffix: "pref-1",
    });
    assert.equal(suppressed.dispatched, 0);

    // Mandatory event (APPLICATION_SELECTED) still delivers in-app
    const mandatory = await dispatchApplicationNotification({
      instituteId: instId.toString(),
      applicationId: appId.toString(),
      eventType: "APPLICATION_SELECTED",
      recipients: [{ userId: stuId.toString(), role: "Student" }],
      context: { jobTitle: "Eng" },
      idempotencySuffix: "mand-1",
    });
    assert.equal(mandatory.dispatched, 1);

    // Duplicate idempotency key deduplicates
    const dup = await dispatchApplicationNotification({
      instituteId: instId.toString(),
      applicationId: appId.toString(),
      eventType: "APPLICATION_SELECTED",
      recipients: [{ userId: stuId.toString(), role: "Student" }],
      context: { jobTitle: "Eng" },
      idempotencySuffix: "mand-1",
    });
    assert.equal(dup.deduplicated, 1);
    assert.equal(notifs.length, 1);

    // XSS escaping in HTML template
    const rendered = renderDriveNotificationTemplate("APPLICATION_SHORTLISTED", {
      jobTitle: "<script>alert(1)</script>",
      companyName: "<img src=x onerror=alert(1)>",
    });
    assert.ok(!rendered.html.includes("<script>"));
    assert.ok(rendered.html.includes("&lt;script&gt;"));
  });

  it("enforces IDOR & tenant isolation on markNotificationRead and getUnreadNotificationCount", async () => {
    const instA = new mongoose.Types.ObjectId();
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const notifId = new mongoose.Types.ObjectId();

    tbl_student.findById = (id) =>
      chainLean({ _id: id, institute_id: instA });

    Notification.findOneAndUpdate = (filter) => {
      if (String(filter.recipient_id) === String(stuA) && String(filter._id) === String(notifId)) {
        return chainLean({ _id: notifId, recipient_id: stuA, is_read: true });
      }
      return chainLean(null);
    };
    Notification.countDocuments = async () => 3;

    // Student B cannot mark Student A's notification as read
    await assert.rejects(
      () => markNotificationRead(notifId.toString(), { userId: stuB.toString(), role: "Student" }),
      NotFoundError,
    );

    const ok = await markNotificationRead(notifId.toString(), { userId: stuA.toString(), role: "Student" });
    assert.equal(ok.is_read, true);

    const unread = await getUnreadNotificationCount({ userId: stuA.toString(), role: "Student" });
    assert.equal(unread.unread_count, 3);
  });

  it("CONCURRENCY: racing SHORTLISTED vs REJECTED dispatches only one notification for the winning transition", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { notifs } = setupNotifEnv({ instId, companyId });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: stuId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();
    const countBefore = notifs.length;

    const r1 = makeRes();
    const r2 = makeRes();
    await Promise.all([
      shortlistApplicationHandler(
        { user: { userId: companyId.toString(), role: "Company" }, params: { id: appId }, body: {} },
        r1,
      ),
      updateApplication(
        {
          user: { userId: companyId.toString(), role: "Company" },
          params: { id: appId },
          body: { canonical_status: "REJECTED" },
        },
        r2,
      ),
    ]);

    assert.deepEqual([r1.statusCode, r2.statusCode].sort((a, b) => a - b), [200, 409]);
    assert.equal(notifs.length - countBefore, 1);
  });
});
