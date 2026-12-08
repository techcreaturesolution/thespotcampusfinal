import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  calculateAptitudeTrend,
  calculateDifficultyBreakdown,
  calculateTopicPerformance,
  evaluateAptitudePerformance,
  extractAuthoritativeAttemptScore,
  getAptitudeReadinessProfile,
  selectAttemptScore,
} from "../src/modules/readiness/aptitudePerformance.service.js";
import tbl_student_readiness_score, {
  tbl_readiness_config,
  tbl_score_component,
  tbl_student_readiness_history,
} from "../src/modules/readiness/readiness.model.js";
import { recalculateStudentReadiness } from "../src/modules/readiness/readiness.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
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

describe("S13-05 Aptitude Performance Component", () => {
  it("respects authoritative Exam Engine scores & negative marking without double-deducting and supports attempt selection", () => {
    // final_score = 35 out of 50 (already includes negative_marks = 5) -> 70%
    assert.equal(
      extractAuthoritativeAttemptScore({
        positive_marks: 40,
        negative_marks: 5,
        final_score: 35,
        max_score: 50,
      }),
      70,
    );
    assert.equal(extractAuthoritativeAttemptScore({ percentage: 82.5 }), 82.5);

    assert.equal(selectAttemptScore([60, 80, 70], "BEST"), 80);
    assert.equal(selectAttemptScore([60, 80, 70], "LATEST"), 70);
    assert.equal(selectAttemptScore([60, 80, 70], "AVERAGE"), 70);
    // WEIGHTED_RECENT: (60*1 + 80*2 + 70*3) / 6 = 430 / 6 = 71.67
    assert.equal(selectAttemptScore([60, 80, 70], "WEIGHTED_RECENT"), 71.67);
  });

  it("computes difficulty-weighted breakdown, topic accuracy, and chronological trends without penalizing missing history", () => {
    const diff = calculateDifficultyBreakdown([
      { difficulty: "EASY", score: 80, correct: 4 },
      { difficulty: "HARD", score: 60, correct: 3 },
      { difficulty: null, score: 70, correct: 3 }, // missing difficulty falls back to MEDIUM
    ]);
    assert.equal(diff.breakdown.EASY.average_score, 80);
    assert.equal(diff.breakdown.MEDIUM.average_score, 70);
    assert.equal(diff.breakdown.HARD.average_score, 60);
    assert.ok(diff.difficulty_weighted_score > 65 && diff.difficulty_weighted_score < 72);

    const topics = calculateTopicPerformance([
      { topic: "Percentages", score: 80, correct: 8, incorrect: 2 },
      { topic: "Number Series", score: 60, correct: 6, incorrect: 4 },
      { topic: "", score: 50 }, // missing topic ignored
    ]);
    assert.equal(topics.length, 2);
    assert.equal(topics[0].accuracy_percentage, 80);

    assert.equal(calculateAptitudeTrend([65, 80]).trend, "IMPROVING");
    assert.equal(calculateAptitudeTrend([80, 65]).trend, "DECLINING");
    assert.equal(calculateAptitudeTrend([75]).trend, "INSUFFICIENT_HISTORY");
  });

  it("excludes pending/cancelled attempts, enforces student self-isolation, and integrates with S13-01 & S13-02", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const eQuant = new mongoose.Types.ObjectId();
    const eLogic = new mongoose.Types.ObjectId();
    const eVerbal = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getAptitudeReadinessProfile(stuB, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuA, institute_id: instId, cgpa: 8.5 })],
        [tbl_paper, "find", () => makeChain([
          { exam_id: eQuant, evaluation_status: "evaluated", percentage: 80, positive_marks: 40, negative_marks: 0, correct_count: 8, incorrect_count: 2 },
          { exam_id: eQuant, evaluation_status: "pending", percentage: 10 }, // ignored
          { exam_id: eLogic, evaluation_status: "evaluated", percentage: 75, positive_marks: 30, negative_marks: 2, correct_count: 6, incorrect_count: 2 },
          { exam_id: eVerbal, evaluation_status: "evaluated", percentage: 90, positive_marks: 45, negative_marks: 0, correct_count: 9, incorrect_count: 1 },
        ])],
        [tbl_exam, "find", () => makeChain([
          { _id: eQuant, title: "Quantitative Aptitude Test", topic: "Percentages", difficulty: "MEDIUM" },
          { _id: eLogic, title: "Logical Reasoning Test", topic: "Number Series", difficulty: "HARD" },
          { _id: eVerbal, title: "Verbal Ability Test", topic: "Reading Comprehension", difficulty: "EASY" },
        ])],
        [tbl_prep_testattempt, "find", () => makeChain([])],
        [tbl_coding_practice_submission, "find", () => makeChain([])],
        [tbl_coding_problem, "find", () => makeChain([])],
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
        const apt = await evaluateAptitudePerformance(stuA, { instituteId: instId });
        // 80*0.4 + 75*0.35 + 90*0.25 = 32 + 26.25 + 22.5 = 80.75
        assert.equal(apt.overall_aptitude_score, 80.75);
        assert.equal(apt.evidence_coverage_percentage, 100);
        assert.equal(apt.negative_marking_summary.total_negative_marks, 2);

        const readiness = await recalculateStudentReadiness(stuA, { instituteId: instId, triggerSource: "MANUAL" });
        assert.equal(readiness.calculation_status, "CALCULATED");
      },
    );
  });
});
