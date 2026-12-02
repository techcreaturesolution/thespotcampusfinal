import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_user from "../src/modules/auth/user.model.js";
import CompanyRecruiter from "../src/modules/companyRecruiters/companyRecruiter.model.js";
import { getAuthorizedJobApplications } from "../src/modules/application/application.service.js";
import {
  deleteApplication,
  getAllApplications,
} from "../src/modules/application/application.controller.js";
import { RECRUITER_PERMISSIONS } from "../src/utils/constants.js";

const origAppFind = tbl_application.find;
const origAppDelete = tbl_application.findByIdAndDelete;
const origJobFindById = tbl_jobpost.findById;
const origTpoFindById = tbl_tpo.findById;
const origCompanyFindById = tbl_company.findById;
const origUserFindOne = tbl_user.findOne;
const origRecruiterFindOne = CompanyRecruiter.findOne;

afterEach(() => {
  tbl_application.find = origAppFind;
  tbl_application.findByIdAndDelete = origAppDelete;
  tbl_jobpost.findById = origJobFindById;
  tbl_tpo.findById = origTpoFindById;
  tbl_company.findById = origCompanyFindById;
  tbl_user.findOne = origUserFindOne;
  CompanyRecruiter.findOne = origRecruiterFindOne;
});

function chainFind(rows) {
  return {
    populate() {
      return this;
    },
    sort() {
      return Promise.resolve(rows);
    },
  };
}

function mockRes() {
  const out = { statusCode: null, body: null };
  return {
    status(code) {
      out.statusCode = code;
      return this;
    },
    json(payload) {
      out.body = payload;
      return this;
    },
    out,
  };
}

describe("Step 6 Remediation — GET & DELETE /api/application/:id Security & Lifecycle", () => {
  it("enforces strict RBAC and query-level scoping on GET /api/application/:id", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const compA = new mongoose.Types.ObjectId();
    const compB = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const studentA = new mongoose.Types.ObjectId();
    const tpoId = new mongoose.Types.ObjectId();
    const degAllowed = new mongoose.Types.ObjectId();
    const degOther = new mongoose.Types.ObjectId();

    tbl_jobpost.findById = async () => ({
      _id: jobId,
      institute_id: instA,
      job_company_id: compA,
    });

    const recordedFilters = [];
    tbl_application.find = (filter) => {
      recordedFilters.push(filter);
      return chainFind([
        { _id: new mongoose.Types.ObjectId(), student_id: { _id: studentA, degree_id: degAllowed } },
        { _id: new mongoose.Types.ObjectId(), student_id: { _id: new mongoose.Types.ObjectId(), degree_id: degOther } },
      ]);
    };

    // 1. Unauthenticated rejected (401)
    await assert.rejects(
      () => getAuthorizedJobApplications(jobId, null),
      (err) => err.statusCode === 401,
    );

    // 2. Student query is scoped exclusively to actor's student_id
    await getAuthorizedJobApplications(jobId, { userId: String(studentA), role: "Student" });
    assert.equal(String(recordedFilters[0].student_id), String(studentA));

    // 3. Company B blocked from Company A's job (403)
    tbl_company.findById = () => ({
      lean: async () => ({ _id: compB, company_status: "ACTIVE" }),
    });
    await assert.rejects(
      () => getAuthorizedJobApplications(jobId, { userId: String(compB), role: "Company" }),
      (err) => err.statusCode === 403,
    );

    // 4. Recruiter without VIEW_CANDIDATES permission blocked (403)
    const recUserId = new mongoose.Types.ObjectId();
    tbl_user.findOne = () => ({
      lean: async () => ({ _id: recUserId, role: "Recruiter", user_status: "ACTIVE" }),
    });
    CompanyRecruiter.findOne = () => ({
      lean: async () => ({
        _id: new mongoose.Types.ObjectId(),
        company_id: compA,
        user_id: recUserId,
        status: "ACTIVE",
        permissions: [RECRUITER_PERMISSIONS.VIEW_JOBS],
      }),
    });
    await assert.rejects(
      () =>
        getAuthorizedJobApplications(jobId, {
          userId: String(recUserId),
          role: "Recruiter",
        }),
      (err) => err.statusCode === 403,
    );

    // 5. College B blocked from Institute A's job (403)
    await assert.rejects(
      () =>
        getAuthorizedJobApplications(jobId, {
          userId: String(instB),
          role: "College",
          instituteId: String(instB),
        }),
      (err) => err.statusCode === 403,
    );

    // 6. TPO from Institute B blocked (403); TPO from Institute A scoped to degree
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instB, tpo_degree_id: degAllowed });
    await assert.rejects(
      () => getAuthorizedJobApplications(jobId, { userId: String(tpoId), role: "TPO" }),
      (err) => err.statusCode === 403,
    );

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instA, tpo_degree_id: degAllowed });
    const tpoRows = await getAuthorizedJobApplications(jobId, { userId: String(tpoId), role: "TPO" });
    assert.equal(tpoRows.length, 1);

    // 7. Admin controller handler works (200)
    const res = mockRes();
    await getAllApplications(
      { params: { id: String(jobId) }, user: { userId: "admin1", role: "Admin" } },
      res,
    );
    assert.equal(res.out.statusCode, 200);
    assert.equal(res.out.body.applications.length, 2);
  });

  it("blocks physical DELETE /api/application/:id and preserves withdrawal/history integrity", async () => {
    let deleteCalled = false;
    tbl_application.findByIdAndDelete = async () => {
      deleteCalled = true;
      return null;
    };

    const unauthRes = mockRes();
    await deleteApplication({ params: { id: "app1" }, user: null }, unauthRes);
    assert.equal(unauthRes.out.statusCode, 401);

    const studentRes = mockRes();
    await deleteApplication(
      { params: { id: "app1" }, user: { userId: "stu1", role: "Student" } },
      studentRes,
    );
    assert.equal(studentRes.out.statusCode, 405);
    assert.equal(studentRes.out.body.code, "PHYSICAL_DELETE_DISABLED");

    const adminRes = mockRes();
    await deleteApplication(
      { params: { id: "app1" }, user: { userId: "adm1", role: "Admin" } },
      adminRes,
    );
    assert.equal(adminRes.out.statusCode, 405);
    assert.equal(deleteCalled, false);
  });
});
