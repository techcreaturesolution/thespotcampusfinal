import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_evaluator_assignment from "../src/modules/interview/evaluatorAssignment.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  configureFeedbackTemplate,
  consolidatePanelFeedback,
  getManagerFeedbackDashboard,
  getStudentPublishedFeedback,
  publishFeedback,
  reviewFeedback,
  saveOrSubmitFeedback,
} from "../src/modules/interview/interviewFeedback.service.js";
import { FEEDBACK_STATUS, FEEDBACK_VISIBILITY, HR_RECOMMENDATION } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, UnauthorizedError } from "../src/errors/customErrors.js";

const origFeedbackFind = tbl_interview_feedback.find;
const origFeedbackFindOne = tbl_interview_feedback.findOne;
const origFeedbackFindById = tbl_interview_feedback.findById;
const origFeedbackCreate = tbl_interview_feedback.create;
const origInterviewFindById = tbl_interview.findById;
const origExamFindById = tbl_exam.findById;
const origAssignFindOne = tbl_evaluator_assignment.findOne;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_interview_feedback.find = origFeedbackFind;
  tbl_interview_feedback.findOne = origFeedbackFindOne;
  tbl_interview_feedback.findById = origFeedbackFindById;
  tbl_interview_feedback.create = origFeedbackCreate;
  tbl_interview.findById = origInterviewFindById;
  tbl_exam.findById = origExamFindById;
  tbl_evaluator_assignment.findOne = origAssignFindOne;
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
    lean: async () => value,
  };
}

describe("S7-10 Interview Feedback — Lifecycle, Templates, Privacy, Consolidation, Versioning & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const eval1Id = new mongoose.Types.ObjectId();
  const eval2Id = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  const fb1Id = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const otherInstTpo = { userId: String(tpoUser), role: "TPO", instituteId: String(instB) };
  const eval1Actor = { userId: String(eval1Id), role: "Recruiter", instituteId: String(instA) };
  const eval2Actor = { userId: String(eval2Id), role: "Recruiter", instituteId: String(instA) };
  const studentActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };
  const studentActorB = { userId: String(stuB), role: "Student", instituteId: String(instA) };

  function makeExam(overrides = {}) {
    return {
      _id: examId,
      institute_id: instA,
      title: "HR Interview",
      feedback_template: {
        categories: ["COMMUNICATION", "CULTURE_FIT"],
        required_fields: ["strengths", "overall_comments"],
        auto_publish: false,
        require_completed_interview: true,
        deadline_hours_after_interview: 24,
      },
      exam_version: 1,
      save: async function save() {
        return this;
      },
      ...overrides,
    };
  }

  function makeSession(overrides = {}) {
    return {
      _id: sessionId,
      institute_id: instA,
      exam_id: examId,
      student_id: stuA,
      session_lifecycle: "COMPLETED",
      status: "completed",
      interviewers: [{ user_id: eval1Id }],
      ...overrides,
    };
  }

  it("enforces interview completion dependency, required template fields, and unauthorized evaluator blocks", async () => {
    const exam = makeExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_interview.findById = () => chainLean(makeSession({ session_lifecycle: "SCHEDULED", status: "scheduled" }));
    tbl_evaluator_assignment.findOne = () => chainLean(null);

    // Unassigned evaluator blocked (IDOR)
    await assert.rejects(
      () =>
        saveOrSubmitFeedback(
          String(sessionId),
          { action: "submit", strengths: "Good", overall_comments: "Nice" },
          eval2Actor,
        ),
      UnauthorizedError,
    );

    // Incomplete interview cannot receive final submission
    await assert.rejects(
      () =>
        saveOrSubmitFeedback(
          String(sessionId),
          { action: "submit", strengths: "Good", overall_comments: "Nice" },
          eval1Actor,
        ),
      BadRequestError,
    );

    // Missing required field rejected
    tbl_interview.findById = () => chainLean(makeSession());
    await assert.rejects(
      () => saveOrSubmitFeedback(String(sessionId), { action: "submit", strengths: "Good" }, eval1Actor),
      BadRequestError,
    );
  });

  it("supports idempotent draft/submit, versioning, TPO review/publish, panel consolidation, and strict student privacy", async () => {
    const exam = makeExam();
    const session = makeSession();
    tbl_exam.findById = () => {
      const p = Promise.resolve(exam);
      p.lean = async () => exam;
      return p;
    };
    tbl_interview.findById = () => chainLean(session);
    tbl_audit_log.create = async () => {};

    await configureFeedbackTemplate(
      String(examId),
      { categories: ["COMMUNICATION", "CONFIDENCE"], required_fields: ["strengths", "overall_comments"] },
      tpoActor,
    );
    assert.equal(exam.feedback_template.categories[1], "CONFIDENCE");

    const fbDoc = {
      _id: fb1Id,
      institute_id: instA,
      exam_id: examId,
      session_id: sessionId,
      student_id: stuA,
      evaluator_id: eval1Id,
      is_consolidated: false,
      status: FEEDBACK_STATUS.DRAFT,
      visibility: FEEDBACK_VISIBILITY.INTERNAL_ONLY,
      feedback_version: 1,
      version_history: [],
      save: async function save() {
        return this;
      },
    };
    tbl_interview_feedback.findOne = () => {
      const p = Promise.resolve(null);
      p.lean = async () => null;
      return p;
    };
    tbl_interview_feedback.create = async (doc) => Object.assign(fbDoc, doc);

    // Save draft
    const drafted = await saveOrSubmitFeedback(
      String(sessionId),
      {
        action: "draft",
        strengths: "Clear speaker",
        internal_notes: { observations: "CONFIDENTIAL_OBSERVATION" },
      },
      eval1Actor,
    );
    assert.equal(drafted.feedback.status, FEEDBACK_STATUS.DRAFT);

    // Submit with version increment
    tbl_interview_feedback.findOne = () => {
      const p = Promise.resolve(fbDoc);
      p.lean = async () => null;
      return p;
    };
    await assert.rejects(
      () =>
        saveOrSubmitFeedback(
          String(sessionId),
          { action: "submit", strengths: "Clear", overall_comments: "Solid", expected_version: 99 },
          eval1Actor,
        ),
      ConflictError,
    );

    const submitted = await saveOrSubmitFeedback(
      String(sessionId),
      {
        action: "submit",
        strengths: "Clear speaker",
        improvement_areas: "Deepen system design",
        overall_comments: "Strong candidate",
        recommendation: HR_RECOMMENDATION.RECOMMEND,
        category_ratings: [{ category: "COMMUNICATION", rating: 4, max_rating: 5 }],
        internal_notes: { observations: "CONFIDENTIAL_OBSERVATION" },
        expected_version: 1,
      },
      eval1Actor,
    );
    assert.equal(submitted.feedback.status, FEEDBACK_STATUS.SUBMITTED);
    assert.equal(submitted.feedback.feedback_version, 2);

    // Student cannot see unapproved/unpublished feedback
    tbl_interview_feedback.find = () => chainLean([]);
    const beforePub = await getStudentPublishedFeedback(String(sessionId), studentActorA);
    assert.equal(beforePub.feedbacks.length, 0);

    // Cross-student & cross-institute blocked
    await assert.rejects(() => getStudentPublishedFeedback(String(sessionId), studentActorB), UnauthorizedError);
    await assert.rejects(() => getManagerFeedbackDashboard(String(examId), otherInstTpo), UnauthorizedError);

    // TPO approves & publishes
    tbl_interview_feedback.findById = async () => fbDoc;
    await reviewFeedback(String(fb1Id), { action: "approve" }, tpoActor);
    assert.equal(fbDoc.status, FEEDBACK_STATUS.APPROVED);

    await publishFeedback(String(fb1Id), {}, tpoActor);
    assert.equal(fbDoc.status, FEEDBACK_STATUS.PUBLISHED);
    assert.equal(fbDoc.visibility, FEEDBACK_VISIBILITY.PUBLISHED);

    // Student sees published feedback WITHOUT internal_notes, recommendation, or evaluator_id!
    tbl_interview_feedback.find = () => chainLean([fbDoc]);
    const studentView = await getStudentPublishedFeedback(String(sessionId), studentActorA);
    assert.equal(studentView.feedbacks.length, 1);
    assert.equal(studentView.feedbacks[0].strengths, "Clear speaker");
    assert.equal(studentView.feedbacks[0].internal_notes, undefined);
    assert.equal(studentView.feedbacks[0].recommendation, undefined);
    assert.equal(studentView.feedbacks[0].evaluator_id, undefined);

    // Panel consolidation preserves individual feedback
    tbl_interview_feedback.create = async (doc) => ({ ...doc, _id: new mongoose.Types.ObjectId() });
    const consolidated = await consolidatePanelFeedback(String(sessionId), { overall_comments: "Panel agrees: hire" }, tpoActor);
    assert.equal(consolidated.is_consolidated, true);
    assert.equal(consolidated.source_feedback_ids.length, 1);

    const mgrDash = await getManagerFeedbackDashboard(String(examId), tpoActor);
    assert.equal(mgrDash.stats.published, 1);
  });
});
