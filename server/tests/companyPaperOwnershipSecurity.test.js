import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_user from "../src/modules/auth/user.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_candidate_round from "../src/modules/interview/round.model.js";
import CompanyRecruiter from "../src/modules/companyRecruiters/companyRecruiter.model.js";
import {
  autoSubmitPaper,
  deletePaper,
  getAllPaper,
  getPaperWithProctoring,
} from "../src/modules/exam/paper.controller.js";
import { RECRUITER_PERMISSIONS } from "../src/utils/constants.js";

const origPaperFind = tbl_paper.find;
const origPaperFindById = tbl_paper.findById;
const origPaperFindByIdAndUpdate = tbl_paper.findByIdAndUpdate;
const origPaperDelete = tbl_paper.findByIdAndDelete;
const origExamFindOne = tbl_exam.findOne;
const origCompanyFindById = tbl_company.findById;
const origUserFindOne = tbl_user.findOne;
const origRecruiterFindOne = CompanyRecruiter.findOne;
const origAppFindOne = tbl_application.findOne;
const origRoundFindOne = tbl_candidate_round.findOne;

afterEach(() => {
  tbl_paper.find = origPaperFind;
  tbl_paper.findById = origPaperFindById;
  tbl_paper.findByIdAndUpdate = origPaperFindByIdAndUpdate;
  tbl_paper.findByIdAndDelete = origPaperDelete;
  tbl_exam.findOne = origExamFindOne;
  tbl_company.findById = origCompanyFindById;
  tbl_user.findOne = origUserFindOne;
  CompanyRecruiter.findOne = origRecruiterFindOne;
  tbl_application.findOne = origAppFindOne;
  tbl_candidate_round.findOne = origRoundFindOne;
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

function stubCompanyActor({ companyId, active = true }) {
  tbl_company.findById = () => ({
    lean: async () => (active ? { _id: companyId, company_status: "ACTIVE" } : null),
  });
}

function stubRecruiterActor({ userId, companyId, membershipStatus = "ACTIVE", permissions = [] }) {
  tbl_user.findOne = () => ({
    lean: async () => ({ _id: userId, role: "Recruiter", user_status: "ACTIVE" }),
  });
  CompanyRecruiter.findOne = () => ({
    lean: async () =>
      membershipStatus === null
        ? null
        : {
            _id: new mongoose.Types.ObjectId(),
            company_id: companyId,
            user_id: userId,
            status: membershipStatus,
            permissions,
          },
  });
}

describe("Company Exam Paper Ownership & Authorization Security", () => {
  it("allows Company A to view Company A papers and blocks Company A from Company B papers", async () => {
    const compA = new mongoose.Types.ObjectId();
    const compB = new mongoose.Types.ObjectId();
    const jobA = new mongoose.Types.ObjectId();
    const jobB = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();

    stubCompanyActor({ companyId: compA });
    tbl_application.findOne = async () => null;
    tbl_candidate_round.findOne = async () => null;

    // Company A -> Exam A (200)
    tbl_exam.findOne = () => ({
      populate: async () => ({ _id: new mongoose.Types.ObjectId(), job_id: jobA, company_id: compA, questions: [] }),
    });
    tbl_paper.find = () => ({
      populate: () => ({
        sort: async () => [
          {
            _id: new mongoose.Types.ObjectId(),
            exam_id: String(jobA),
            student_id: stuId,
            status: "submitted",
            toObject() { return { ...this }; },
          },
        ],
      }),
    });
    const resAllowed = mockRes();
    await getAllPaper(
      { params: { id: String(jobA) }, user: { userId: String(compA), role: "Company" } },
      resAllowed,
    );
    assert.equal(resAllowed.out.statusCode, 200);
    assert.equal(resAllowed.out.body.papers.length, 1);

    // Company A -> Exam B (403)
    tbl_exam.findOne = () => ({
      populate: async () => ({ _id: new mongoose.Types.ObjectId(), job_id: jobB, company_id: compB, questions: [] }),
    });
    const resBlocked = mockRes();
    await getAllPaper(
      { params: { id: String(jobB) }, user: { userId: String(compA), role: "Company" } },
      resBlocked,
    );
    assert.equal(resBlocked.out.statusCode, 403);
  });

  it("blocks Recruiter without membership and Recruiter with revoked membership", async () => {
    const compA = new mongoose.Types.ObjectId();
    const recId = new mongoose.Types.ObjectId();
    const paperId = new mongoose.Types.ObjectId();
    const jobA = new mongoose.Types.ObjectId();

    tbl_paper.findById = () => ({
      populate: async () => ({
        _id: paperId,
        exam_id: String(jobA),
        student_id: new mongoose.Types.ObjectId(),
      }),
    });
    tbl_exam.findOne = async () => ({ _id: new mongoose.Types.ObjectId(), job_id: jobA, company_id: compA });

    // No membership
    stubRecruiterActor({ userId: recId, companyId: compA, membershipStatus: null });
    const rNoMem = mockRes();
    await getPaperWithProctoring(
      { params: { paperId: String(paperId) }, user: { userId: String(recId), role: "Recruiter" } },
      rNoMem,
    );
    assert.equal(rNoMem.out.statusCode, 403);

    // Revoked membership (status: REVOKED)
    stubRecruiterActor({
      userId: recId,
      companyId: compA,
      membershipStatus: "REVOKED",
      permissions: [RECRUITER_PERMISSIONS.VIEW_CANDIDATES],
    });
    const rRevoked = mockRes();
    await getPaperWithProctoring(
      { params: { paperId: String(paperId) }, user: { userId: String(recId), role: "Recruiter" } },
      rRevoked,
    );
    assert.equal(rRevoked.out.statusCode, 403);
  });

  it("blocks unauthorized cross-company auto-submit, tampered score, and duplicate finalization", async () => {
    const compA = new mongoose.Types.ObjectId();
    const compB = new mongoose.Types.ObjectId();
    const recB = new mongoose.Types.ObjectId();
    const paperId = new mongoose.Types.ObjectId();
    const jobA = new mongoose.Types.ObjectId();

    // Tampered score
    const rTamper = mockRes();
    await autoSubmitPaper(
      { params: { paperId: String(paperId) }, user: { userId: "stu1", role: "Student" }, body: { score: 99 } },
      rTamper,
    );
    assert.equal(rTamper.out.statusCode, 403);

    // Cross-company recruiter auto-submit
    tbl_paper.findById = async () => ({
      _id: paperId,
      exam_id: String(jobA),
      student_id: new mongoose.Types.ObjectId(),
      status: "in_progress",
      proctoring: { violations: [] },
    });
    tbl_exam.findOne = async () => ({ _id: new mongoose.Types.ObjectId(), job_id: jobA, company_id: compA });
    stubRecruiterActor({
      userId: recB,
      companyId: compB,
      membershipStatus: "ACTIVE",
      permissions: [RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS],
    });
    const rCross = mockRes();
    await autoSubmitPaper(
      {
        params: { paperId: String(paperId) },
        user: { userId: String(recB), role: "Recruiter", companyId: String(compB) },
        body: { reason: "Unauthorized close" },
      },
      rCross,
    );
    assert.equal(rCross.out.statusCode, 403);

    // Duplicate finalization
    tbl_paper.findById = async () => ({
      _id: paperId,
      exam_id: String(jobA),
      student_id: new mongoose.Types.ObjectId(),
      status: "submitted",
    });
    const rDup = mockRes();
    await autoSubmitPaper(
      { params: { paperId: String(paperId) }, user: { userId: "admin1", role: "Super Admin" }, body: { reason: "Dup" } },
      rDup,
    );
    assert.equal(rDup.out.statusCode, 409);
    assert.equal(rDup.out.body.code, "ALREADY_FINALIZED");
  });

  it("blocks deleting active attempts, archives historical papers without physical delete, and audits Super Admin", async () => {
    const compA = new mongoose.Types.ObjectId();
    const compB = new mongoose.Types.ObjectId();
    const paperId = new mongoose.Types.ObjectId();
    const jobA = new mongoose.Types.ObjectId();
    let deleteCalled = false;

    tbl_paper.findByIdAndDelete = async () => {
      deleteCalled = true;
      return null;
    };
    tbl_exam.findOne = async () => ({ _id: new mongoose.Types.ObjectId(), job_id: jobA, company_id: compA });

    // Unauthorized Company B delete
    stubCompanyActor({ companyId: compB });
    tbl_paper.findById = async () => ({ _id: paperId, exam_id: String(jobA), status: "submitted" });
    const rCrossDel = mockRes();
    await deletePaper(
      { params: { id: String(paperId) }, user: { userId: String(compB), role: "Company" } },
      rCrossDel,
    );
    assert.equal(rCrossDel.out.statusCode, 403);
    assert.equal(deleteCalled, false);

    // Paper linked to active attempt (409)
    stubCompanyActor({ companyId: compA });
    tbl_paper.findById = async () => ({ _id: paperId, exam_id: String(jobA), status: "in_progress" });
    const rActive = mockRes();
    await deletePaper(
      { params: { id: String(paperId) }, user: { userId: String(compA), role: "Company" } },
      rActive,
    );
    assert.equal(rActive.out.statusCode, 409);
    assert.equal(rActive.out.body.code, "ACTIVE_ATTEMPT_IN_PROGRESS");

    // Super Admin archives submitted paper, preserving historical attempt
    tbl_paper.findById = async () => ({
      _id: paperId,
      exam_id: String(jobA),
      student_id: new mongoose.Types.ObjectId(),
      status: "submitted",
    });
    tbl_paper.findByIdAndUpdate = async (_id, update) => ({
      _id: paperId,
      ...update.$set,
    });
    const rAdmin = mockRes();
    await deletePaper(
      {
        params: { id: String(paperId) },
        user: { userId: String(new mongoose.Types.ObjectId()), role: "Super Admin" },
        body: { reason: "Cleanup completed drive" },
      },
      rAdmin,
    );
    assert.equal(rAdmin.out.statusCode, 200);
    assert.equal(rAdmin.out.body.paper.is_archived, true);
    assert.equal(deleteCalled, false);
  });
});
