import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_prep_question from "../src/modules/preparation/question/question.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  tbl_trainer_profile,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_program,
} from "../src/modules/training/training.model.js";
import {
  addOrImportQuestionsToTrainingAssessment,
  assignTrainingAssessment,
  cancelTrainingAssessment,
  createTrainingAssessment,
  evaluateTrainingAssessmentAttempt,
  getStudentTrainingAssessments,
  getTrainingAssessmentAnalytics,
  publishTrainingAssessment,
  publishTrainingAssessmentResults,
  saveTrainingAssessmentAnswers,
  scheduleTrainingAssessment,
  startTrainingAssessmentAttempt,
  submitTrainingAssessmentAttempt,
} from "../src/modules/training/trainingAssessment.service.js";
import { APTITUDE_LIFECYCLE_STATUS } from "../src/utils/constants.js";

function makeChain(result) {
  const c = {
    populate() { return c; },
    sort() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) { return Promise.resolve(result).then(onFulfilled, onRejected); },
  };
  return c;
}

async function withMocks(mocks, fn) {
  const saved = [];
  for (const [obj, key, impl] of mocks) {
    saved.push([obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
    obj[key] = impl;
  }
  try {
    return await fn();
  } finally {
    for (const [obj, key, desc] of saved.reverse()) {
      if (desc) Object.defineProperty(obj, key, desc);
      else delete obj[key];
    }
  }
}

describe("S12-07 Training Assessment Management", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const coordA = new mongoose.Types.ObjectId();
  const trainerA = new mongoose.Types.ObjectId();
  const trainerOther = new mongoose.Types.ObjectId();
  const progA = new mongoose.Types.ObjectId();
  const progOther = new mongoose.Types.ObjectId();
  const batchA = new mongoose.Types.ObjectId();
  const student1 = new mongoose.Types.ObjectId();
  const student2 = new mongoose.Types.ObjectId();
  const studentUnenrolled = new mongoose.Types.ObjectId();

  it("creates assessment, imports from Question Bank without duplicating, assigns batch/students, and detects schedule conflicts", async () => {
    const batchDoc = {
      _id: batchA,
      program_id: progA,
      institute_id: instA,
      assigned_trainer_id: trainerA,
      assigned_trainer_ids: [trainerA],
      is_deleted: false,
    };
    const qbId = new mongoose.Types.ObjectId();
    let examDoc = null;
    const notifs = [];

    await withMocks(
      [
        [tbl_training_program, "findById", () => makeChain({ _id: progA, institute_id: instA, is_deleted: false })],
        [tbl_training_batch, "findById", () => makeChain(batchDoc)],
        [tbl_trainer_profile, "find", () => makeChain([])],
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async (n) => { notifs.push(n); return n; }],
        [
          tbl_exam,
          "create",
          async (d) => {
            examDoc = { _id: new mongoose.Types.ObjectId(), ...d, questions: d.questions || [], source_question_bank_ids: [], assigned_candidate_ids: [], save: async () => {} };
            return examDoc;
          },
        ],
        [tbl_exam, "findById", () => makeChain(examDoc)],
        [
          tbl_exam,
          "find",
          (q) => {
            if (q && q._id && q._id.$ne) {
              return makeChain([{ _id: new mongoose.Types.ObjectId(), title: "Existing Conflict Quiz" }]);
            }
            return makeChain([]);
          },
        ],
        [
          tbl_prep_question,
          "find",
          () =>
            makeChain([
              {
                _id: qbId,
                question_text: "What is O(1) lookup?",
                options: [{ text: "HashMap", is_correct: true }, { text: "LinkedList", is_correct: false }],
                correct_option_index: 0,
                difficulty: "easy",
              },
            ]),
        ],
        [
          tbl_training_enrollment,
          "find",
          () =>
            makeChain([
              { batch_id: batchA, student_id: student1, status: "ENROLLED" },
              { batch_id: batchA, student_id: student2, status: "ACTIVE" },
            ]),
        ],
      ],
      async () => {
        // Invalid marks configuration
        await assert.rejects(
          () =>
            createTrainingAssessment(
              { title: "Bad Marks", total_marks: 50, passing_marks: 60 },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        // Invalid batch/program relationship
        await assert.rejects(
          () =>
            createTrainingAssessment(
              { title: "Mismatch", training_program_id: progOther, training_batch_id: batchA, total_marks: 100 },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        // Unauthorized trainer blocked
        await assert.rejects(
          () =>
            createTrainingAssessment(
              { title: "Unauth", training_program_id: progA, training_batch_id: batchA, total_marks: 100 },
              { userId: trainerOther, role: "Faculty", instituteId: instA },
            ),
          (err) => err.statusCode === 403,
        );

        // Valid creation
        const created = await createTrainingAssessment(
          {
            title: "DSA Module Quiz",
            training_program_id: progA,
            training_batch_id: batchA,
            training_category: "MODULE_ASSESSMENT",
            duration_minutes: 30,
            total_marks: 20,
            passing_marks: 10,
          },
          { userId: trainerA, role: "Faculty", instituteId: instA },
        );
        assert.equal(created.module_scope, "TRAINING");
        assert.equal(created.lifecycle_status, APTITUDE_LIFECYCLE_STATUS.CONFIGURED);

        // Import from Question Bank twice -> deduplicated
        const imp1 = await addOrImportQuestionsToTrainingAssessment(
          created._id,
          { from_question_bank: true, marks_per_question: 10 },
          { userId: trainerA, role: "Faculty", instituteId: instA },
        );
        assert.equal(imp1.addedCount, 1);
        const imp2 = await addOrImportQuestionsToTrainingAssessment(
          created._id,
          { from_question_bank: true, marks_per_question: 10 },
          { userId: trainerA, role: "Faculty", instituteId: instA },
        );
        assert.equal(imp2.addedCount, 0);

        // Unenrolled student rejected
        await assert.rejects(
          () =>
            assignTrainingAssessment(
              created._id,
              { batch_id: batchA, student_ids: [studentUnenrolled] },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        // Assign to batch
        const assigned = await assignTrainingAssessment(
          created._id,
          { batch_id: batchA },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(assigned.assignedCount, 2);
        assert.equal(notifs.length, 2);

        // Scheduling conflict detected
        await assert.rejects(
          () =>
            scheduleTrainingAssessment(
              created._id,
              { window_start_at: "2026-12-10T10:00:00Z", window_end_at: "2026-12-10T11:00:00Z" },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 409,
        );
      },
    );
  });

  it("enforces attempt limits, answer key protection, auto + manual/rubric evaluation, result publication, analytics, and IDOR", async () => {
    const examId = new mongoose.Types.ObjectId();
    const q1Id = new mongoose.Types.ObjectId();
    const q2Id = new mongoose.Types.ObjectId();
    const examDoc = {
      _id: examId,
      institute_id: instA,
      module_scope: "TRAINING",
      training_program_id: progA,
      training_batch_id: batchA,
      training_batch_ids: [batchA],
      title: "Full Stack Practical & Quiz",
      training_category: "FINAL_TRAINING",
      evaluation_method: "HYBRID",
      timeLimit: 60,
      total_marks: 30,
      passing_marks: 15,
      negative_marking_enabled: true,
      default_negative_marks: 2,
      max_attempts: 1,
      window_start_at: new Date("2026-12-01T00:00:00Z"),
      window_end_at: new Date("2026-12-30T00:00:00Z"),
      result_visibility: "PUBLISHED_ONLY",
      lifecycle_status: APTITUDE_LIFECYCLE_STATUS.CONFIGURED,
      assigned_candidate_ids: [student1],
      questions: [
        {
          _id: q1Id,
          questionText: "HTTP 201 means?",
          questionType: "single",
          marks: 10,
          is_active: true,
          options: [
            { _id: new mongoose.Types.ObjectId(), optionText: "Created", isCorrect: true },
            { _id: new mongoose.Types.ObjectId(), optionText: "OK", isCorrect: false },
          ],
        },
        {
          _id: q2Id,
          questionText: "Explain REST idempotency",
          questionType: "descriptive",
          marks: 20,
          is_active: true,
          options: [],
        },
      ],
      save: async () => {},
    };

    const papers = [];
    await withMocks(
      [
        [tbl_exam, "findById", () => makeChain(examDoc)],
        [tbl_exam, "find", () => makeChain([examDoc])],
        [tbl_training_batch, "findById", () => makeChain({ _id: batchA, program_id: progA, institute_id: instA, assigned_trainer_id: trainerA, is_deleted: false })],
        [tbl_training_batch, "find", () => makeChain([{ _id: batchA, batch_name: "Batch A" }])],
        [tbl_trainer_profile, "find", () => makeChain([])],
        [tbl_notification, "create", async () => ({})],
        [tbl_paper, "find", () => makeChain(papers)],
        [tbl_paper, "findById", (id) => makeChain(papers.find((p) => String(p._id) === String(id)) || null)],
        [
          tbl_paper,
          "create",
          async (d) => { const doc = { _id: new mongoose.Types.ObjectId(), ...d, save: async () => {} }; papers.push(doc); return doc; },
        ],
        [
          tbl_paper,
          "updateMany",
          async (_q, u) => {
            for (const p of papers) {
              if (p.evaluation_status === "evaluated") {
                p.result_published = u.$set.result_published;
                p.result_published_at = u.$set.result_published_at;
              }
            }
          },
        ],
      ],
      async () => {
        await publishTrainingAssessment(examId, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(examDoc.lifecycle_status, APTITUDE_LIFECYCLE_STATUS.PUBLISHED);

        // Student1 views assessments -> answer keys stripped!
        const stuView = await getStudentTrainingAssessments({ userId: student1, role: "Student" }, new Date("2026-12-10T00:00:00Z"));
        assert.equal(stuView.assessments.length, 1);
        assert.equal(stuView.assessments[0].questions[0].options[0].isCorrect, undefined);

        // Unassigned student2 cannot start
        await assert.rejects(
          () => startTrainingAssessmentAttempt(examId, { userId: student2, role: "Student" }, new Date("2026-12-10T00:00:00Z")),
          (err) => err.statusCode === 403,
        );

        // Student1 starts attempt
        const started = await startTrainingAssessmentAttempt(examId, { userId: student1, role: "Student" }, new Date("2026-12-10T00:00:00Z"));
        const attemptId = started.attempt._id;

        // Duplicate active attempt blocked
        await assert.rejects(
          () => startTrainingAssessmentAttempt(examId, { userId: student1, role: "Student" }, new Date("2026-12-10T00:05:00Z")),
          (err) => err.statusCode === 409,
        );

        // Student2 cannot save answers on student1's attempt (IDOR)
        await assert.rejects(
          () => saveTrainingAssessmentAnswers(attemptId, [], { userId: student2, role: "Student" }),
          (err) => err.statusCode === 403,
        );

        // Student1 saves & submits (q1 correct = 10 marks, q2 pending manual)
        const submitted = await submitTrainingAssessmentAttempt(
          attemptId,
          {
            answers: [
              { question_id: String(q1Id), selectedOption: ["Created"] },
              { question_id: String(q2Id), text_answer: "PUT/DELETE are idempotent" },
            ],
          },
          { userId: student1, role: "Student" },
          new Date("2026-12-10T00:20:00Z"),
        );
        assert.equal(submitted.positive_marks, 10);
        assert.equal(submitted.evaluation_status, "pending");

        // Attempt limit (max_attempts=1) enforced
        await assert.rejects(
          () => startTrainingAssessmentAttempt(examId, { userId: student1, role: "Student" }, new Date("2026-12-10T00:25:00Z")),
          (err) => err.statusCode === 403,
        );

        // Cannot publish results while manual evaluation is pending
        await assert.rejects(
          () => publishTrainingAssessmentResults(examId, {}, { userId: coordA, role: "TPO", instituteId: instA }),
          (err) => err.statusCode === 400,
        );

        // Marks > max_marks rejected
        await assert.rejects(
          () =>
            evaluateTrainingAssessmentAttempt(
              attemptId,
              { manual_evaluations: [{ question_id: String(q2Id), marks_awarded: 25, max_marks: 20 }] },
              { userId: trainerA, role: "Faculty", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        // Trainer evaluates manually (16/20 -> total 26/30)
        const evaluated = await evaluateTrainingAssessmentAttempt(
          attemptId,
          {
            manual_evaluations: [{ question_id: String(q2Id), marks_awarded: 16, max_marks: 20, remarks: "Clear" }],
            trainer_feedback: "Well explained",
            publish_results: false,
          },
          { userId: trainerA, role: "Faculty", instituteId: instA },
        );
        assert.equal(evaluated.final_score, 26);
        assert.equal(evaluated.passed, true);

        // Unpublished marks hidden from student
        const hiddenView = await getStudentTrainingAssessments({ userId: student1, role: "Student" }, new Date("2026-12-10T00:30:00Z"));
        assert.equal(hiddenView.assessments[0].latest_attempt.final_score, null);

        // Publish results -> student sees score & feedback
        const pubRes = await publishTrainingAssessmentResults(examId, {}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(pubRes.publishedCount, 1);

        const visibleView = await getStudentTrainingAssessments({ userId: student1, role: "Student" }, new Date("2026-12-10T00:35:00Z"));
        assert.equal(visibleView.assessments[0].latest_attempt.final_score, 26);
        assert.equal(visibleView.assessments[0].latest_attempt.trainer_feedback, "Well explained");

        // Analytics accurate
        const analytics = await getTrainingAssessmentAnalytics({}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(analytics.overview.total_assessments, 1);
        assert.equal(analytics.overview.pass_percentage, 100);
        assert.equal(analytics.overview.average_marks, 26);
        assert.equal(analytics.batch_analytics.length, 1);
        assert.equal(analytics.student_analytics.length, 1);

        // Cross-institute cancel blocked
        await assert.rejects(
          () => cancelTrainingAssessment(examId, "Test", { userId: coordA, role: "TPO", instituteId: instB }),
          (err) => err.statusCode === 403,
        );
      },
    );
  });
});
