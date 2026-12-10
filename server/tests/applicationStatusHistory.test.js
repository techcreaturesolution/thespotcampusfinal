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
import {
  createApplication,
  getApplicationStatusHistoryHandler,
  updateApplication,
} from "../src/modules/application/application.controller.js";
import { up as backfillHistoryUp } from "../src/migrations/012_application_status_history_backfill.js";

const origAppFindOne = tbl_application.findOne;
const origAppFindById = tbl_application.findById;
const origAppCreate = tbl_application.create;
const origAppFindOneAndUpdate = tbl_application.findOneAndUpdate;
const origAppFindByIdAndUpdate = tbl_application.findByIdAndUpdate;
const origHistoryCreate = ApplicationStatusHistory.create;
const origHistoryFind = ApplicationStatusHistory.find;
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
  tbl_application.findOne = origAppFindOne;
  tbl_application.findById = origAppFindById;
  tbl_application.create = origAppCreate;
  tbl_application.findOneAndUpdate = origAppFindOneAndUpdate;
  tbl_application.findByIdAndUpdate = origAppFindByIdAndUpdate;
  ApplicationStatusHistory.create = origHistoryCreate;
  ApplicationStatusHistory.find = origHistoryFind;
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

function setupLifecycleStore({ instId, companyId }) {
  const apps = new Map();
  const histories = [];
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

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

  tbl_company.findById = (id) =>
    chainLean({
      _id: id,
      company_name: "Acme Corp",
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
      job_id: { _id: row.job_id, job_company_id: companyId },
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
  ApplicationStatusHistory.find = (filter) =>
    chainLean(
      histories
        .filter((h) => String(h.application_id) === String(filter.application_id))
        .sort((a, b) => new Date(a.changed_at) - new Date(b.changed_at)),
    );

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

  return { apps, histories };
}

describe("S6-04 — Application Status History", () => {
  it("records initial APPLIED history on creation and tracks full lifecycle transitions in order", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { histories } = setupLifecycleStore({ instId, companyId });

    // 1. Create application -> initial APPLIED history
    const createRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      createRes,
    );
    assert.equal(createRes.statusCode, 201);
    const appId = createRes.body.application._id.toString();
    assert.equal(histories.length, 1);
    assert.equal(histories[0].previous_status, null);
    assert.equal(histories[0].new_status, "APPLIED");
    assert.equal(histories[0].changed_by_role, "STUDENT");

    // 2. Lifecycle: UNDER_REVIEW -> SHORTLISTED -> INTERVIEW -> SELECTED (with spoofed changedBy/changedAt ignored)
    const steps = [
      { status: "UNDER_REVIEW", reason: "Initial screen" },
      { status: "SHORTLISTED", reason: "Passed technical screening" },
      { status: "INTERVIEW", reason: "Round 1 scheduled" },
      { status: "SELECTED", reason: "Final offer extended" },
    ];
    for (const step of steps) {
      const uRes = makeRes();
      await updateApplication(
        {
          user: { userId: companyId.toString(), role: "Company" },
          params: { id: appId },
          body: {
            canonical_status: step.status,
            reason: step.reason,
            changedBy: new mongoose.Types.ObjectId().toString(),
            changedAt: "1999-01-01T00:00:00.000Z",
          },
        },
        uRes,
      );
      assert.equal(uRes.statusCode, 200);
    }

    // 3. No-op same-status update (SELECTED -> SELECTED) does NOT add duplicate history
    const noopRes = makeRes();
    await updateApplication(
      {
        user: { userId: companyId.toString(), role: "Company" },
        params: { id: appId },
        body: { canonical_status: "SELECTED" },
      },
      noopRes,
    );
    assert.equal(noopRes.statusCode, 200);
    assert.equal(histories.length, 5);

    // 4. Fetch chronological history as Student
    const histRes = makeRes();
    await getApplicationStatusHistoryHandler(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: appId }, query: {} },
      histRes,
    );
    assert.equal(histRes.statusCode, 200);
    assert.deepEqual(
      histRes.body.history.map((h) => [h.previousStatus, h.newStatus]),
      [
        [null, "APPLIED"],
        ["APPLIED", "UNDER_REVIEW"],
        ["UNDER_REVIEW", "SHORTLISTED"],
        ["SHORTLISTED", "INTERVIEW"],
        ["INTERVIEW", "SELECTED"],
      ],
    );
    assert.equal(histRes.body.history[2].reason, "Passed technical screening");
    assert.equal(histRes.body.history[2].changedByRole, "COMPANY");
    assert.notEqual(new Date(histRes.body.history[2].changedAt).getUTCFullYear(), 1999);
  });

  it("rejects invalid status and invalid transitions (REJECTED -> APPLIED), and supports student withdrawal", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { histories } = setupLifecycleStore({ instId, companyId });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    // Invalid status
    const badStatusRes = makeRes();
    await updateApplication(
      {
        user: { userId: companyId.toString(), role: "Company" },
        params: { id: appId },
        body: { canonical_status: "NON_EXISTENT_STATUS" },
      },
      badStatusRes,
    );
    assert.equal(badStatusRes.statusCode, 400);

    // Reject application
    const rejRes = makeRes();
    await updateApplication(
      {
        user: { userId: companyId.toString(), role: "Company" },
        params: { id: appId },
        body: { canonical_status: "REJECTED", reason: "Criteria mismatch" },
      },
      rejRes,
    );
    assert.equal(rejRes.statusCode, 200);

    // Terminal REJECTED -> APPLIED blocked
    const resetRes = makeRes();
    await updateApplication(
      {
        user: { userId: companyId.toString(), role: "Company" },
        params: { id: appId },
        body: { canonical_status: "APPLIED" },
      },
      resetRes,
    );
    assert.equal(resetRes.statusCode, 409);

    // Student withdrawal on a 2nd application
    const cRes2 = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: new mongoose.Types.ObjectId().toString() },
        body: {},
      },
      cRes2,
    );
    const app2Id = cRes2.body.application._id.toString();
    const wRes = makeRes();
    await updateApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: app2Id },
        body: { canonical_status: "WITHDRAWN", student_reason: "Accepted another offer" },
      },
      wRes,
    );
    assert.equal(wRes.statusCode, 200);
    const withdrawnHist = histories.find((h) => String(h.application_id) === app2Id && h.new_status === "WITHDRAWN");
    assert.equal(withdrawnHist.changed_by_role, "STUDENT");
    assert.equal(withdrawnHist.reason, "Accepted another offer");
  });

  it("CONCURRENCY: simultaneous updates only allow one transition and keep history consistent", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps, histories } = setupLifecycleStore({ instId, companyId });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    const r1 = makeRes();
    const r2 = makeRes();
    await Promise.all([
      updateApplication(
        {
          user: { userId: companyId.toString(), role: "Company" },
          params: { id: appId },
          body: { canonical_status: "SHORTLISTED" },
        },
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

    const codes = [r1.statusCode, r2.statusCode].sort((a, b) => a - b);
    assert.deepEqual(codes, [200, 409]);
    // Only initial APPLIED + 1 winning transition
    assert.equal(histories.length, 2);
    assert.equal(apps.get(appId).canonical_status, histories[1].new_status);
  });

  it("rolls back application status if history creation fails", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const { apps } = setupLifecycleStore({ instId, companyId });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: studentId.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    ApplicationStatusHistory.create = async () => {
      throw new Error("Simulated history DB error");
    };

    const uRes = makeRes();
    await updateApplication(
      {
        user: { userId: companyId.toString(), role: "Company" },
        params: { id: appId },
        body: { canonical_status: "SHORTLISTED" },
      },
      uRes,
    );
    assert.equal(uRes.statusCode, 500);
    assert.equal(apps.get(appId).canonical_status, "APPLIED");
  });

  it("SECURITY & IMMUTABILITY: blocks cross-student history, cross-company access, and schema mutation hooks", async () => {
    const instId = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    setupLifecycleStore({ instId, companyId: companyA });

    const cRes = makeRes();
    await createApplication(
      { user: { userId: stuA.toString(), role: "Student" }, params: { id: jobId.toString() }, body: {} },
      cRes,
    );
    const appId = cRes.body.application._id.toString();

    // Student B cannot view Student A's history
    const otherStuRes = makeRes();
    await getApplicationStatusHistoryHandler(
      { user: { userId: stuB.toString(), role: "Student" }, params: { id: appId }, query: {} },
      otherStuRes,
    );
    assert.ok([401, 403].includes(otherStuRes.statusCode));

    // Student A cannot shortlist themselves
    const stuShortlistRes = makeRes();
    await updateApplication(
      {
        user: { userId: stuA.toString(), role: "Student" },
        params: { id: appId },
        body: { canonical_status: "SHORTLISTED" },
      },
      stuShortlistRes,
    );
    assert.equal(stuShortlistRes.statusCode, 403);

    // Company B cannot view Company A's history
    const otherCompRes = makeRes();
    await getApplicationStatusHistoryHandler(
      { user: { userId: companyB.toString(), role: "Company" }, params: { id: appId }, query: {} },
      otherCompRes,
    );
    assert.ok([401, 403].includes(otherCompRes.statusCode));

    // Append-only immutability check on model pre-hooks
    await assert.rejects(
      () => ApplicationStatusHistory.updateOne({ _id: new mongoose.Types.ObjectId() }, { $set: { new_status: "SELECTED" } }),
      /append-only and immutable/,
    );
  });

  it("migration 012 backfills baseline SYSTEM history only for legacy apps without history", async () => {
    const app1 = new mongoose.Types.ObjectId();
    const app2 = new mongoose.Types.ObjectId();
    let inserted = [];

    const mockDb = {
      collection(name) {
        if (name === "tbl_applications") {
          return {
            find() {
              return {
                toArray: async () => [
                  { _id: app1, application_status: "Selected", createdAt: new Date("2026-01-01") },
                  { _id: app2, application_status: "0", createdAt: new Date("2026-01-02") },
                ],
              };
            },
          };
        }
        return {
          distinct: async () => [app1],
          insertMany: async (docs) => {
            inserted = docs;
          },
          createIndex: async () => "ok",
        };
      },
    };

    const dry = await backfillHistoryUp(mockDb, { dryRun: true });
    assert.equal(dry.missingCount, 1);

    const res = await backfillHistoryUp(mockDb, { dryRun: false });
    assert.equal(res.backfilledCount, 1);
    assert.equal(inserted.length, 1);
    assert.equal(String(inserted[0].application_id), String(app2));
    assert.equal(inserted[0].previous_status, null);
    assert.equal(inserted[0].new_status, "APPLIED");
    assert.equal(inserted[0].source, "DATA_BACKFILL");
    assert.equal(inserted[0].changed_by_role, "SYSTEM");
  });
});
