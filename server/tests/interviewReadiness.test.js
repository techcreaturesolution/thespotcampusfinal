import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  calculateInterviewConsistencyScore,
  deduplicateFeedbacksBySession,
  evaluateInterviewReadiness,
  extractFeedbackCategoryScores,
  getInterviewReadinessProfile,
} from "../src/modules/readiness/interviewReadiness.service.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
import tbl_scorecard from "../src/modules/interview/scorecard.model.js";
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

describe("S13-07 Interview Readiness Component", () => {
  it("deduplicates consolidated/versioned feedback per session, normalizes scales, and excludes DRAFT/CANCELLED", () => {
    const s1 = new mongoose.Types.ObjectId();
    const s2 = new mongoose.Types.ObjectId();
    const feedbacks = [
      { _id: "f1", session_id: s1, status: "SUBMITTED", feedback_version: 1, category_ratings: [{ category: "TECHNICAL", rating: 3, max_rating: 5 }] },
      { _id: "f2", session_id: s1, status: "PUBLISHED", is_consolidated: true, feedback_version: 2, category_ratings: [{ category: "TECHNICAL", rating: 4, max_rating: 5 }, { category: "COMMUNICATION", rating: 8, max_rating: 10 }, { category: "HR", rating: 4.5, max_rating: 5 }] },
      { _id: "f3", session_id: s2, status: "DRAFT", category_ratings: [{ category: "TECHNICAL", rating: 1, max_rating: 5 }] },
    ];

    const deduped = deduplicateFeedbacksBySession(feedbacks);
    assert.equal(deduped.length, 1);
    assert.equal(deduped[0]._id, "f2");

    const extracted = extractFeedbackCategoryScores(feedbacks);
    assert.deepEqual(extracted.technicalScores, [80]);
    assert.deepEqual(extracted.communicationScores, [80]);
    assert.deepEqual(extracted.hrScores, [90]);

    const cons = calculateInterviewConsistencyScore([70, 85]);
    assert.equal(cons.trend, "IMPROVING");
    assert.equal(cons.missing_data, false);

    const insufficientCons = calculateInterviewConsistencyScore([80]);
    assert.equal(insufficientCons.trend, "INSUFFICIENT_HISTORY");
    assert.equal(insufficientCons.missing_data, true);
  });

  it("handles Not Started / Insufficient Evidence without treating missing interviews as 0", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const notStarted = await evaluateInterviewReadiness(stuId, {
      sessions: [],
      scorecards: [],
      feedbacks: [],
    });
    assert.equal(notStarted.readiness_status, "Not Started");
    assert.equal(notStarted.overall_interview_score, null);
    assert.equal(notStarted.evaluated_sessions_count, 0);

    const s1 = new mongoose.Types.ObjectId();
    const insufficient = await evaluateInterviewReadiness(stuId, {
      sessions: [{ _id: s1, status: "COMPLETED" }],
      scorecards: [{ session_id: s1, status: "FINALIZED", calculated_score: 82 }],
      feedbacks: [],
      minInterviews: 2,
    });
    assert.equal(insufficient.readiness_status, "Insufficient Evidence");
    assert.equal(insufficient.overall_interview_score, null);
  });

  it("excludes cancelled sessions, enforces student self-isolation, and integrates with S13-01 & S13-02", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const sTech = new mongoose.Types.ObjectId();
    const sMock = new mongoose.Types.ObjectId();
    const sCancel = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getInterviewReadinessProfile(stuB, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuA, institute_id: instId, cgpa: 8.0 })],
        [tbl_interview, "find", () => makeChain([
          { _id: sTech, status: "COMPLETED", placement_drive_id: new mongoose.Types.ObjectId() },
          { _id: sMock, status: "COMPLETED", placement_drive_id: null },
          { _id: sCancel, status: "CANCELLED", placement_drive_id: null },
        ])],
        [tbl_scorecard, "find", () => makeChain([
          { session_id: sTech, status: "FINALIZED", calculated_score: 80 },
          { session_id: sMock, status: "FINALIZED", calculated_score: 90 },
          { session_id: sCancel, status: "FINALIZED", calculated_score: 10 }, // excluded because session cancelled
        ])],
        [tbl_interview_feedback, "find", () => makeChain([
          {
            session_id: sTech,
            status: "PUBLISHED",
            category_ratings: [
              { category: "TECHNICAL", rating: 4, max_rating: 5 },
              { category: "COMMUNICATION", rating: 4, max_rating: 5 },
              { category: "HR", rating: 4.5, max_rating: 5 },
            ],
            internal_notes: { concerns: "Private evaluator note" },
          },
        ])],
        [tbl_paper, "find", () => makeChain([{ exam_id: "e1", evaluation_status: "evaluated", percentage: 80 }])],
        [tbl_prep_testattempt, "find", () => makeChain([])],
        [tbl_coding_practice_submission, "find", () => makeChain([])],
        [tbl_coding_problem, "find", () => makeChain([])],
        [tbl_training_progress, "find", () => makeChain([])],
        [tbl_training_attendance, "find", () => makeChain([])],
        [tbl_assignment_submission, "find", () => makeChain([])],
        [tbl_readiness_config, "findOne", () => makeChain(null)],
        [tbl_score_component, "find", () => makeChain([])],
        [tbl_student_readiness_score, "findOneAndUpdate", async (_f, u) => u],
        [tbl_student_readiness_history, "create", async (d) => d],
      ],
      async () => {
        const profile = await getInterviewReadinessProfile(stuA, { userId: stuA, role: "Student" });
        assert.equal(profile.readiness_status, "Ready");
        assert.ok(profile.overall_interview_score >= 80);
        assert.equal(profile.evaluated_sessions_count, 2);
        assert.equal(JSON.stringify(profile).includes("Private evaluator note"), false);

        const readiness = await recalculateStudentReadiness(stuA, { instituteId: instId, triggerSource: "MANUAL" });
        assert.equal(readiness.calculation_status, "CALCULATED");
        const intCat = readiness.category_breakdown.find((c) => c.key === "INTERVIEW");
        assert.equal(intCat.score, profile.overall_interview_score);
      },
    );
  });
});
