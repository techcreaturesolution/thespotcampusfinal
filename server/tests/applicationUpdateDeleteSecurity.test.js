import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_user from "../src/modules/auth/user.model.js";
import CompanyRecruiter from "../src/modules/companyRecruiters/companyRecruiter.model.js";
import {
  deleteApplication,
  updateApplication,
} from "../src/modules/application/application.controller.js";
import { bulkUpdateApplicationStatus } from "../src/modules/application/application.service.js";
import { PERMISSIONS } from "../src/rbac/roleRegistry.js";
import { RECRUITER_PERMISSIONS } from "../src/utils/constants.js";

const origAppFindById = tbl_application.findById;
const origAppFindOneAndUpdate = tbl_application.findOneAndUpdate;
const origAppDelete = tbl_application.findByIdAndDelete;
const origStudentFindById = tbl_student.findById;
const origTpoFindById = tbl_tpo.findById;
const origUserFindOne = tbl_user.findOne;
const origRecruiterFindOne = CompanyRecruiter.findOne;

afterEach(() => {
  tbl_application.findById = origAppFindById;
  tbl_application.findOneAndUpdate = origAppFindOneAndUpdate;
  tbl_application.findByIdAndDelete = origAppDelete;
  tbl_student.findById = origStudentFindById;
  tbl_tpo.findById = origTpoFindById;
  tbl_user.findOne = origUserFindOne;
  CompanyRecruiter.findOne = origRecruiterFindOne;
});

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

describe("Application Update & Delete Authorization Security Suite", () => {
  it("allows Student to update own application with allowlisted fields only", async () => {
    const appId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();

    tbl_application.findById = () => ({
      populate: async () => ({
        _id: appId,
        student_id: stuId,
        canonical_status: "APPLIED",
        status_version: 0,
        job_id: { _id: new mongoose.Types.ObjectId(), job_company_id: new mongoose.Types.ObjectId() },
      }),
    });
    tbl_application.findOneAndUpdate = async (_filter, update) => ({
      _id: appId,
      student_id: stuId,
      ...update.$set,
    });

    const res = mockRes();
    await updateApplication(
      {
        params: { id: String(appId) },
        user: { userId: String(stuId), role: "Student" },
        body: { student_reason: "Interested in backend role" },
      },
      res,
    );
    assert.equal(res.out.statusCode, 200);
    assert.equal(res.out.body.application.student_reason, "Interested in backend role");
  });

  it("blocks Student from updating another student's application (403)", async () => {
    const appId = new mongoose.Types.ObjectId();
    const ownerStuId = new mongoose.Types.ObjectId();
    const attackerStuId = new mongoose.Types.ObjectId();

    tbl_application.findById = () => ({
      populate: async () => ({
        _id: appId,
        student_id: ownerStuId,
        canonical_status: "APPLIED",
      }),
    });

    const res = mockRes();
    await updateApplication(
      {
        params: { id: String(appId) },
        user: { userId: String(attackerStuId), role: "Student" },
        body: { student_reason: "Hijacked" },
      },
      res,
    );
    assert.equal(res.out.statusCode, 403);
  });

  it("blocks Student from deleting another student's application (405 physical delete disabled)", async () => {
    let deleteCalled = false;
    tbl_application.findByIdAndDelete = async () => {
      deleteCalled = true;
      return null;
    };

    const res = mockRes();
    await deleteApplication(
      {
        params: { id: String(new mongoose.Types.ObjectId()) },
        user: { userId: String(new mongoose.Types.ObjectId()), role: "Student" },
      },
      res,
    );
    assert.equal(res.out.statusCode, 405);
    assert.equal(res.out.body.code, "PHYSICAL_DELETE_DISABLED");
    assert.equal(deleteCalled, false);
  });

  it("blocks Recruiter from updating another company's application (403)", async () => {
    const appId = new mongoose.Types.ObjectId();
    const compA = new mongoose.Types.ObjectId();
    const compB = new mongoose.Types.ObjectId();
    const recUserId = new mongoose.Types.ObjectId();

    tbl_user.findOne = () => ({
      lean: async () => ({ _id: recUserId, role: "Recruiter", user_status: "ACTIVE" }),
    });
    CompanyRecruiter.findOne = () => ({
      lean: async () => ({
        _id: new mongoose.Types.ObjectId(),
        company_id: compB,
        user_id: recUserId,
        status: "ACTIVE",
        permissions: [RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS],
      }),
    });
    tbl_application.findById = () => ({
      populate: async () => ({
        _id: appId,
        student_id: new mongoose.Types.ObjectId(),
        job_id: { _id: new mongoose.Types.ObjectId(), job_company_id: compA },
      }),
    });

    const res = mockRes();
    await updateApplication(
      {
        params: { id: String(appId) },
        user: { userId: String(recUserId), role: "Recruiter", companyId: String(compB) },
        body: { company_reason: "Cross-company attack" },
      },
      res,
    );
    assert.equal(res.out.statusCode, 403);
  });

  it("blocks TPO from updating another College's application (403)", async () => {
    const appId = new mongoose.Types.ObjectId();
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const tpoId = new mongoose.Types.ObjectId();

    tbl_application.findById = () => ({
      populate: async () => ({
        _id: appId,
        student_id: new mongoose.Types.ObjectId(),
        job_id: { _id: new mongoose.Types.ObjectId(), job_company_id: new mongoose.Types.ObjectId() },
      }),
    });
    tbl_student.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: new mongoose.Types.ObjectId(), college_id: instA, institute_id: instA }),
      }),
    });
    tbl_tpo.findById = async () => ({ _id: tpoId, tpo_college_id: instB });

    const res = mockRes();
    await updateApplication(
      {
        params: { id: String(appId) },
        user: { userId: String(tpoId), role: "TPO / Placement Officer" },
        body: { canonical_status: "UNDER_REVIEW" },
      },
      res,
    );
    assert.equal(res.out.statusCode, 403);
  });

  it("blocks Department Placement Coordinator from updating another department's application (403)", async () => {
    const appId = new mongoose.Types.ObjectId();
    const instA = new mongoose.Types.ObjectId();
    const branchCS = new mongoose.Types.ObjectId();
    const branchME = new mongoose.Types.ObjectId();

    tbl_application.findById = () => ({
      populate: async () => ({
        _id: appId,
        student_id: new mongoose.Types.ObjectId(),
        job_id: { _id: new mongoose.Types.ObjectId(), job_company_id: new mongoose.Types.ObjectId() },
      }),
    });
    tbl_student.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: new mongoose.Types.ObjectId(),
          college_id: instA,
          institute_id: instA,
          branch_id: branchME,
        }),
      }),
    });

    const res = mockRes();
    await updateApplication(
      {
        params: { id: String(appId) },
        user: {
          userId: String(new mongoose.Types.ObjectId()),
          role: "Department Placement Coordinator",
          canonicalRole: "Department Placement Coordinator",
          permissions: [PERMISSIONS.DEPARTMENT_DRIVE_COORDINATE],
          scope: { collegeId: String(instA), departmentIds: [String(branchCS)] },
        },
        body: { canonical_status: "UNDER_REVIEW" },
      },
      res,
    );
    assert.equal(res.out.statusCode, 403);
  });

  it("blocks Student from unauthorized status modification (e.g., SHORTLISTED/SELECTED)", async () => {
    const appId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();

    tbl_application.findById = () => ({
      populate: async () => ({
        _id: appId,
        student_id: stuId,
        canonical_status: "APPLIED",
      }),
    });

    const res = mockRes();
    await updateApplication(
      {
        params: { id: String(appId) },
        user: { userId: String(stuId), role: "Student" },
        body: { canonical_status: "SELECTED" },
      },
      res,
    );
    assert.equal(res.out.statusCode, 403);
  });

  it("blocks mass assignment attacks targeting protected fields (403 MASS_ASSIGNMENT_BLOCKED)", async () => {
    const appId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();

    const res = mockRes();
    await updateApplication(
      {
        params: { id: String(appId) },
        user: { userId: String(stuId), role: "Student" },
        body: {
          student_id: String(new mongoose.Types.ObjectId()),
          eligibility_status: "OVERRIDDEN",
          offer_status: "ACCEPTED",
        },
      },
      res,
    );
    assert.equal(res.out.statusCode, 403);
    assert.equal(res.out.body.code, "MASS_ASSIGNMENT_BLOCKED");
  });

  it("rejects invalid application ID with 400", async () => {
    const res = mockRes();
    await updateApplication(
      {
        params: { id: "not-a-valid-object-id" },
        user: { userId: "stu1", role: "Student" },
        body: { student_reason: "test" },
      },
      res,
    );
    assert.equal(res.out.statusCode, 400);
  });

  it("enforces role and scope authorization on bulkUpdateApplicationStatus", async () => {
    const appId = new mongoose.Types.ObjectId();
    const instA = new mongoose.Types.ObjectId();
    const branchCS = new mongoose.Types.ObjectId();
    const branchME = new mongoose.Types.ObjectId();

    await assert.rejects(
      () =>
        bulkUpdateApplicationStatus({
          applicationIds: [String(appId)],
          targetStatus: "UNDER_REVIEW",
          actor: { userId: "stu1", role: "Student" },
        }),
      (err) => err.statusCode === 403,
    );

    tbl_application.findById = () => ({
      populate: async () => ({
        _id: appId,
        student_id: new mongoose.Types.ObjectId(),
        job_id: { _id: new mongoose.Types.ObjectId(), job_company_id: new mongoose.Types.ObjectId() },
      }),
    });
    tbl_student.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: new mongoose.Types.ObjectId(),
          college_id: instA,
          institute_id: instA,
          branch_id: branchME,
        }),
      }),
    });

    const bulkRes = await bulkUpdateApplicationStatus({
      applicationIds: [String(appId)],
      targetStatus: "UNDER_REVIEW",
      actor: {
        userId: String(new mongoose.Types.ObjectId()),
        role: "Department Placement Coordinator",
        canonicalRole: "Department Placement Coordinator",
        permissions: [PERMISSIONS.DEPARTMENT_DRIVE_COORDINATE],
        scope: { collegeId: String(instA), departmentIds: [String(branchCS)] },
      },
    });
    assert.equal(bulkRes.updated.length, 0);
    assert.equal(bulkRes.failed.length, 1);
  });
});
