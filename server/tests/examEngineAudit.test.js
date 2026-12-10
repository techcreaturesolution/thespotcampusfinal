import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import StudentProgress from "../src/modules/preparation/progress/studentprogress.model.js";
import {
  getTestResult,
  startMockTest,
  submitMockTest,
} from "../src/modules/preparation/mocktest/mocktest.controller.js";
import preparationRouter from "../src/modules/preparation/preparation.route.js";

const originals = {
  mockTestFindById: MockTest.findById,
  mockTestFindByIdAndUpdate: MockTest.findByIdAndUpdate,
  questionFind: Question.find,
  attemptFindOne: TestAttempt.findOne,
  attemptFindById: TestAttempt.findById,
  attemptFindOneAndUpdate: TestAttempt.findOneAndUpdate,
  attemptCreate: TestAttempt.create,
  progressFindOne: StudentProgress.findOne,
  progressCreate: StudentProgress.create,
};

afterEach(() => {
  MockTest.findById = originals.mockTestFindById;
  MockTest.findByIdAndUpdate = originals.mockTestFindByIdAndUpdate;
  Question.find = originals.questionFind;
  TestAttempt.findOne = originals.attemptFindOne;
  TestAttempt.findById = originals.attemptFindById;
  TestAttempt.findOneAndUpdate = originals.attemptFindOneAndUpdate;
  TestAttempt.create = originals.attemptCreate;
  StudentProgress.findOne = originals.progressFindOne;
  StudentProgress.create = originals.progressCreate;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

function mockRes() {
  const res = {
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
  return res;
}

describe("S10-01 Existing Exam Engine Audit & Security Verification", () => {
  test("1. preparation.route.js restricts Admin-only /questions and /mock-tests endpoints", () => {
    const questionsLayer = preparationRouter.stack.find(
      (l) => l.route?.path === "/questions" && l.route?.methods?.get,
    );
    const mockTestsLayer = preparationRouter.stack.find(
      (l) => l.route?.path === "/mock-tests" && l.route?.methods?.get,
    );
    assert.ok(questionsLayer, "GET /questions route must exist");
    assert.ok(mockTestsLayer, "GET /mock-tests route must exist");
    // Must have > 1 handler (authorizePermissions("Admin") + controller)
    assert.ok(questionsLayer.route.stack.length >= 2);
    assert.ok(mockTestsLayer.route.stack.length >= 2);
  });

  test("2. startMockTest sanitizes correct_option_index & explanation and getTestResult blocks cross-student IDOR", async () => {
    const mockTestId = oid();
    const studentA = oid();
    const studentB = oid();
    const q1Id = oid();

    MockTest.findById = async () => ({
      _id: mockTestId,
      duration_minutes: 30,
      marks_per_question: 2,
      questions: [q1Id],
      randomize_questions: false,
    });
    MockTest.findByIdAndUpdate = async () => ({});
    TestAttempt.findOne = async () => null;
    Question.find = async () => [
      {
        _id: q1Id,
        question_text: "2 + 2 = ?",
        correct_option_index: 1,
        explanation: "2 + 2 = 4",
        options: [
          { _id: oid(), text: "3", is_correct: false },
          { _id: oid(), text: "4", is_correct: true },
        ],
      },
    ];
    TestAttempt.create = async (doc) => ({ _id: oid(), ...doc });

    const reqStart = { params: { id: String(mockTestId) }, user: { userId: String(studentA), role: "Student" } };
    const resStart = mockRes();
    await startMockTest(reqStart, resStart);
    assert.equal(resStart.statusCode, 201);
    assert.equal(resStart.body.questions[0].correct_option_index, undefined);
    assert.equal(resStart.body.questions[0].explanation, undefined);

    // Cross-student IDOR check on getTestResult
    const attemptId = oid();
    TestAttempt.findById = () => ({
      populate: async () => ({
        _id: attemptId,
        student_id: studentA,
        status: "completed",
        answers: [],
      }),
    });
    const reqIdor = { params: { attemptId: String(attemptId) }, user: { userId: String(studentB), role: "Student" } };
    const resIdor = mockRes();
    await getTestResult(reqIdor, resIdor);
    assert.equal(resIdor.statusCode, 403);
  });

  test("3. submitMockTest enforces server-authoritative timer, prevents duplicate submit, and validates option bounds", async () => {
    const attemptId = oid();
    const studentId = oid();
    const mockTestId = oid();
    const q1Id = oid();
    const q2Id = oid();

    let saved = false;
    const attemptDoc = {
      _id: attemptId,
      student_id: studentId,
      mock_test_id: mockTestId,
      status: "in_progress",
      total_questions: 2,
      started_at: new Date(Date.now() - 120 * 1000), // 120s ago on server
      answers: [
        { question_id: q1Id, selected_option: -1, toObject() { return { question_id: q1Id, selected_option: -1 }; } },
        { question_id: q2Id, selected_option: -1, toObject() { return { question_id: q2Id, selected_option: -1 }; } },
      ],
      async save() {
        saved = true;
      },
    };

    TestAttempt.findById = async () => attemptDoc;
    TestAttempt.findOneAndUpdate = async (_filter, update) => {
      saved = true;
      Object.assign(attemptDoc, update.$set);
      return attemptDoc;
    };
    MockTest.findById = async () => ({
      _id: mockTestId,
      duration_minutes: 30,
      marks_per_question: 4,
      negative_marking: true,
      negative_mark_value: 1,
    });
    Question.find = async () => [
      { _id: q1Id, correct_option_index: 0, options: [{ text: "A" }, { text: "B" }] },
      { _id: q2Id, correct_option_index: 1, options: [{ text: "C" }, { text: "D" }] },
    ];
    StudentProgress.findOne = async () => ({
      total_questions_solved: 0,
      total_correct: 0,
      tests_attempted: 0,
      overall_accuracy: 0,
      current_streak: 0,
      longest_streak: 0,
      weekly_activity: [],
      subject_progress: [],
      async save() {},
    });

    // Client tries to spoof time_taken_seconds=5 and send out-of-bounds option 99 for q2
    const req = {
      params: { attemptId: String(attemptId) },
      user: { userId: String(studentId), role: "Student" },
      body: {
        time_taken_seconds: 5,
        answers: [
          { question_id: String(q1Id), selected_option: 0 }, // correct (+4)
          { question_id: String(q2Id), selected_option: 99 }, // invalid index -> treated as skipped, not penalized!
        ],
      },
    };
    const res = mockRes();
    await submitMockTest(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(saved, true);
    assert.equal(attemptDoc.score, 4);
    assert.equal(attemptDoc.skipped, 1);
    assert.equal(attemptDoc.wrong_answers, 0);
    assert.ok(attemptDoc.time_taken_seconds >= 119, "Must use server elapsed time, not spoofed 5s");

    // Duplicate submission blocked
    const resDup = mockRes();
    await submitMockTest(req, resDup);
    assert.equal(resDup.statusCode, 400);
  });
});
