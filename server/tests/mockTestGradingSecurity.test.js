import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import StudentProgress from "../src/modules/preparation/progress/studentprogress.model.js";
import {
  evaluateMockTestAttempt,
  getTestResult,
  startMockTest,
  submitMockTest,
} from "../src/modules/preparation/mocktest/mocktest.controller.js";
import { CANONICAL_ROLES, PERMISSIONS } from "../src/rbac/roleRegistry.js";

const origMockFindById = MockTest.findById;
const origMockUpdate = MockTest.findByIdAndUpdate;
const origQuestionFind = Question.find;
const origAttemptFindOne = TestAttempt.findOne;
const origAttemptCreate = TestAttempt.create;
const origAttemptFindById = TestAttempt.findById;
const origAttemptFindOneAndUpdate = TestAttempt.findOneAndUpdate;
const origProgressFindOne = StudentProgress.findOne;

afterEach(() => {
  MockTest.findById = origMockFindById;
  MockTest.findByIdAndUpdate = origMockUpdate;
  Question.find = origQuestionFind;
  TestAttempt.findOne = origAttemptFindOne;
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

describe("Mock Test Server-Authoritative Grading & Answer Key Security", () => {
  it("strips correct_option_index and explanation when starting a mock test", async () => {
    const mockId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();

    MockTest.findById = async () => ({
      _id: mockId,
      duration_minutes: 30,
      marks_per_question: 2,
      questions: [q1],
      randomize_questions: false,
    });
    MockTest.findByIdAndUpdate = async () => ({});
    TestAttempt.findOne = async () => null;
    Question.find = async () => [
      {
        _id: q1,
        question_text: "What is 2+2?",
        options: [{ _id: "o1", text: "3" }, { _id: "o2", text: "4" }],
        correct_option_index: 1,
        explanation: "2+2 = 4",
      },
    ];
    TestAttempt.create = async (doc) => ({
      _id: new mongoose.Types.ObjectId(),
      ...doc,
      toObject() { return { ...this }; },
    });

    const res = mockRes();
    await startMockTest(
      { params: { id: String(mockId) }, user: { userId: String(stuId), role: "Student" } },
      res,
    );
    assert.equal(res.out.statusCode, 201);
    assert.equal(res.out.body.questions[0].correct_option_index, undefined);
    assert.equal(res.out.body.questions[0].explanation, undefined);
    assert.equal(res.out.body.attempt.score, undefined);
  });

  it("blocks tampered client grading fields: is_correct, marks, and total score (403)", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();

    const r1 = mockRes();
    await submitMockTest(
      {
        params: { attemptId: String(attemptId) },
        user: { userId: String(stuId), role: "Student" },
        body: { answers: [{ question_id: String(q1), selected_option: 0, is_correct: true }] },
      },
      r1,
    );
    assert.equal(r1.out.statusCode, 403);
    assert.equal(r1.out.body.code, "GRADING_TAMPER_BLOCKED");

    const r2 = mockRes();
    await submitMockTest(
      {
        params: { attemptId: String(attemptId) },
        user: { userId: String(stuId), role: "Student" },
        body: { marks: 100, answers: [] },
      },
      r2,
    );
    assert.equal(r2.out.statusCode, 403);

    const r3 = mockRes();
    await submitMockTest(
      {
        params: { attemptId: String(attemptId) },
        user: { userId: String(stuId), role: "Student" },
        body: { score: 999, answers: [] },
      },
      r3,
    );
    assert.equal(r3.out.statusCode, 403);
  });

  it("evaluates negative marking and unanswered questions authoritatively on the server", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const mockId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();
    const q2 = new mongoose.Types.ObjectId();
    const q3 = new mongoose.Types.ObjectId();

    TestAttempt.findById = async () => ({
      _id: attemptId,
      student_id: stuId,
      mock_test_id: mockId,
      status: "in_progress",
      total_questions: 3,
      started_at: new Date(Date.now() - 60000),
      answers: [
        { question_id: q1, selected_option: -1, toObject() { return { question_id: q1, selected_option: -1 }; } },
        { question_id: q2, selected_option: -1, toObject() { return { question_id: q2, selected_option: -1 }; } },
        { question_id: q3, selected_option: -1, toObject() { return { question_id: q3, selected_option: -1 }; } },
      ],
    });
    MockTest.findById = async () => ({
      _id: mockId,
      duration_minutes: 30,
      marks_per_question: 2,
      negative_marking: true,
      negative_mark_value: 0.5,
      release_answers: false,
    });
    Question.find = async () => [
      { _id: q1, options: [{ text: "A" }, { text: "B" }], correct_option_index: 1 },
      { _id: q2, options: [{ text: "A" }, { text: "B" }], correct_option_index: 0 },
      { _id: q3, options: [{ text: "A" }, { text: "B" }], correct_option_index: 0 },
    ];
    TestAttempt.findOneAndUpdate = async (_filter, update) => ({
      _id: attemptId,
      student_id: stuId,
      total_questions: 3,
      ...update.$set,
      toObject() { return { ...this }; },
    });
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

    const res = mockRes();
    await submitMockTest(
      {
        params: { attemptId: String(attemptId) },
        user: { userId: String(stuId), role: "Student" },
        body: {
          answers: [
            { question_id: String(q1), selected_option: 1 }, // correct (+2)
            { question_id: String(q2), selected_option: 1 }, // wrong (-0.5)
            // q3 unanswered (skipped, 0)
          ],
        },
      },
      res,
    );
    assert.equal(res.out.statusCode, 200);
    assert.equal(res.out.body.attempt.correct_answers, 1);
    assert.equal(res.out.body.attempt.wrong_answers, 1);
    assert.equal(res.out.body.attempt.skipped, 1);
    assert.equal(res.out.body.attempt.score, 1.5);
    assert.equal(res.out.body.answersReleased, false);
  });

  it("blocks duplicate submission (400)", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    TestAttempt.findById = async () => ({
      _id: attemptId,
      student_id: stuId,
      status: "completed",
      answers: [],
    });

    const res = mockRes();
    await submitMockTest(
      { params: { attemptId: String(attemptId) }, user: { userId: String(stuId), role: "Student" }, body: { answers: [] } },
      res,
    );
    assert.equal(res.out.statusCode, 400);
    assert.equal(res.out.body.code, "DUPLICATE_SUBMISSION");
  });

  it("hides correct answers when release_answers is false and blocks another student's result", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const ownerId = new mongoose.Types.ObjectId();
    const otherStudentId = new mongoose.Types.ObjectId();
    const q1 = new mongoose.Types.ObjectId();

    TestAttempt.findById = () => ({
      populate: async () => ({
        _id: attemptId,
        student_id: ownerId,
        status: "completed",
        evaluation_status: "evaluated",
        started_at: new Date(),
        mock_test_id: { _id: new mongoose.Types.ObjectId(), release_answers: false },
        answers: [{ question_id: q1, selected_option: 0 }],
        toObject() { return { ...this }; },
      }),
    });
    Question.find = async () => [
      {
        _id: q1,
        question_text: "Q1",
        options: [{ _id: "o1", text: "A" }],
        correct_option_index: 0,
        explanation: "Hidden",
      },
    ];

    const rOther = mockRes();
    await getTestResult(
      { params: { attemptId: String(attemptId) }, user: { userId: String(otherStudentId), role: "Student" } },
      rOther,
    );
    assert.equal(rOther.out.statusCode, 403);

    const rOwner = mockRes();
    await getTestResult(
      { params: { attemptId: String(attemptId) }, user: { userId: String(ownerId), role: "Student" } },
      rOwner,
    );
    assert.equal(rOwner.out.statusCode, 200);
    assert.equal(rOwner.out.body.answersReleased, false);
    assert.equal(rOwner.out.body.questions[0].correct_option_index, undefined);
    assert.equal(rOwner.out.body.questions[0].explanation, undefined);
  });

  it("enforces evaluator assignment scope for result access and manual evaluation", async () => {
    const attemptId = new mongoose.Types.ObjectId();
    const assignedMock = new mongoose.Types.ObjectId();
    const unassignedMock = new mongoose.Types.ObjectId();

    TestAttempt.findById = async () => ({
      _id: attemptId,
      student_id: new mongoose.Types.ObjectId(),
      mock_test_id: unassignedMock,
      max_score: 50,
      score: 0,
      save: async () => {},
    });

    await assert.rejects(
      () =>
        evaluateMockTestAttempt(
          {
            params: { attemptId: String(attemptId) },
            user: {
              userId: "eval1",
              role: CANONICAL_ROLES.EVALUATOR_MENTOR,
              canonicalRole: CANONICAL_ROLES.EVALUATOR_MENTOR,
              permissions: [PERMISSIONS.PREP_EXAM_EVALUATE],
              scope: { assignedExamIds: [String(assignedMock)] },
            },
            body: { score: 40 },
          },
          mockRes(),
        ),
      (err) => err.statusCode === 403,
    );

    TestAttempt.findById = async () => ({
      _id: attemptId,
      student_id: new mongoose.Types.ObjectId(),
      mock_test_id: assignedMock,
      max_score: 50,
      score: 0,
      save: async () => {},
    });

    const evalRes = mockRes();
    await evaluateMockTestAttempt(
      {
        params: { attemptId: String(attemptId) },
        user: {
          userId: "eval1",
          role: CANONICAL_ROLES.EVALUATOR_MENTOR,
          canonicalRole: CANONICAL_ROLES.EVALUATOR_MENTOR,
          permissions: [PERMISSIONS.PREP_EXAM_EVALUATE],
          scope: { assignedExamIds: [String(assignedMock)] },
        },
        body: { score: 42, evaluator_remarks: "Good work", release: true },
      },
      evalRes,
    );
    assert.equal(evalRes.out.statusCode, 200);
    assert.equal(evalRes.out.body.attempt.score, 42);
    assert.equal(evalRes.out.body.attempt.evaluation_status, "released");
  });
});
