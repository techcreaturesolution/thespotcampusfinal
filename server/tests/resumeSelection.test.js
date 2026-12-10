import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_payment from "../src/modules/subscription/payment.model.js";
import tbl_resume from "../src/modules/student/resume.model.js";
import JobResumeConfig from "../src/modules/resumeVersions/jobResumeConfig.model.js";
import ResumeVersion from "../src/modules/resumeVersions/resumeVersion.model.js";
import DocumentModel from "../src/modules/documents/document.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import EligibilityResult from "../src/modules/eligibility/eligibilityResult.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  createApplication,
  getApplicationResume,
  getMySelectableResumes,
} from "../src/modules/application/application.controller.js";
import {
  DOCUMENT_STATUS,
  DOCUMENT_TYPES,
  RESUME_VERSION_STATUS,
} from "../src/utils/constants.js";

const origAppFindOne = tbl_application.findOne;
const origAppFindById = tbl_application.findById;
const origAppCreate = tbl_application.create;
const origStudentFindById = tbl_student.findById;
const origCompanyFindById = tbl_company.findById;
const origJobFindById = tbl_jobpost.findById;
const origPaymentFindOne = tbl_payment.findOne;
const origResumeFindOne = tbl_resume.findOne;
const origResumeFindById = tbl_resume.findById;
const origJobResumeConfigFindOne = JobResumeConfig.findOne;
const origResumeVersionFind = ResumeVersion.find;
const origResumeVersionFindOne = ResumeVersion.findOne;
const origResumeVersionFindById = ResumeVersion.findById;
const origDocFind = DocumentModel.find;
const origDocFindById = DocumentModel.findById;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origResultFindOneAndUpdate = EligibilityResult.findOneAndUpdate;
const origStudentSkillFind = StudentSkill.find;
const origCertFind = Certification.find;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_application.findOne = origAppFindOne;
  tbl_application.findById = origAppFindById;
  tbl_application.create = origAppCreate;
  tbl_student.findById = origStudentFindById;
  tbl_company.findById = origCompanyFindById;
  tbl_jobpost.findById = origJobFindById;
  tbl_payment.findOne = origPaymentFindOne;
  tbl_resume.findOne = origResumeFindOne;
  tbl_resume.findById = origResumeFindById;
  JobResumeConfig.findOne = origJobResumeConfigFindOne;
  ResumeVersion.find = origResumeVersionFind;
  ResumeVersion.findOne = origResumeVersionFindOne;
  ResumeVersion.findById = origResumeVersionFindById;
  DocumentModel.find = origDocFind;
  DocumentModel.findById = origDocFindById;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  EligibilityResult.findOneAndUpdate = origResultFindOneAndUpdate;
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

function setupBaseStubs({ studentId, instId, jobId, companyId = new mongoose.Types.ObjectId() }) {
  const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  tbl_jobpost.findById = () =>
    chainLean({
      _id: jobId,
      job_title: "Backend Engineer",
      job_company_id: companyId,
      institute_id: instId,
      job_status: "Active",
      lifecycle_status: "PUBLISHED",
      application_deadline: futureDate,
      is_deleted: false,
    });

  tbl_student.findById = () =>
    chainLean({
      _id: studentId,
      institute_id: instId,
      college_id: instId,
      is_deleted: false,
      cgpa: 8.5,
      active_backlogs: 0,
      historical_backlogs: 0,
    });

  tbl_application.findOne = async () => null;
  EligibilityRuleSet.findOne = () => chainLean(null);
  EligibilityResult.findOneAndUpdate = () => chainLean({ _id: new mongoose.Types.ObjectId() });
  StudentSkill.find = () => chainLean([]);
  Certification.find = () => chainLean([]);
  JobResumeConfig.findOne = () => chainLean(null);
  ResumeVersion.findOne = () => chainLean(null);
  ResumeVersion.findById = () => chainLean(null);
  DocumentModel.findById = () => chainLean(null);
  tbl_resume.findOne = () => chainLean(null);
  tbl_resume.findById = () => chainLean(null);
  tbl_audit_log.create = async (doc) => doc;
  tbl_payment.findOne = () =>
    chainLean({
      _id: new mongoose.Types.ObjectId(),
      user_id: studentId,
      status: "Paid",
      expires_at: futureDate,
    });
}

describe("S6-02 — Resume Selection", () => {
  it("lists only authenticated student's active resumes without private storage keys", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const rvId = new mongoose.Types.ObjectId();
    const docId = new mongoose.Types.ObjectId();

    ResumeVersion.find = () =>
      chainLean([
        {
          _id: rvId,
          name: "Backend Resume",
          target_role: "Backend Dev",
          version_number: 2,
          is_default: true,
          updatedAt: new Date(),
        },
      ]);
    DocumentModel.find = () =>
      chainLean([
        {
          _id: docId,
          title: "General PDF",
          original_filename: "general.pdf",
          version_number: 1,
          storage_key: "private/secret/key.pdf",
          updatedAt: new Date(),
        },
      ]);
    tbl_resume.findOne = () => chainLean(null);

    const res = makeRes();
    await getMySelectableResumes(
      { user: { userId: studentId.toString(), role: "Student" } },
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.resumes.length, 2);
    assert.equal(res.body.resumes[0].id, rvId.toString());
    assert.equal(res.body.resumes[0].isDefault, true);
    assert.equal(res.body.resumes[1].id, docId.toString());
    assert.equal(res.body.resumes[1].storage_key, undefined);
  });

  it("blocks non-Student role from getMySelectableResumes", async () => {
    const res = makeRes();
    await getMySelectableResumes(
      { user: { userId: new mongoose.Types.ObjectId().toString(), role: "Company" } },
      res,
    );
    assert.equal(res.statusCode, 403);
  });

  it("allows student to select among multiple resumes and persists resume_id independently of default", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const defaultRvId = new mongoose.Types.ObjectId();
    const selectedRvId = new mongoose.Types.ObjectId();
    let createdDoc = null;

    setupBaseStubs({ studentId, instId, jobId });

    // Student's default resume is defaultRvId, but student explicitly chooses selectedRvId
    ResumeVersion.findOne = () =>
      chainLean({
        _id: defaultRvId,
        student_id: studentId,
        name: "Default Full Stack Resume",
        is_default: true,
        is_deleted: false,
        status: RESUME_VERSION_STATUS.ACTIVE,
      });
    ResumeVersion.findById = (id) =>
      chainLean(
        String(id) === String(selectedRvId)
          ? {
              _id: selectedRvId,
              student_id: studentId,
              name: "Targeted Backend Resume",
              is_default: false,
              is_deleted: false,
              status: RESUME_VERSION_STATUS.ACTIVE,
              last_compiled_html: "<p>Backend</p>",
            }
          : null,
      );
    tbl_application.create = async (doc) => {
      createdDoc = doc;
      return { _id: new mongoose.Types.ObjectId(), ...doc };
    };

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { resumeId: selectedRvId.toString() },
      },
      res,
    );

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.resumeId, selectedRvId.toString());
    assert.equal(String(createdDoc.resume_id), selectedRvId.toString());
    assert.equal(createdDoc.resume_source_type, "RESUME_VERSION");
    assert.equal(createdDoc.submitted_resume_snapshot.title, "Targeted Backend Resume");
    assert.equal(createdDoc.submitted_resume_snapshot.selection_origin, "EXPLICIT_SUBMISSION");
  });

  it("rejects missing resume when student has no configured/default/legacy resume", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    setupBaseStubs({ studentId, instId, jobId });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: {},
      },
      res,
    );

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error, "cv_required");
  });

  it("rejects invalid resumeId format", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    setupBaseStubs({ studentId, instId, jobId });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { resumeId: "not-a-valid-object-id" },
      },
      res,
    );

    assert.equal(res.statusCode, 400);
  });

  it("rejects non-existent resumeId with 404", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    setupBaseStubs({ studentId, instId, jobId });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { resumeId: new mongoose.Types.ObjectId().toString() },
      },
      res,
    );

    assert.equal(res.statusCode, 404);
  });

  it("IDOR Security: rejects another student's ResumeVersion without creating application", async () => {
    const studentA = new mongoose.Types.ObjectId();
    const studentB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const resumeB = new mongoose.Types.ObjectId();
    let created = false;

    setupBaseStubs({ studentId: studentA, instId, jobId });
    ResumeVersion.findById = () =>
      chainLean({
        _id: resumeB,
        student_id: studentB,
        name: "Student B Secret Resume",
        is_deleted: false,
        status: RESUME_VERSION_STATUS.ACTIVE,
      });
    tbl_application.create = async () => {
      created = true;
      return {};
    };

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentA.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { resumeId: resumeB.toString() },
      },
      res,
    );

    assert.equal(created, false);
    assert.ok([401, 403].includes(res.statusCode));
    assert.ok(!String(res.body?.error || "").includes("Secret Resume"));
  });

  it("IDOR Security: rejects another student's Document resume without creating application", async () => {
    const studentA = new mongoose.Types.ObjectId();
    const studentB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const docB = new mongoose.Types.ObjectId();
    let created = false;

    setupBaseStubs({ studentId: studentA, instId, jobId });
    DocumentModel.findById = () =>
      chainLean({
        _id: docB,
        owner_id: studentB,
        document_type: DOCUMENT_TYPES.RESUME,
        status: DOCUMENT_STATUS.ACTIVE,
        is_deleted: false,
      });
    tbl_application.create = async () => {
      created = true;
      return {};
    };

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentA.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { resumeId: docB.toString() },
      },
      res,
    );

    assert.equal(created, false);
    assert.ok([401, 403].includes(res.statusCode));
  });

  it("rejects inactive or deleted resume", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const deletedRvId = new mongoose.Types.ObjectId();

    setupBaseStubs({ studentId, instId, jobId });
    ResumeVersion.findById = () =>
      chainLean({
        _id: deletedRvId,
        student_id: studentId,
        is_deleted: true,
        status: RESUME_VERSION_STATUS.ACTIVE,
      });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { resumeId: deletedRvId.toString() },
      },
      res,
    );

    assert.equal(res.statusCode, 404);
  });

  it("blocks duplicate application even when selecting a different resumeId", async () => {
    const studentId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const rv2 = new mongoose.Types.ObjectId();

    setupBaseStubs({ studentId, instId, jobId });
    tbl_application.findOne = async () => ({
      _id: new mongoose.Types.ObjectId(),
      student_id: studentId,
      job_id: jobId,
    });

    const res = makeRes();
    await createApplication(
      {
        user: { userId: studentId.toString(), role: "Student" },
        params: { id: jobId.toString() },
        body: { resumeId: rv2.toString() },
      },
      res,
    );

    assert.equal(res.statusCode, 409);
    assert.equal(res.body.code, "ALREADY_APPLIED");
  });

  it("getApplicationResume enforces RBAC: blocks other Student and other Company, allows owning Student", async () => {
    const studentA = new mongoose.Types.ObjectId();
    const studentB = new mongoose.Types.ObjectId();
    const companyA = new mongoose.Types.ObjectId();
    const companyB = new mongoose.Types.ObjectId();
    const appId = new mongoose.Types.ObjectId();
    const rvId = new mongoose.Types.ObjectId();

    tbl_application.findById = () =>
      chainLean({
        _id: appId,
        student_id: studentA,
        resume_id: rvId,
        resume_source_type: "RESUME_VERSION",
        submitted_resume_snapshot: {
          source_type: "RESUME_VERSION",
          resume_version_id: rvId,
          title: "Student A Resume",
        },
        job_id: { _id: new mongoose.Types.ObjectId(), job_company_id: companyA },
      });
    tbl_student.findById = () =>
      chainLean({
        _id: studentA,
        student_email: "a@example.com",
        student_contact: "9999999999",
      });
    ResumeVersion.findById = () =>
      chainLean({
        _id: rvId,
        last_compiled_html: "<p>a@example.com Resume</p>",
        last_compiled_css: "",
      });

    // Other student blocked
    const resOtherStudent = makeRes();
    await getApplicationResume(
      { user: { userId: studentB.toString(), role: "Student" }, params: { id: appId.toString() } },
      resOtherStudent,
    );
    assert.equal(resOtherStudent.statusCode, 403);

    // Other company blocked
    tbl_company.findById = () =>
      chainLean({
        _id: companyB,
        company_name: "Company B",
        status: "ACTIVE",
        verification_status: "VERIFIED",
        is_deleted: false,
      });
    const resOtherCompany = makeRes();
    await getApplicationResume(
      { user: { userId: companyB.toString(), role: "Company" }, params: { id: appId.toString() } },
      resOtherCompany,
    );
    assert.equal(resOtherCompany.statusCode, 403);

    // Owning student allowed
    const resOwner = makeRes();
    await getApplicationResume(
      { user: { userId: studentA.toString(), role: "Student" }, params: { id: appId.toString() } },
      resOwner,
    );
    assert.equal(resOwner.statusCode, 200);
    assert.equal(resOwner.body.submitted_resume_snapshot.title, "Student A Resume");
  });
});
