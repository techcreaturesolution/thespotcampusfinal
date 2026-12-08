import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  calculateCodingTechnicalPerformance,
  calculateLanguageProficiency,
  calculatePracticalTechnicalScore,
  calculateTechnicalAssessmentScore,
  calculateTechnicalInterviewScore,
  evaluateTechnicalSkills,
  getTechnicalReadinessProfile,
} from "../src/modules/readiness/technicalSkill.service.js";
import tbl_student_readiness_score, {
  tbl_readiness_config,
  tbl_score_component,
  tbl_student_readiness_history,
} from "../src/modules/readiness/readiness.model.js";
import { recalculateStudentReadiness } from "../src/modules/readiness/readiness.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_student_skill from "../src/modules/skills/studentSkill.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_prep_testattempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
import { tbl_assignment_submission } from "../src/modules/assignment/assignment.model.js";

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

describe("S13-04 Technical Skills Component", () => {
  it("evaluates coding submissions with difficulty weights, excludes RUN_SAMPLE/PENDING/compilation errors, and deduplicates per problem", () => {
    const p1 = new mongoose.Types.ObjectId();
    const p2 = new mongoose.Types.ObjectId();
    const p3 = new mongoose.Types.ObjectId();

    const problemsById = {
      [String(p1)]: { _id: p1, difficulty: "EASY" },   // weight 1.0
      [String(p2)]: { _id: p2, difficulty: "HARD" },   // weight 1.6
      [String(p3)]: { _id: p3, difficulty: "MEDIUM" }, // weight 1.3
    };

    const subs = [
      // RUN_SAMPLE ignored
      { problem_id: p1, mode: "RUN_SAMPLE", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", score: 100, max_score: 100, language: "python" },
      // PENDING ignored
      { problem_id: p1, mode: "SUBMIT", evaluation_status: "PENDING", submission_status: "QUEUED", score: 100, max_score: 100, language: "python" },
      // Accepted EASY problem (100%) + duplicate lower attempt (50% BEST -> 100%)
      { problem_id: p1, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "WRONG_ANSWER", passed_test_cases: 1, total_test_cases: 2, language: "python" },
      { problem_id: p1, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", score: 100, max_score: 100, language: "python" },
      // Partial HARD problem (50%)
      { problem_id: p2, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "WRONG_ANSWER", passed_test_cases: 2, total_test_cases: 4, language: "java" },
      // Compilation error MEDIUM problem -> 0%
      { problem_id: p3, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "COMPILATION_ERROR", score: 0, max_score: 100, language: "cpp" },
    ];

    const res = calculateCodingTechnicalPerformance(subs, problemsById, { attemptRule: "BEST" });
    // (100*1.0 + 50*1.6 + 0*1.3) / (1.0 + 1.6 + 1.3) = 180 / 3.9 = 46.15
    assert.equal(res.evaluated_problems, 3);
    assert.equal(res.accepted_problems, 1);
    assert.equal(res.score, 46.15);
    assert.deepEqual(res.difficulty_breakdown, { EASY: 1, MEDIUM: 1, HARD: 1 });
  });

  it("distinguishes verified language proficiency from self-declared skills", () => {
    const subs = [
      { problem_id: "p1", mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", score: 100, max_score: 100, language: "python" },
      { problem_id: "p2", mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", score: 80, max_score: 100, language: "python" },
    ];
    const selfSkills = [
      { skill_id: { skill_name: "Kubernetes" }, proficiency: "ADVANCED", is_deleted: false },
    ];

    const prof = calculateLanguageProficiency(subs, selfSkills);
    assert.equal(prof.verified_languages.length, 1);
    assert.equal(prof.verified_languages[0].language, "python");
    assert.equal(prof.verified_languages[0].verified_score, 90);
    assert.equal(prof.verified_languages[0].verified, true);
    assert.equal(prof.self_declared_skills.length, 1);
    assert.equal(prof.self_declared_skills[0].skill_name, "Kubernetes");
    assert.equal(prof.self_declared_skills[0].verified, false);
  });

  it("computes technical assessment, practical assignment, and technical interview scores and handles missing data", () => {
    const assess = calculateTechnicalAssessmentScore(
      [{ exam_id: "e1", evaluation_status: "evaluated", percentage: 70 }, { exam_id: "e1", evaluation_status: "evaluated", percentage: 90 }],
      [{ test_id: "t1", percentage: 80 }],
      "BEST",
    );
    assert.equal(assess.score, 85); // (90 + 80) / 2

    const practical = calculatePracticalTechnicalScore([{ marks_obtained: 88 }, { marks_obtained: null }]);
    assert.equal(practical.score, 88);
    assert.equal(practical.assignment_count, 1);

    const interview = calculateTechnicalInterviewScore([{ technical_rating: 4.5 }]);
    assert.equal(interview.score, 90);

    const missing = calculateTechnicalInterviewScore([]);
    assert.equal(missing.missing_data, true);
    assert.equal(missing.score, null);
  });

  it("enforces student self-isolation and integrates technical skills with S13-01 & S13-02", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const p1 = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getTechnicalReadinessProfile(stuB, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuA, institute_id: instId, cgpa: 8.0 })],
        [tbl_coding_practice_submission, "find", () => makeChain([
          { problem_id: p1, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", score: 100, max_score: 100, language: "javascript" },
        ])],
        [tbl_coding_problem, "find", () => makeChain([{ _id: p1, difficulty: "MEDIUM" }])],
        [tbl_paper, "find", () => makeChain([{ exam_id: "e1", evaluation_status: "evaluated", percentage: 80 }])],
        [tbl_prep_testattempt, "find", () => makeChain([])],
        [tbl_assignment_submission, "find", () => makeChain([{ marks_obtained: 85 }])],
        [tbl_interview_feedback, "find", () => makeChain([{ technical_rating: 4, overall_rating: 4, communication_rating: 4 }])],
        [tbl_student_skill, "find", () => makeChain([])],
        [tbl_readiness_config, "findOne", () => makeChain(null)],
        [tbl_score_component, "find", () => makeChain([])],
        [tbl_student_readiness_score, "findOneAndUpdate", async (_f, u) => u],
        [tbl_student_readiness_history, "create", async (d) => d],
      ],
      async () => {
        const tech = await evaluateTechnicalSkills(stuA, { instituteId: instId });
        assert.ok(tech.overall_technical_score >= 85);
        assert.equal(tech.evidence_coverage_percentage, 100);
        assert.equal(tech.language_proficiency[0].language, "javascript");

        const readiness = await recalculateStudentReadiness(stuA, { instituteId: instId, triggerSource: "MANUAL" });
        assert.equal(readiness.calculation_status, "CALCULATED");
        const techCat = readiness.category_breakdown.find((c) => c.key === "TECHNICAL");
        assert.equal(techCat.score, tech.overall_technical_score);
      },
    );
  });
});
