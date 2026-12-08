import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  calculateCodingAssessmentPerformance,
  calculateCodingLanguagePerformance,
  calculateDifficultyPerformance,
  calculateExecutionPerformance,
  calculateProblemSolvingPerformance,
  calculateTestCaseAccuracy,
  evaluateCodingPerformance,
  getCodingReadinessProfile,
} from "../src/modules/readiness/codingPerformance.service.js";
import tbl_student_readiness_score, {
  tbl_readiness_config,
  tbl_score_component,
  tbl_student_readiness_history,
} from "../src/modules/readiness/readiness.model.js";
import { recalculateStudentReadiness } from "../src/modules/readiness/readiness.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_prep_testattempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
import { tbl_assignment_submission } from "../src/modules/assignment/assignment.model.js";
import {
  tbl_training_attendance,
  tbl_training_progress,
} from "../src/modules/training/training.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    populate() { return c; },
    sort() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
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

describe("S13-06 Coding Performance Component", () => {
  it("prevents duplicate solved-problem inflation, excludes RUN_SAMPLE/PENDING/infra failures, and computes test-case accuracy", () => {
    const p1 = new mongoose.Types.ObjectId();
    const p2 = new mongoose.Types.ObjectId();

    const subs = [
      // Repeated ACCEPTED submissions for p1 -> counts as 1 unique solved problem
      { problem_id: p1, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", passed_test_cases: 5, total_test_cases: 5, hidden_summary: { total: 2, passed: 2, failed: 0 }, score: 100, max_score: 100, language: "python", runtime_ms: 40 },
      { problem_id: p1, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", passed_test_cases: 5, total_test_cases: 5, hidden_summary: { total: 2, passed: 2, failed: 0 }, score: 100, max_score: 100, language: "python", runtime_ms: 35 },
      // Partial p2
      { problem_id: p2, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "WRONG_ANSWER", passed_test_cases: 2, total_test_cases: 5, hidden_summary: { total: 2, passed: 0, failed: 2 }, language: "java", runtime_ms: 50 },
      // RUN_SAMPLE, PENDING, and EVALUATION_FAILED (infra outage) excluded
      { problem_id: new mongoose.Types.ObjectId(), mode: "RUN_SAMPLE", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", passed_test_cases: 2, total_test_cases: 2, language: "python" },
      { problem_id: new mongoose.Types.ObjectId(), mode: "SUBMIT", evaluation_status: "PENDING", submission_status: "QUEUED", language: "python" },
      { problem_id: new mongoose.Types.ObjectId(), mode: "SUBMIT", evaluation_status: "FAILED", submission_status: "EVALUATION_FAILED", language: "python" },
    ];

    const ps = calculateProblemSolvingPerformance(subs, "BEST");
    assert.equal(ps.unique_problems_evaluated, 2);
    assert.equal(ps.unique_problems_solved, 1);
    assert.equal(ps.success_rate, 50);
    assert.equal(ps.score, 70); // (100 + 40) / 2

    const acc = calculateTestCaseAccuracy(subs);
    // p1: 5/5 + p2: 2/5 -> 7/10 = 70%
    assert.equal(acc.passed_test_cases, 7);
    assert.equal(acc.total_test_cases, 10);
    assert.equal(acc.hidden_passed, 2);
    assert.equal(acc.hidden_total, 4);
    assert.equal(acc.score, 70);
  });

  it("computes difficulty-weighted, language, execution, and assessment coding performance", () => {
    const pEasy = new mongoose.Types.ObjectId();
    const pHard = new mongoose.Types.ObjectId();
    const problemsById = {
      [String(pEasy)]: { _id: pEasy, difficulty: "EASY" },
      [String(pHard)]: { _id: pHard, difficulty: "HARD" },
    };

    const subs = [
      { problem_id: pEasy, mode: "SUBMIT", submission_type: "PRACTICE", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", score: 100, max_score: 100, language: "cpp", runtime_ms: 20 },
      { problem_id: pHard, mode: "SUBMIT", submission_type: "RECRUITMENT_ROUND", placement_drive_id: "d1", evaluation_status: "EVALUATED", submission_status: "TIME_LIMIT_EXCEEDED", score: 0, max_score: 100, language: "cpp", runtime_ms: 2000 },
    ];

    const diff = calculateDifficultyPerformance(subs, problemsById);
    // (100*1.0 + 0*1.6) / 2.6 = 38.46
    assert.equal(diff.score, 38.46);
    assert.equal(diff.by_difficulty.EASY.solved, 1);
    assert.equal(diff.by_difficulty.HARD.solved, 0);

    const langs = calculateCodingLanguagePerformance(subs);
    assert.equal(langs.length, 1);
    assert.equal(langs[0].language, "cpp");
    assert.equal(langs[0].unique_problems, 2);
    assert.equal(langs[0].solved_problems, 1);

    const exec = calculateExecutionPerformance(subs);
    assert.equal(exec.runtime_compliant_count, 1);
    assert.equal(exec.score, 50);

    const assess = calculateCodingAssessmentPerformance(subs);
    assert.equal(assess.assessment_count, 1);
    assert.equal(assess.score, 0);
  });

  it("enforces student self-isolation and integrates coding performance with S13-01 & S13-02", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const p1 = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getCodingReadinessProfile(stuB, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuA, institute_id: instId, cgpa: 8.5 })],
        [tbl_coding_practice_submission, "find", () => makeChain([
          { problem_id: p1, mode: "SUBMIT", submission_type: "ASSESSMENT", exam_id: "ex1", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", passed_test_cases: 10, total_test_cases: 10, score: 100, max_score: 100, language: "python", runtime_ms: 25 },
        ])],
        [tbl_coding_problem, "find", () => makeChain([{ _id: p1, difficulty: "MEDIUM" }])],
        [tbl_paper, "find", () => makeChain([{ exam_id: "e1", evaluation_status: "evaluated", percentage: 80 }])],
        [tbl_prep_testattempt, "find", () => makeChain([])],
        [tbl_interview_feedback, "find", () => makeChain([])],
        [tbl_training_progress, "find", () => makeChain([])],
        [tbl_training_attendance, "find", () => makeChain([])],
        [tbl_assignment_submission, "find", () => makeChain([])],
        [tbl_readiness_config, "findOne", () => makeChain(null)],
        [tbl_score_component, "find", () => makeChain([])],
        [tbl_student_readiness_score, "findOneAndUpdate", async (_f, u) => u],
        [tbl_student_readiness_history, "create", async (d) => d],
      ],
      async () => {
        const coding = await evaluateCodingPerformance(stuA, { instituteId: instId });
        assert.equal(coding.overall_coding_score, 100);
        assert.equal(coding.evidence_coverage_percentage, 100);

        const readiness = await recalculateStudentReadiness(stuA, { instituteId: instId, triggerSource: "MANUAL" });
        assert.equal(readiness.calculation_status, "CALCULATED");
        const codingCat = readiness.category_breakdown.find((c) => c.key === "CODING");
        assert.equal(codingCat.score, 100);
      },
    );
  });
});
