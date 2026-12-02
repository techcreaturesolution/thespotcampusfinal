import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import ApplicationStatusHistory from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import {
  bulkUpdateApplicationStatusHandler,
  getInstitutionApplicationDetailHandler,
  getInstitutionApplications,
  shortlistApplicationHandler,
  updateApplication,
} from "../src/modules/application/application.controller.js";

const origAppFind = tbl_application.find;
const origAppFindById = tbl_application.findById;
const origAppFindOneAndUpdate = tbl_application.findOneAndUpdate;
const origHistoryCreate = ApplicationStatusHistory.create;
const origStudentFind = tbl_student.find;
const origStudentFindById = tbl_student.findById;
const origTpoFindById = tbl_tpo.findById;
const origCompanyFindById = tbl_company.findById;
const origAuditCreate = tbl_audit_log.create;
const origNotifCreate = Notification.create;

afterEach(() => {
  tbl_application.find = origAppFind;
  tbl_application.findById = origAppFindById;
  tbl_application.findOneAndUpdate = origAppFindOneAndUpdate;
  ApplicationStatusHistory.create = origHistoryCreate;
  tbl_student.find = origStudentFind;
  tbl_student.findById = origStudentFindById;
  tbl_tpo.findById = origTpoFindById;
  tbl_company.findById = origCompanyFindById;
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

describe("S6-09 — TPO Application Management", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const degCse = new mongoose.Types.ObjectId();
  const degEce = new mongoose.Types.ObjectId();
  const tpoId = new mongoose.Types.ObjectId();
  const companyA = new mongoose.Types.ObjectId();
  const stuCseA = new mongoose.Types.ObjectId();
  const stuEceA = new mongoose.Types.ObjectId();
  const stuInstB = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const app1Id = new mongoose.Types.ObjectId();
  const app2Id = new mongoose.Types.ObjectId();
  const appEceId = new mongoose.Types.ObjectId();
  const appInstBId = new mongoose.Types.ObjectId();

  function setupTpoEnv() {
    const apps = new Map([
      [
        String(app1Id),
        {
          _id: app1Id,
          student_id: {
            _id: stuCseA,
            student_name: "Alice Sharma",
            student_email: "alice@a.edu",
            student_password: "secret_hashed_password",
            institute_id: instA,
            degree_id: { _id: degCse, degree_name: "B.Tech CSE" },
            branch_id: { branch_name: "CSE" },
          },
          job_id: {
            _id: new mongoose.Types.ObjectId(),
            job_title: "Backend Intern",
            job_type: "Internship",
            job_company_id: { _id: companyA, company_name: "Acme Tech" },
          },
          placement_drive_id: {
            _id: driveId,
            name: "Campus Drive 2026",
            status: "PUBLISHED",
            registrations: [{ student_id: stuCseA, current_stage_name: "Technical Interview" }],
          },
          institute_id: instA,
          canonical_status: "SHORTLISTED",
          eligibility_status: "ELIGIBLE",
          submitted_resume_snapshot: { title: "Alice Backend CV" },
          status_version: 0,
          createdAt: new Date("2026-02-02"),
          updatedAt: new Date("2026-02-03"),
        },
      ],
      [
        String(app2Id),
        {
          _id: app2Id,
          student_id: {
            _id: stuCseA,
            student_name: "Bob Verma",
            student_email: "bob@a.edu",
            institute_id: instA,
            degree_id: { _id: degCse, degree_name: "B.Tech CSE" },
            branch_id: { branch_name: "CSE" },
          },
          job_id: {
            _id: new mongoose.Types.ObjectId(),
            job_title: "Full Stack Engineer",
            job_type: "Full-Time",
            job_company_id: { _id: companyA, company_name: "Acme Tech" },
          },
          placement_drive_id: null,
          institute_id: instA,
          canonical_status: "APPLIED",
          eligibility_status: "ELIGIBLE",
          submitted_resume_snapshot: { title: "Bob FullStack CV" },
          status_version: 0,
          createdAt: new Date("2026-02-01"),
          updatedAt: new Date("2026-02-01"),
        },
      ],
      [
        String(appEceId),
        {
          _id: appEceId,
          student_id: { _id: stuEceA, student_name: "Ece Student", institute_id: instA, degree_id: degEce },
          job_id: { _id: new mongoose.Types.ObjectId(), job_title: "Hardware Eng", job_company_id: companyA },
          institute_id: instA,
          canonical_status: "APPLIED",
          status_version: 0,
        },
      ],
      [
        String(appInstBId),
        {
          _id: appInstBId,
          student_id: { _id: stuInstB, student_name: "Other Inst Student", institute_id: instB, degree_id: degCse },
          job_id: { _id: new mongoose.Types.ObjectId(), job_title: "QA Eng", job_company_id: companyA },
          institute_id: instB,
          canonical_status: "APPLIED",
          status_version: 0,
        },
      ],
    ]);
    const histories = [];

    tbl_tpo.findById = () =>
      chainLean({ _id: tpoId, institute_id: instA, tpo_degree_id: degCse });

    tbl_student.find = (q) => {
      // Strictly respect institute + degree scope
      const inInstA = JSON.stringify(q).includes(String(instA));
      const hasDegCse = String(q.degree_id || "") === String(degCse);
      if (inInstA && hasDegCse) return chainLean([{ _id: stuCseA }]);
      return chainLean([]);
    };

    tbl_student.findById = (idOrObj) => {
      const id = idOrObj?._id || idOrObj;
      if (String(id) === String(stuCseA)) {
        return chainLean({ _id: stuCseA, institute_id: instA, degree_id: degCse, is_deleted: false });
      }
      if (String(id) === String(stuEceA)) {
        return chainLean({ _id: stuEceA, institute_id: instA, degree_id: degEce, is_deleted: false });
      }
      return chainLean({ _id: stuInstB, institute_id: instB, degree_id: degCse, is_deleted: false });
    };

    tbl_company.findById = () =>
      chainLean({ _id: companyA, company_name: "Acme Tech", status: "ACTIVE", verification_status: "VERIFIED", is_deleted: false });

    tbl_application.find = () =>
      chainLean([apps.get(String(app1Id)), apps.get(String(app2Id))]);

    tbl_application.findById = (id) => chainLean(apps.get(String(id)) || null);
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
    ApplicationStatusHistory.create = async (doc) => {
      const e = { _id: new mongoose.Types.ObjectId(), ...doc };
      histories.push(e);
      return e;
    };
    tbl_audit_log.create = async (d) => d;
    Notification.create = async (d) => d;

    return { apps, histories };
  }

  it("enforces TPO authorization, combined filters, search, sorting, pagination, and strips sensitive fields", async () => {
    setupTpoEnv();

    // Non-TPO/Student blocked
    const stuRes = makeRes();
    await getInstitutionApplications(
      { user: { userId: stuCseA.toString(), role: "Student" }, query: {} },
      stuRes,
    );
    assert.ok([401, 403].includes(stuRes.statusCode));

    // TPO list with forged instituteId ignored + combined filters + pagination
    const res = makeRes();
    await getInstitutionApplications(
      {
        user: { userId: tpoId.toString(), role: "TPO" },
        query: {
          instituteId: instB.toString(), // forged!
          status: "SHORTLISTED",
          opportunityType: "Placement Drive",
          companyId: companyA.toString(),
          driveId: driveId.toString(),
          recruitmentStage: "Technical Interview",
          search: "Alice",
          page: "1",
          limit: "1",
        },
      },
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.applications.length, 1);
    assert.equal(res.body.applications[0].student_id.student_name, "Alice Sharma");
    assert.equal(res.body.applications[0].student_id.student_password, undefined);
    assert.equal(res.body.applications[0].submitted_resume_snapshot.title, "Alice Backend CV");
    assert.equal(res.body.applications[0].current_stage, "Technical Interview");
    assert.equal(res.body.summary.total, 2);
    assert.equal(res.body.summary.shortlisted, 1);
    assert.equal(res.body.pagination.total, 1);
    assert.equal(res.body.pagination.hasNext, false);
  });

  it("enforces IDOR & degree scope on getInstitutionApplicationDetailHandler, shortlist, and bulk-status", async () => {
    const { apps } = setupTpoEnv();

    // Detail for allowed student
    const detailOk = makeRes();
    await getInstitutionApplicationDetailHandler(
      { user: { userId: tpoId.toString(), role: "TPO" }, params: { id: app1Id.toString() } },
      detailOk,
    );
    assert.equal(detailOk.statusCode, 200);
    assert.equal(detailOk.body.application.student_id.student_password, undefined);

    // Detail for Institute B blocked
    const detailInstB = makeRes();
    await getInstitutionApplicationDetailHandler(
      { user: { userId: tpoId.toString(), role: "TPO" }, params: { id: appInstBId.toString() } },
      detailInstB,
    );
    assert.ok([401, 403].includes(detailInstB.statusCode));

    // Detail for out-of-degree ECE student blocked
    const detailEce = makeRes();
    await getInstitutionApplicationDetailHandler(
      { user: { userId: tpoId.toString(), role: "TPO" }, params: { id: appEceId.toString() } },
      detailEce,
    );
    assert.ok([401, 403].includes(detailEce.statusCode));

    // TPO bulk status update blocks appInstBId & appEceId while updating app2Id
    const bulkRes = makeRes();
    await bulkUpdateApplicationStatusHandler(
      {
        user: { userId: tpoId.toString(), role: "TPO" },
        body: {
          applicationIds: [app2Id.toString(), appEceId.toString(), appInstBId.toString()],
          status: "UNDER_REVIEW",
          reason: "TPO screening",
        },
      },
      bulkRes,
    );
    assert.equal(bulkRes.statusCode, 200);
    assert.equal(bulkRes.body.updatedCount, 1);
    assert.equal(bulkRes.body.failedCount, 2);
    assert.equal(apps.get(String(app2Id)).canonical_status, "UNDER_REVIEW");
    assert.equal(apps.get(String(appEceId)).canonical_status, "APPLIED");
    assert.equal(apps.get(String(appInstBId)).canonical_status, "APPLIED");
  });

  it("CONCURRENCY: Recruiter SHORTLISTED vs TPO REJECTED race leaves consistent history", async () => {
    const { apps, histories } = setupTpoEnv();

    const rRecruiter = makeRes();
    const rTpo = makeRes();
    await Promise.all([
      shortlistApplicationHandler(
        {
          user: { userId: companyA.toString(), role: "Company" },
          params: { id: app2Id.toString() },
          body: { revalidateEligibility: false },
        },
        rRecruiter,
      ),
      updateApplication(
        {
          user: { userId: tpoId.toString(), role: "TPO" },
          params: { id: app2Id.toString() },
          body: { canonical_status: "REJECTED" },
        },
        rTpo,
      ),
    ]);

    assert.deepEqual([rRecruiter.statusCode, rTpo.statusCode].sort((a, b) => a - b), [200, 409]);
    assert.equal(histories.length, 1);
    assert.equal(apps.get(String(app2Id)).canonical_status, histories[0].new_status);
  });
});
