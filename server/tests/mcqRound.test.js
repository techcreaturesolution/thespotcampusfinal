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
  createOrConfigureAptitudeRound,
  getAptitudeDashboardStats,
  importQuestionsFromExistingTest,
  reorderAptitudeQuestions,
  saveAptitudeAnswers,
  submitAptitudeAttempt,
  toggleAptitudeQuestionActive,
  updateAptitudeRoundConfig,
  validateQuestionPayload,
} from "../src/modules/exam/aptitude.service.js";
import { APTITUDE_LIFECYCLE_STATUS } from "../src/utils/constants.js";
import { BadRequestError, UnauthorizedError } from "../src/errors/customErrors.js";

const origExamCreate = tbl_exam.create;
const origExamFindById = tbl_exam.findById;
const origPaperFind = tbl_paper.find;
const origPaperFindById = tbl_paper.findById;
const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindById = PlacementDrive.findById;
const origDriveUpdateOne = PlacementDrive.updateOne;
const origAppFindByIdAndUpdate = tbl_application.findByIdAndUpdate;
const origHistoryCreate = tbl_application_status_history.create;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_exam.create = origExamCreate;
  tbl_exam.findById = origExamFindById;
  tbl_paper.find = origPaperFind;
  tbl_paper.findById = origPaperFindById;
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.findById = origDriveFindById;
  PlacementDrive.updateOne = origDriveUpdateOne;
  tbl_application.findByIdAndUpdate = origAppFindByIdAndUpdate;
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

describe("S7-03 MCQ Round — Question Rules, Bank Reuse, Analytics, Progression & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const stageMcqId = new mongoose.Types.ObjectId();
  const stageNextId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const sourceExamId = new mongoose.Types.ObjectId();
  const appId = new mongoose.Types.ObjectId();
  const q1Id = new mongoose.Types.ObjectId();
  const q2Id = new mongoose.Types.ObjectId();
  const o1a = new mongoose.Types.ObjectId();
  const o1b = new mongoose.Types.ObjectId();
  const o2a = new mongoose.Types.ObjectId();
  const o2b = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const studentActor = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  function makeMcqExam(overrides = {}) {
    return {
      _id: examId,
      institute_id: instA,
      placement_drive_id: driveId,
      stage_id: stageMcqId,
      assessment_kind: "MCQ",
      title: "Core CS MCQ Round",
      subject: "MCQ",
      timeLimit: 20,
      noOfQuestion: 2,
      total_marks: 4,
      passing_marks: 2,
      passing_percentage: 50,
      negative_marking_enabled: true,
      default_negative_marks: 0.5,
      max_attempts: 1,
      auto_submit_on_timeout: true,
      lifecycle_status: APTITUDE_LIFECYCLE_STATUS.OPEN,
      questions: [
        {
          _id: q1Id,
          questionText: "HTTP 403 means?",
          questionType: "single",
          marks: 2,
          negative_marks: 0.5,
          order: 1,
          is_active: true,
          options: [
            { _id: o1a, optionText: "Forbidden", isCorrect: true },
            { _id: o1b, optionText: "Created", isCorrect: false },
          ],
        },
        {
          _id: q2Id,
          questionText: "Default HTTPS port?",
          questionType: "single",
          marks: 2,
          negative_marks: 0.5,
          order: 2,
          is_active: true,
          options: [
            { _id: o2a, optionText: "443", isCorrect: true },
            { _id: o2b, optionText: "80", isCorrect: false },
          ],
        },
      ],
      save: async function save() {
        return this;
      },
      ...overrides,
    };
  }

  it("rejects duplicate options and invalid single-answer MCQ options", () => {
    assert.throws(
      () =>
        validateQuestionPayload({
          questionText: "Duplicate test?",
          questionType: "single",
          options: [
            { optionText: "Same", isCorrect: true },
            { optionText: "same", isCorrect: false },
          ],
        }),
      BadRequestError,
    );
  });

  it("supports MCQ config update, question reorder, activate/deactivate, and cross-institute-safe bank import", async () => {
    const exam = makeMcqExam();
    tbl_audit_log.create = async () => {};
    tbl_exam.findById = (id) => {
      if (String(id) === String(sourceExamId)) {
        return chainLean({
          _id: sourceExamId,
          institute_id: instA,
          questions: [
            {
              _id: new mongoose.Types.ObjectId(),
              questionText: "Imported Q",
              questionType: "single",
              marks: 3,
              is_active: true,
              options: [
                { optionText: "Yes", isCorrect: true },
                { optionText: "No", isCorrect: false },
              ],
            },
          ],
        });
      }
      const p = Promise.resolve(exam);
      p.lean = async () => exam;
      return p;
    };

    const updated = await updateAptitudeRoundConfig(String(examId), { title: "Updated MCQ", timeLimit: 25 }, tpoActor);
    assert.equal(updated.title, "Updated MCQ");
    assert.equal(updated.timeLimit, 25);

    await reorderAptitudeQuestions(String(examId), [String(q2Id), String(q1Id)], tpoActor);
    assert.equal(String(exam.questions[0]._id), String(q2Id));
    assert.equal(exam.questions[0].order, 1);

    await toggleAptitudeQuestionActive(String(examId), String(q2Id), false, tpoActor);
    assert.equal(exam.noOfQuestion, 1);
    assert.equal(exam.total_marks, 2);

    await importQuestionsFromExistingTest(String(examId), String(sourceExamId), [], tpoActor);
    assert.equal(exam.questions.length, 3);
    assert.equal(exam.noOfQuestion, 2);

    // Cross-institute question bank import must fail
    tbl_exam.findById = (id) => {
      if (String(id) === String(sourceExamId)) {
        return chainLean({ _id: sourceExamId, institute_id: instB, questions: [] });
      }
      return Promise.resolve(exam);
    };
    await assert.rejects(
      () => importQuestionsFromExistingTest(String(examId), String(sourceExamId), [], tpoActor),
      UnauthorizedError,
    );
  });

  it("rejects invalid question/option IDs, multi-select on single-answer MCQ, and auto-submits expired attempts", async () => {
    const exam = makeMcqExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_audit_log.create = async () => {};

    const activeAttempt = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: String(examId),
      student_id: stuA,
      status: "in_progress",
      expires_at: new Date(Date.now() + 600000),
      answers: [],
      save: async function save() {
        return this;
      },
    };
    tbl_paper.findById = async () => activeAttempt;

    // Multi-select on single-answer MCQ rejected
    await assert.rejects(
      () =>
        saveAptitudeAnswers(
          String(activeAttempt._id),
          [{ question_id: String(q1Id), selectedOption: [String(o1a), String(o1b)] }],
          studentActor,
        ),
      BadRequestError,
    );

    // Foreign option rejected
    await assert.rejects(
      () =>
        saveAptitudeAnswers(
          String(activeAttempt._id),
          [{ question_id: String(q1Id), selectedOption: ["forged_option_id"] }],
          studentActor,
        ),
      BadRequestError,
    );

    // Expired attempt auto-submits on save attempt
    activeAttempt.expires_at = new Date(Date.now() - 5000);
    await assert.rejects(
      () => saveAptitudeAnswers(String(activeAttempt._id), [], studentActor),
      BadRequestError,
    );
    assert.equal(activeAttempt.status, "evaluated");
    assert.equal(activeAttempt.submission_reason, "timeout");
  });

  it("progresses to next configured S7-01 stage on MCQ pass and computes question analytics", async () => {
    const exam = makeMcqExam();
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA });
    PlacementDrive.findById = () =>
      chainLean({
        recruitment_stages: [
          { stage_id: stageMcqId, name: "MCQ Round", order: 1, active: true },
          { stage_id: stageNextId, name: "Technical Panel", order: 2, active: true },
        ],
        registrations: [{ student_id: stuA, status: "REGISTERED" }],
      });

    let driveUpdateSet = null;
    let historyNewStatus = null;
    PlacementDrive.updateOne = async (_filter, update) => {
      driveUpdateSet = update.$set;
      return { modifiedCount: 1 };
    };
    tbl_application.findByIdAndUpdate = async () => ({ _id: appId });
    tbl_application_status_history.create = async (doc) => {
      historyNewStatus = doc.new_status;
    };
    tbl_audit_log.create = async () => {};
    tbl_exam.create = async (doc) => ({ ...exam, ...doc });
    tbl_exam.findById = () => chainLean(exam);

    const created = await createOrConfigureAptitudeRound(
      { title: "Core CS MCQ Round", assessment_kind: "MCQ", placement_drive_id: String(driveId), stage_id: String(stageMcqId) },
      tpoActor,
    );
    assert.equal(created.assessment_kind, "MCQ");

    const attemptDoc = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: String(examId),
      student_id: stuA,
      application_id: appId,
      status: "in_progress",
      expires_at: new Date(Date.now() + 600000),
      answers: [],
      save: async function save() {
        return this;
      },
    };
    tbl_paper.findById = async () => attemptDoc;

    await submitAptitudeAttempt(
      String(attemptDoc._id),
      {
        answers: [
          { question_id: String(q1Id), selectedOption: [String(o1a)] },
          { question_id: String(q2Id), selectedOption: [String(o2a)] },
        ],
      },
      studentActor,
    );

    assert.equal(historyNewStatus, "MCQ_COMPLETED");
    assert.equal(String(driveUpdateSet["registrations.$.current_stage_id"]), String(stageNextId));
    assert.equal(driveUpdateSet["registrations.$.current_stage"], "Technical Panel");

    tbl_paper.find = () => chainLean([attemptDoc]);
    const statsRes = await getAptitudeDashboardStats(String(examId), tpoActor);
    assert.equal(statsRes.stats.passPercentage, 100);
    assert.equal(statsRes.questionAnalytics.length, 2);
    assert.equal(statsRes.questionAnalytics[0].accuracyPercentage, 100);
  });
});
