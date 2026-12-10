import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import StudentProgress from "../src/modules/preparation/progress/studentprogress.model.js";
import {
  recoverAttemptState,
  saveAttemptProgress,
  startMockTest,
  submitMockTest,
} from "../src/modules/preparation/mocktest/mocktest.controller.js";
import { processExpiredMockTestAttempts } from "../src/modules/preparation/mocktest/attemptExpiry.worker.js";

const origMockFindById = MockTest.findById;
const origMockUpdate = MockTest.findByIdAndUpdate;
const origQuestionFind = Question.find;
const origAttemptFind = TestAttempt.find;
const origAttemptFindOne = TestAttempt.findOne;
const origAttemptCount = TestAttempt.countDocuments;
const origAttemptCreate = TestAttempt.create;
const origAttemptFindById = TestAttempt.findById;
const origAttemptFindOneAndUpdate = TestAttempt.findOneAndUpdate;
const origProgressFindOne = StudentProgress.findOne;

afterEach(() => {
  MockTest.findById = origMockFindById;
  MockTest.findByIdAndUpdate = origMockUpdate;
  Question.find = origQuestionFind;
  TestAttempt.find = origAttemptFind;
  TestAttempt.findOne = origAttemptFindOne;
  TestAttempt.countDocuments = origAttemptCount;
  TestAttempt.create = origAttemptCreate;
  TestAttempt.findById = origAttemptFindById;
  TestAttempt.findOneAndUpdate = origAttemptFindOneAndUpdate;
  StudentProgress.findOne = origProgressFindOne;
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

function stubProgress() {
  StudentProgress.findOne = async () => ({
    tests_attempted: 0,
    total_questions_solved: 0,
    correct_answers: 0,
    current_streak: 0,
    longest_streak: 0,
    weekly_activity: [],
    subject_progress: [],
    save: async () => {},
  });
}

describe("Server-Authoritative Exam Timer, Autosave, Recovery & Auto-Submit", () => {
  it("1. Normal start sets server started_at and expires_at, and duplicate start resumes existing attempt", async () => {
    const mockId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();
    let createdAttempt = null;

    MockTest.findById = async () => ({
      _id: mockId,
      duration_minutes: 20,
      marks_per_question: 1,
      questions: [q1],
      randomize_questions: false,
      max_attempts: 0,
    });
    MockTest.findByIdAndUpdate = async () => ({});
    Question.find = async () => [
      { _id: q1, question_text: "Q1", options: [{ _id: "o1", text: "A" }], correct_option_index: 0 },
    ];
    TestAttempt.findOne = async () => createdAttempt;
    TestAttempt.create = async (doc) => {
      createdAttempt = { _id: new mongoose.Types.ObjectId(), ...doc, toObject() { return { ...this }; } };
      return createdAttempt;
    };

    const r1 = mockRes();
    await startMockTest({ params: { id: String(mockId) }, user: { userId: String(stuId), role: "Student" } }, r1);
    assert.equal(r1.out.statusCode, 201);
    assert.ok(createdAttempt.expires_at instanceof Date);
    assert.equal(r1.out.body.remaining_seconds, 1200);

    // Duplicate start returns resumed existing attempt instead of creating a second one
    const r2 = mockRes();
    await startMockTest({ params: { id: String(mockId) }, user: { userId: String(stuId), role: "Student" } }, r2);
    assert.equal(r2.out.statusCode, 200);
    assert.equal(r2.out.body.resumed, true);
  });

  it("2. Blocks start after deadline and when max_attempts limit is reached", async () => {
    const mockId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();

    MockTest.findById = async () => ({
      _id: mockId,
      available_until: new Date(Date.now() - 60000),
    });
    const rDeadline = mockRes();
    await startMockTest({ params: { id: String(mockId) }, user: { userId: String(stuId), role: "Student" } }, rDeadline);
    assert.equal(rDeadline.out.statusCode, 403);
    assert.equal(rDeadline.out.body.code, "START_DEADLINE_PASSED");

    MockTest.findById = async () => ({
      _id: mockId,
      duration_minutes: 30,
      max_attempts: 2,
    });
    TestAttempt.findOne = async () => null;
    TestAttempt.countDocuments = async () => 2;
    const rLimit = mockRes();
    await startMockTest({ params: { id: String(mockId) }, user: { userId: String(stuId), role: "Student" } }, rLimit);
    assert.equal(rLimit.out.statusCode, 403);
    assert.equal(rLimit.out.body.code, "ATTEMPT_LIMIT_REACHED");
  });

  it("3. Autosave persists answers + mark_for_review, protects against stale writes, and auto-submits on expiry", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const mockId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();

    const attemptDoc = {
      _id: attemptId,
      student_id: stuId,
      mock_test_id: mockId,
      status: "in_progress",
      total_questions: 1,
      started_at: new Date(Date.now() - 10000),
      expires_at: new Date(Date.now() + 600000),
      last_question_index: 0,
      answers: [
        {
          question_id: q1,
          selected_option: -1,
          client_seq: 0,
          marked_for_review: false,
          toObject() { return { ...this }; },
        },
      ],
      async save() {},
      toObject() { return { ...this }; },
    };

    MockTest.findById = async () => ({ _id: mockId, duration_minutes: 10, marks_per_question: 1 });
    TestAttempt.findById = async () => attemptDoc;

    // Newer write client_seq = 2
    const rNew = mockRes();
    await saveAttemptProgress(
      {
        params: { attemptId: String(attemptId) },
        user: { userId: String(stuId), role: "Student" },
        body: {
          answers: [{ question_id: String(q1), selected_option: 1, marked_for_review: true, client_seq: 2 }],
          last_question_index: 0,
        },
      },
      rNew,
    );
    assert.equal(rNew.out.statusCode, 200);
    assert.equal(attemptDoc.answers[0].selected_option, 1);
    assert.equal(attemptDoc.answers[0].marked_for_review, true);

    // Stale write client_seq = 1 must NOT overwrite option 1
    const rStale = mockRes();
    await saveAttemptProgress(
      {
        params: { attemptId: String(attemptId) },
        user: { userId: String(stuId), role: "Student" },
        body: {
          answers: [{ question_id: String(q1), selected_option: 0, marked_for_review: false, client_seq: 1 }],
        },
      },
      rStale,
    );
    assert.equal(rStale.out.statusCode, 200);
    assert.equal(attemptDoc.answers[0].selected_option, 1);

    // Expired attempt on save triggers auto-submit (409 ATTEMPT_EXPIRED)
    attemptDoc.expires_at = new Date(Date.now() - 1000);
    Question.find = async () => [{ _id: q1, options: [{ text: "A" }, { text: "B" }], correct_option_index: 1 }];
    TestAttempt.findOneAndUpdate = async (_f, update) => ({
      _id: attemptId,
      student_id: stuId,
      ...update.$set,
      toObject() { return { ...this }; },
    });
    stubProgress();

    const rExpired = mockRes();
    await saveAttemptProgress(
      {
        params: { attemptId: String(attemptId) },
        user: { userId: String(stuId), role: "Student" },
        body: { answers: [{ question_id: String(q1), selected_option: 0, client_seq: 3 }] },
      },
      rExpired,
    );
    assert.equal(rExpired.out.statusCode, 409);
    assert.equal(rExpired.out.body.code, "ATTEMPT_EXPIRED");
    assert.equal(rExpired.out.body.attempt.auto_submitted, true);
  });

  it("4. Refresh recovery restores state without resetting timer, and blocks unauthorized student recovery", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const ownerId = new mongoose.Types.ObjectId();
    const attackerId = new mongoose.Types.ObjectId();
    const mockId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();

    TestAttempt.findById = async () => ({
      _id: attemptId,
      student_id: ownerId,
      mock_test_id: mockId,
      status: "in_progress",
      started_at: new Date(Date.now() - 120000),
      expires_at: new Date(Date.now() + 480000),
      last_question_index: 0,
      answers: [{ question_id: q1, selected_option: 1, marked_for_review: true }],
      toObject() { return { ...this }; },
    });
    MockTest.findById = async () => ({ _id: mockId, duration_minutes: 10 });
    Question.find = async () => [
      { _id: q1, question_text: "Q1", options: [{ _id: "o1", text: "A" }], correct_option_index: 0 },
    ];

    const rForbidden = mockRes();
    await recoverAttemptState(
      { params: { attemptId: String(attemptId) }, user: { userId: String(attackerId), role: "Student" } },
      rForbidden,
    );
    assert.equal(rForbidden.out.statusCode, 403);

    const rOk = mockRes();
    await recoverAttemptState(
      { params: { attemptId: String(attemptId) }, user: { userId: String(ownerId), role: "Student" } },
      rOk,
    );
    assert.equal(rOk.out.statusCode, 200);
    assert.ok(rOk.out.body.remaining_seconds <= 480 && rOk.out.body.remaining_seconds > 470);
    assert.equal(rOk.out.body.questions[0].correct_option_index, undefined);
  });

  it("5. Background worker auto-submits expired attempts and guarantees single finalization under concurrency", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const mockId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();
    let statusInDb = "in_progress";

    const expiredAttempt = {
      _id: attemptId,
      student_id: stuId,
      mock_test_id: mockId,
      status: "in_progress",
      total_questions: 1,
      started_at: new Date(Date.now() - 1900000),
      expires_at: new Date(Date.now() - 100000),
      answers: [{ question_id: q1, selected_option: 0, toObject() { return { ...this }; } }],
    };

    TestAttempt.find = () => ({ limit: async () => [expiredAttempt] });
    TestAttempt.findById = async () => ({ ...expiredAttempt, status: statusInDb });
    MockTest.findById = async () => ({ _id: mockId, duration_minutes: 30, marks_per_question: 1 });
    Question.find = async () => [{ _id: q1, options: [{ text: "A" }], correct_option_index: 0 }];
    stubProgress();

    TestAttempt.findOneAndUpdate = async () => {
      if (statusInDb !== "in_progress") return null;
      statusInDb = "completed";
      return {
        _id: attemptId,
        student_id: stuId,
        status: "completed",
        auto_submitted: true,
        submission_reason: "auto_worker",
        score: 1,
        toObject() { return { ...this }; },
      };
    };

    // Simulate concurrent worker sweep + manual submit race
    const manualRes = mockRes();
    const [workerRes] = await Promise.all([
      processExpiredMockTestAttempts(),
      submitMockTest(
        { params: { attemptId: String(attemptId) }, user: { userId: String(stuId), role: "Student" }, body: {} },
        manualRes,
      ),
    ]);

    const totalFinalizations = (workerRes.finalized === 1 ? 1 : 0) + (manualRes.out.statusCode === 200 ? 1 : 0);
    assert.equal(totalFinalizations, 1);
  });

  it("6. Load & concurrency test: 50 parallel autosaves + 25 concurrent submit races remain consistent", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const mockId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();

    const attemptDoc = {
      _id: attemptId,
      student_id: stuId,
      mock_test_id: mockId,
      status: "in_progress",
      total_questions: 1,
      started_at: new Date(Date.now() - 5000),
      expires_at: new Date(Date.now() + 600000),
      last_question_index: 0,
      answers: [
        {
          question_id: q1,
          selected_option: -1,
          client_seq: 0,
          marked_for_review: false,
          toObject() { return { ...this }; },
        },
      ],
      async save() {},
      toObject() { return { ...this }; },
    };

    MockTest.findById = async () => ({ _id: mockId, duration_minutes: 10, marks_per_question: 1 });
    TestAttempt.findById = async () => attemptDoc;
    Question.find = async () => [{ _id: q1, options: [{ text: "A" }, { text: "B" }], correct_option_index: 1 }];
    stubProgress();

    const startSaveMs = Date.now();
    const saveResponses = await Promise.all(
      Array.from({ length: 50 }, (_, idx) => {
        const res = mockRes();
        return saveAttemptProgress(
          {
            params: { attemptId: String(attemptId) },
            user: { userId: String(stuId), role: "Student" },
            body: {
              answers: [{ question_id: String(q1), selected_option: idx % 2, client_seq: idx + 1 }],
              last_question_index: 0,
            },
          },
          res,
        ).then(() => res);
      }),
    );
    const saveElapsedMs = Date.now() - startSaveMs;
    assert.ok(saveResponses.every((r) => r.out.statusCode === 200));
    assert.ok(saveElapsedMs < 5000);

    let statusInDb = "in_progress";
    TestAttempt.findById = async () => ({ ...attemptDoc, status: statusInDb });
    TestAttempt.findOneAndUpdate = async () => {
      if (statusInDb !== "in_progress") return null;
      statusInDb = "completed";
      return {
        _id: attemptId,
        student_id: stuId,
        status: "completed",
        score: 1,
        toObject() { return { ...this }; },
      };
    };

    const submitResponses = await Promise.all(
      Array.from({ length: 25 }, () => {
        const res = mockRes();
        return submitMockTest(
          { params: { attemptId: String(attemptId) }, user: { userId: String(stuId), role: "Student" }, body: {} },
          res,
        ).then(() => res);
      }),
    );
    const successes = submitResponses.filter((r) => r.out.statusCode === 200).length;
    const conflicts = submitResponses.filter((r) => r.out.statusCode === 409 || r.out.statusCode === 400).length;
    assert.equal(successes, 1);
    assert.equal(conflicts, 24);
  });
});
