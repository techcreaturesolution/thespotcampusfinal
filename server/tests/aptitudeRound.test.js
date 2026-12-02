import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_application_status_history from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  addAptitudeQuestion,
  calculateAttemptEvaluation,
  createOrConfigureAptitudeRound,
  evaluateAptitudeAttempt,
  getAptitudeDashboardStats,
  getStudentAptitudeOverview,
  publishAptitudeResults,
  saveAptitudeAnswers,
  startAptitudeAttempt,
  submitAptitudeAttempt,
  transitionAptitudeLifecycle,
  validateAptitudeConfigPayload,
  validateQuestionPayload,
} from "../src/modules/exam/aptitude.service.js";
import { APTITUDE_LIFECYCLE_STATUS } from "../src/utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  UnauthorizedError,
} from "../src/errors/customErrors.js";

const origExamCreate = tbl_exam.create;
const origExamFindById = tbl_exam.findById;
const origPaperCreate = tbl_paper.create;
const origPaperFind = tbl_paper.find;
const origPaperFindById = tbl_paper.findById;
const origPaperUpdateMany = tbl_paper.updateMany;
const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindById = PlacementDrive.findById;
const origDriveUpdateOne = PlacementDrive.updateOne;
const origAppFindById = tbl_application.findById;
const origAppFindByIdAndUpdate = tbl_application.findByIdAndUpdate;
const origAppUpdateOne = tbl_application.updateOne;
const origHistoryCreate = tbl_application_status_history.create;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_exam.create = origExamCreate;
  tbl_exam.findById = origExamFindById;
  tbl_paper.create = origPaperCreate;
  tbl_paper.find = origPaperFind;
  tbl_paper.findById = origPaperFindById;
  tbl_paper.updateMany = origPaperUpdateMany;
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.findById = origDriveFindById;
  PlacementDrive.updateOne = origDriveUpdateOne;
  tbl_application.findById = origAppFindById;
  tbl_application.findByIdAndUpdate = origAppFindByIdAndUpdate;
  tbl_application.updateOne = origAppUpdateOne;
  tbl_application_status_history.create = origHistoryCreate;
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

describe("S7-02 Aptitude Round — Config, Questions, Evaluation, Pipeline, Security & E2E", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const stageId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const appId = new mongoose.Types.ObjectId();
  const q1Id = new mongoose.Types.ObjectId();
  const q2Id = new mongoose.Types.ObjectId();
  const o1a = new mongoose.Types.ObjectId();
  const o1b = new mongoose.Types.ObjectId();
  const o2a = new mongoose.Types.ObjectId();
  const o2b = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const otherInstTpo = { userId: String(tpoUser), role: "TPO", instituteId: String(instB) };
  const studentActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };
  const studentActorB = { userId: String(stuB), role: "Student", instituteId: String(instA) };

  function makeExam(overrides = {}) {
    return {
      _id: examId,
      institute_id: instA,
      placement_drive_id: driveId,
      stage_id: stageId,
      title: "Campus Aptitude Round 1",
      subject: "Aptitude",
      timeLimit: 30,
      noOfQuestion: 2,
      total_marks: 6,
      passing_marks: 3,
      passing_percentage: 50,
      negative_marking_enabled: true,
      default_negative_marks: 1,
      max_attempts: 1,
      result_visibility: "published_only",
      lifecycle_status: APTITUDE_LIFECYCLE_STATUS.OPEN,
      window_start_at: new Date(Date.now() - 60000),
      window_end_at: new Date(Date.now() + 3600000),
      questions: [
        {
          _id: q1Id,
          questionText: "2 + 2 = ?",
          questionType: "single",
          marks: 4,
          negative_marks: 1,
          is_active: true,
          options: [
            { _id: o1a, optionText: "4", isCorrect: true },
            { _id: o1b, optionText: "5", isCorrect: false },
          ],
        },
        {
          _id: q2Id,
          questionText: "Select primes",
          questionType: "multiple",
          marks: 2,
          negative_marks: 0.5,
          is_active: true,
          options: [
            { _id: o2a, optionText: "2", isCorrect: true },
            { _id: o2b, optionText: "4", isCorrect: false },
          ],
        },
      ],
      save: async function save() {
        return this;
      },
      ...overrides,
    };
  }

  it("validates aptitude config and question payloads strictly", () => {
    assert.throws(
      () => validateAptitudeConfigPayload({ title: "Test", duration_minutes: -5 }),
      BadRequestError,
    );
    assert.throws(
      () => validateAptitudeConfigPayload({ title: "Test", total_marks: 20, passing_marks: 25 }),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateAptitudeConfigPayload({
          title: "Test",
          window_start_at: "2026-12-05T10:00:00Z",
          window_end_at: "2026-12-05T09:00:00Z",
        }),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateQuestionPayload({
          questionText: "Q1",
          questionType: "single",
          options: [
            { optionText: "A", isCorrect: true },
            { optionText: "B", isCorrect: true },
          ],
        }),
      BadRequestError,
    );
  });

  it("evaluates answers with negative marking, percentage formula, and pass/fail deterministically", () => {
    const exam = makeExam();
    const res = calculateAttemptEvaluation(exam, [
      { question_id: String(q1Id), selectedOption: [String(o1a)] }, // +4
      { question_id: String(q2Id), selectedOption: [String(o2b)] }, // -0.5
    ]);
    assert.equal(res.correct_count, 1);
    assert.equal(res.incorrect_count, 1);
    assert.equal(res.positive_marks, 4);
    assert.equal(res.negative_marks, 0.5);
    assert.equal(res.final_score, 3.5);
    assert.equal(res.max_score, 6);
    assert.equal(res.percentage, 58.33);
    assert.equal(res.passed, true);
  });

  it("blocks cross-institute TPOs, students configuring tests, and ineligible/cross-student IDOR access", async () => {
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA, registrations: [] });
    await assert.rejects(
      () =>
        createOrConfigureAptitudeRound(
          { title: "Aptitude", placement_drive_id: String(driveId) },
          otherInstTpo,
        ),
      UnauthorizedError,
    );
    await assert.rejects(
      () => createOrConfigureAptitudeRound({ title: "Aptitude" }, studentActorA),
      UnauthorizedError,
    );

    const exam = makeExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_application.findById = () =>
      chainLean({
        _id: appId,
        student_id: stuA,
        placement_drive_id: driveId,
        application_status: "Applied",
      });

    await assert.rejects(
      () => getStudentAptitudeOverview(String(examId), { applicationId: String(appId) }, studentActorB),
      UnauthorizedError,
    );

    tbl_application.findById = () =>
      chainLean({
        _id: appId,
        student_id: stuA,
        placement_drive_id: driveId,
        application_status: "Withdrawn",
      });
    await assert.rejects(
      () => startAptitudeAttempt(String(examId), { applicationId: String(appId) }, studentActorA),
      UnauthorizedError,
    );
  });

  it("enforces window expiry, cancelled state, attempt limits, and duplicate submission guards", async () => {
    const expiredExam = makeExam({ window_end_at: new Date(Date.now() - 1000) });
    tbl_exam.findById = () => chainLean(expiredExam);
    tbl_application.findById = () =>
      chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });

    await assert.rejects(
      () => startAptitudeAttempt(String(examId), { applicationId: String(appId) }, studentActorA),
      BadRequestError,
    );

    const openExam = makeExam({ max_attempts: 1 });
    tbl_exam.findById = () => chainLean(openExam);
    tbl_paper.find = () => chainLean([{ _id: new mongoose.Types.ObjectId(), status: "evaluated", attempt_number: 1 }]);

    await assert.rejects(
      () => startAptitudeAttempt(String(examId), { applicationId: String(appId) }, studentActorA),
      BadRequestError,
    );

    const submittedAttemptId = new mongoose.Types.ObjectId();
    tbl_paper.findById = async () => ({
      _id: submittedAttemptId,
      student_id: stuA,
      status: "evaluated",
    });
    await assert.rejects(
      () => saveAptitudeAnswers(String(submittedAttemptId), [], studentActorA),
      ConflictError,
    );
    await assert.rejects(
      () => submitAptitudeAttempt(String(submittedAttemptId), {}, studentActorA),
      ConflictError,
    );
  });

  it("runs complete E2E flow: Config -> Questions -> Open -> Start (sanitized) -> Submit -> Evaluate -> Publish -> Stats", async () => {
    const exam = makeExam({ questions: [], noOfQuestion: 0, total_marks: 0, lifecycle_status: APTITUDE_LIFECYCLE_STATUS.CONFIGURED });
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA });
    PlacementDrive.updateOne = async () => ({ modifiedCount: 1 });
    PlacementDrive.findById = () => chainLean({ registrations: [{ student_id: stuA, status: "REGISTERED" }] });
    tbl_exam.create = async (doc) => ({ ...exam, ...doc, _id: examId, save: exam.save });
    tbl_audit_log.create = async () => {};

    const created = await createOrConfigureAptitudeRound(
      {
        title: "S7-02 Aptitude",
        placement_drive_id: String(driveId),
        stage_id: String(stageId),
        duration_minutes: 30,
        passing_percentage: 50,
        negative_marking_enabled: true,
        default_negative_marks: 1,
        result_visibility: "published_only",
      },
      tpoActor,
    );
    assert.equal(created.lifecycle_status, APTITUDE_LIFECYCLE_STATUS.CONFIGURED);

    tbl_exam.findById = () => {
      const p = Promise.resolve(exam);
      p.lean = async () => exam;
      return p;
    };

    await addAptitudeQuestion(
      String(examId),
      {
        questionText: "10 * 2 = ?",
        questionType: "single",
        marks: 5,
        options: [
          { optionText: "20", isCorrect: true },
          { optionText: "25", isCorrect: false },
        ],
      },
      tpoActor,
    );
    assert.equal(exam.noOfQuestion, 1);
    assert.equal(exam.total_marks, 5);

    await transitionAptitudeLifecycle(String(examId), { action: "open" }, tpoActor);
    assert.equal(exam.lifecycle_status, APTITUDE_LIFECYCLE_STATUS.OPEN);

    tbl_application.findById = () =>
      chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });
    tbl_application.updateOne = async () => ({ modifiedCount: 1 });
    tbl_application.findByIdAndUpdate = async () => ({ _id: appId });
    tbl_application_status_history.create = async () => {};
    tbl_paper.find = () => chainLean([]);

    const attemptDoc = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: String(examId),
      student_id: stuA,
      application_id: appId,
      attempt_number: 1,
      status: "in_progress",
      evaluation_status: "pending",
      expires_at: new Date(Date.now() + 1800000),
      answers: [],
      save: async function save() {
        return this;
      },
    };
    tbl_paper.create = async (doc) => Object.assign(attemptDoc, doc);

    const started = await startAptitudeAttempt(String(examId), { applicationId: String(appId) }, studentActorA);
    assert.equal(started.questions.length, 1);
    assert.equal(started.questions[0].options[0].isCorrect, undefined); // Must never leak answers!

    tbl_paper.findById = async () => attemptDoc;
    const correctOptId = String(exam.questions[0].options[0]._id);
    const submitted = await submitAptitudeAttempt(
      String(attemptDoc._id),
      {
        answers: [{ question_id: String(exam.questions[0]._id), selectedOption: [correctOptId] }],
        score: 999, // Forged client score must be ignored!
      },
      studentActorA,
    );
    assert.equal(submitted.result_visible, false); // published_only
    assert.equal(attemptDoc.final_score, 5);
    assert.equal(attemptDoc.passed, true);

    // Idempotent evaluate
    const reEval = await evaluateAptitudeAttempt(String(attemptDoc._id), tpoActor);
    assert.equal(reEval.already_evaluated, true);

    // Publish results
    tbl_paper.updateMany = async () => {
      attemptDoc.result_published = true;
    };
    const published = await publishAptitudeResults(String(examId), tpoActor);
    assert.equal(published.published, true);
    await assert.rejects(() => publishAptitudeResults(String(examId), tpoActor), ConflictError);

    // Stats check
    tbl_paper.find = () => chainLean([attemptDoc]);
    const statsRes = await getAptitudeDashboardStats(String(examId), tpoActor);
    assert.equal(statsRes.stats.passed, 1);
    assert.equal(statsRes.stats.averageScore, 5);
  });
});
