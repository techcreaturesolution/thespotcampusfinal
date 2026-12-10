import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";

import { app } from "../src/app.js";
import { createJWT } from "../src/utils/tokenUtils.js";
import { CANONICAL_ROLES, PERMISSIONS } from "../src/rbac/roleRegistry.js";
import {
  requireAssignmentOwnership,
  requireCollegeScope,
  requireDepartmentScope,
  requireUniversityScope,
} from "../src/middleware/authMiddleware.js";
import PrepSubject from "../src/modules/preparation/subject/subject.model.js";
import PdfMaterial from "../src/modules/preparation/pdfmaterial/pdfmaterial.model.js";
import tbl_payment from "../src/modules/subscription/payment.model.js";
import { RecruitmentPlan } from "../src/modules/subscription/subscription.model.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-prep-rbac-secret";

const origSubjectFind = PrepSubject.find;
const origSubjectFindOne = PrepSubject.findOne;
const origSubjectFindById = PrepSubject.findById;
const origSubjectCreate = PrepSubject.create;
const origPdfFindById = PdfMaterial.findById;
const origPdfFindByIdAndUpdate = PdfMaterial.findByIdAndUpdate;
const origPaymentFindOne = tbl_payment.findOne;
const origPlanFindOne = RecruitmentPlan.findOne;

afterEach(() => {
  PrepSubject.find = origSubjectFind;
  PrepSubject.findOne = origSubjectFindOne;
  PrepSubject.findById = origSubjectFindById;
  PrepSubject.create = origSubjectCreate;
  PdfMaterial.findById = origPdfFindById;
  PdfMaterial.findByIdAndUpdate = origPdfFindByIdAndUpdate;
  tbl_payment.findOne = origPaymentFindOne;
  RecruitmentPlan.findOne = origPlanFindOne;
});

function stubActiveStudentSubscription() {
  tbl_payment.findOne = () => ({
    sort: async () => ({ _id: "pay1", plan_name: "Pro", status: "Paid", expires_at: new Date(Date.now() + 86400000) }),
  });
  RecruitmentPlan.findOne = async () => ({
    plan_name: "Pro",
    plan_for: "student",
    features: { exam_preparation_enabled: true },
  });
}

function makeToken({ userId = "u1", role, canonicalRole, permissions = [], scope = {} }) {
  return createJWT({
    userId,
    role,
    canonicalRole: canonicalRole || role,
    permissions,
    scope,
  });
}

describe("Preparation & Exam Administration Backend RBAC", () => {
  it("rejects unauthenticated requests to preparation and exam endpoints (401)", async () => {
    const res1 = await request(app).get("/api/preparation/subjects");
    assert.equal(res1.status, 401);

    const res2 = await request(app).post("/api/preparation/mock-tests").send({ title: "Test" });
    assert.equal(res2.status, 401);

    const res3 = await request(app).post("/api/exam/from-jd").send({ job_id: "j1" });
    assert.equal(res3.status, 401);
  });

  it("blocks Student from preparation admin CRUD and exam/paper admin endpoints (403)", async () => {
    stubActiveStudentSubscription();

    const studentToken = makeToken({ userId: String(new mongoose.Types.ObjectId()), role: "Student" });

    const r1 = await request(app).get("/api/preparation/subjects").set("Authorization", `Bearer ${studentToken}`);
    assert.equal(r1.status, 403);

    const r2 = await request(app).post("/api/preparation/subjects").set("Authorization", `Bearer ${studentToken}`).send({ name: "DSA" });
    assert.equal(r2.status, 403);

    const r3 = await request(app).post("/api/preparation/questions").set("Authorization", `Bearer ${studentToken}`).send({ question_text: "Q" });
    assert.equal(r3.status, 403);

    const r4 = await request(app).post("/api/preparation/mock-tests").set("Authorization", `Bearer ${studentToken}`).send({ title: "M" });
    assert.equal(r4.status, 403);

    const r5 = await request(app).get("/api/preparation/pdfs").set("Authorization", `Bearer ${studentToken}`);
    assert.equal(r5.status, 403);

    const r6 = await request(app).post("/api/exam/from-jd").set("Authorization", `Bearer ${studentToken}`).send({ job_id: "j1" });
    assert.equal(r6.status, 403);

    const r7 = await request(app).delete(`/api/paper/${new mongoose.Types.ObjectId()}`).set("Authorization", `Bearer ${studentToken}`);
    assert.equal(r7.status, 403);
  });

  it("enforces granular independent permissions for Academic & Training Coordinator", async () => {
    PrepSubject.findOne = () => ({ sort: async () => null });
    PrepSubject.find = () => ({
      sort: async () => [{ _id: "s1", name: "Aptitude", sort_order: 1 }],
    });
    PrepSubject.create = async (payload) => ({ _id: "s2", ...payload });
    PrepSubject.findById = async () => ({ _id: "s2", name: "Verbal Ability", sort_order: 1 });

    const partialCoordToken = makeToken({
      userId: String(new mongoose.Types.ObjectId()),
      role: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
      permissions: [PERMISSIONS.PREP_SUBJECT_VIEW, PERMISSIONS.PREP_SUBJECT_CREATE],
      scope: { collegeId: String(new mongoose.Types.ObjectId()) },
    });

    // Granted permissions succeed
    const viewRes = await request(app)
      .get("/api/preparation/subjects")
      .set("Authorization", `Bearer ${partialCoordToken}`);
    assert.equal(viewRes.status, 200);

    const createRes = await request(app)
      .post("/api/preparation/subjects")
      .set("Authorization", `Bearer ${partialCoordToken}`)
      .send({ name: "Verbal Ability", category: "Aptitude" });
    assert.equal(createRes.status, 201);

    // Ungranted permissions are strictly denied (403)
    const delRes = await request(app)
      .delete(`/api/preparation/subjects/${new mongoose.Types.ObjectId()}`)
      .set("Authorization", `Bearer ${partialCoordToken}`);
    assert.equal(delRes.status, 403);

    const qRes = await request(app)
      .post("/api/preparation/questions")
      .set("Authorization", `Bearer ${partialCoordToken}`)
      .send({ question_text: "Blocked" });
    assert.equal(qRes.status, 403);

    const mockRes = await request(app)
      .post("/api/preparation/mock-tests")
      .set("Authorization", `Bearer ${partialCoordToken}`)
      .send({ title: "Blocked" });
    assert.equal(mockRes.status, 403);
  });

  it("blocks Evaluator & Mentor from creating mock tests or exams", async () => {
    const evalToken = makeToken({
      userId: String(new mongoose.Types.ObjectId()),
      role: CANONICAL_ROLES.EVALUATOR_MENTOR,
      permissions: [PERMISSIONS.PREP_EXAM_EVALUATE, PERMISSIONS.ASSIGNED_EXAM_EVALUATE],
    });

    const r1 = await request(app)
      .post("/api/preparation/mock-tests")
      .set("Authorization", `Bearer ${evalToken}`)
      .send({ title: "Unauthorized Mock" });
    assert.equal(r1.status, 403);

    const r2 = await request(app)
      .post("/api/exam/from-jd")
      .set("Authorization", `Bearer ${evalToken}`)
      .send({ job_id: "j1" });
    assert.equal(r2.status, 403);
  });

  it("allows Super Admin access to preparation admin endpoints", async () => {
    PrepSubject.find = () => ({
      sort: async () => [{ _id: "s1", name: "Core CS" }],
    });
    const adminToken = makeToken({ userId: "admin1", role: "Admin" });
    const res = await request(app)
      .get("/api/preparation/subjects")
      .set("Authorization", `Bearer ${adminToken}`);
    assert.equal(res.status, 200);
  });

  it("protects PDF downloads against inactive, private, and cross-college access", async () => {
    const colA = new mongoose.Types.ObjectId();
    const colB = new mongoose.Types.ObjectId();
    const pdfId = new mongoose.Types.ObjectId();

    stubActiveStudentSubscription();
    PdfMaterial.findByIdAndUpdate = async () => ({});

    // Inactive PDF blocked for student
    PdfMaterial.findById = () => ({
      lean: async () => ({
        _id: pdfId,
        title: "Draft Notes",
        file_url: "https://cdn.example.com/draft.pdf",
        is_active: false,
        is_private: true,
        college_id: colA,
      }),
    });
    const stuToken = makeToken({
      userId: String(new mongoose.Types.ObjectId()),
      role: "Student",
      scope: { collegeId: String(colB) },
    });
    const rInactive = await request(app)
      .get(`/api/preparation/pdfs/${pdfId}/download`)
      .set("Authorization", `Bearer ${stuToken}`);
    assert.equal(rInactive.status, 403);

    // Private cross-college PDF blocked for Student and Coordinator from College B
    PdfMaterial.findById = () => ({
      lean: async () => ({
        _id: pdfId,
        title: "College A Confidential",
        file_url: "https://cdn.example.com/private.pdf",
        is_active: true,
        is_private: true,
        college_id: colA,
      }),
    });
    const rCrossStudent = await request(app)
      .get(`/api/preparation/pdfs/${pdfId}/download`)
      .set("Authorization", `Bearer ${stuToken}`);
    assert.equal(rCrossStudent.status, 403);

    const coordBToken = makeToken({
      userId: String(new mongoose.Types.ObjectId()),
      role: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
      permissions: [PERMISSIONS.PREP_MATERIAL_VIEW],
      scope: { collegeId: String(colB) },
    });
    const rCrossCoord = await request(app)
      .get(`/api/preparation/pdfs/${pdfId}/download`)
      .set("Authorization", `Bearer ${coordBToken}`);
    assert.equal(rCrossCoord.status, 403);

    // Same-college Coordinator allowed
    const coordAToken = makeToken({
      userId: String(new mongoose.Types.ObjectId()),
      role: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
      permissions: [PERMISSIONS.PREP_MATERIAL_VIEW],
      scope: { collegeId: String(colA) },
    });
    const rAllowed = await request(app)
      .get(`/api/preparation/pdfs/${pdfId}/download`)
      .set("Authorization", `Bearer ${coordAToken}`);
    assert.equal(rAllowed.status, 200);
    assert.equal(rAllowed.body.pdf.title, "College A Confidential");
  });

  it("enforces reusable scope middlewares (College, University, Department, Assignment)", async () => {
    const actor = {
      userId: "u1",
      role: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
      canonicalRole: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
      scope: {
        universityId: "uni-1",
        collegeId: "col-1",
        departmentIds: ["dept-1"],
        assignedExamIds: ["exam-1"],
      },
    };

    await assert.rejects(
      () => requireCollegeScope({ collegeId: "col-2" })({ user: actor }, {}, () => {}),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => requireUniversityScope({ universityId: "uni-2" })({ user: actor }, {}, () => {}),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => requireDepartmentScope({ departmentId: "dept-2" })({ user: actor }, {}, () => {}),
      (err) => err.statusCode === 403,
    );

    const evalActor = {
      ...actor,
      role: CANONICAL_ROLES.EVALUATOR_MENTOR,
      canonicalRole: CANONICAL_ROLES.EVALUATOR_MENTOR,
    };
    await assert.rejects(
      () => requireAssignmentOwnership({ examId: "exam-99" })({ user: evalActor }, {}, () => {}),
      (err) => err.statusCode === 403,
    );
  });
});
