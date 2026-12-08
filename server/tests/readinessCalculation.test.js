import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student_readiness_score, {
  DEFAULT_READINESS_LEVELS,
  tbl_readiness_config,
  tbl_readiness_recalc_job,
  tbl_score_component,
  tbl_student_readiness_history,
} from "../src/modules/readiness/readiness.model.js";
import {
  calculateTargetReadiness,
  compareStudentReadinessHistory,
  computeReadinessScoreFromEvidence,
  getReadinessCalculationStatus,
  recalculateStudentReadiness,
} from "../src/modules/readiness/readiness.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_prep_testattempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
import tbl_scorecard from "../src/modules/interview/scorecard.model.js";
import tbl_academic_semester_record, {
  tbl_academic_grading_rule,
} from "../src/modules/readiness/academicPerformance.model.js";
import tbl_academic_history from "../src/modules/academicProfile/academicHistory.model.js";
import { tbl_assignment_submission } from "../src/modules/assignment/assignment.model.js";
import {
  tbl_training_attendance,
  tbl_training_progress,
} from "../src/modules/training/training.model.js";
import { tbl_skill_target_profile } from "../src/modules/readiness/skillGap.model.js";
import tbl_student_skill from "../src/modules/skills/studentSkill.model.js";
import tbl_skill_gap_snapshot from "../src/modules/readiness/skillGap.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    populate() { return c; },
    sort() { return c; },
    limit() { return c; },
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

describe("S13-10 Readiness Score Calculation", () => {
  it("computes deterministic weighted score, weighted_contribution, included/excluded counts, and min_coverage_percentage threshold", () => {
    const config = {
      min_overall_evidence_categories: 2,
      min_coverage_percentage: 50,
      categories: [
        { key: "ACADEMIC", name: "Academic", weight: 20, enabled: true, attempt_policy: "LATEST", missing_data_policy: "EXCLUDE_AND_REWEIGHT" },
        { key: "TECHNICAL", name: "Technical", weight: 30, enabled: true, attempt_policy: "AVERAGE", missing_data_policy: "EXCLUDE_AND_REWEIGHT" },
        { key: "CODING", name: "Coding", weight: 30, enabled: true, attempt_policy: "BEST", missing_data_policy: "EXCLUDE_AND_REWEIGHT" },
        { key: "INTERVIEW", name: "Interview", weight: 20, enabled: true, attempt_policy: "AVERAGE", missing_data_policy: "EXCLUDE_AND_REWEIGHT" },
      ],
      levels: DEFAULT_READINESS_LEVELS,
    };

    // 3/4 categories (75% >= 50%) -> CALCULATED
    const res1 = computeReadinessScoreFromEvidence(
      { ACADEMIC: [80], TECHNICAL: [70], CODING: [90], INTERVIEW: [] },
      config,
    );
    const res2 = computeReadinessScoreFromEvidence(
      { ACADEMIC: [80], TECHNICAL: [70], CODING: [90], INTERVIEW: [] },
      config,
    );
    // Deterministic
    assert.deepEqual(res1, res2);
    // (80*20 + 70*30 + 90*30) / 80 = 6400 / 80 = 80
    assert.equal(res1.overall_score, 80);
    assert.equal(res1.readiness_level, "Ready");
    assert.equal(res1.included_component_count, 3);
    assert.equal(res1.excluded_component_count, 1);
    assert.deepEqual(res1.excluded_components, ["INTERVIEW"]);
    const acadItem = res1.category_breakdown.find((c) => c.key === "ACADEMIC");
    assert.equal(acadItem.weighted_contribution, 20); // 80 * 20 / 80 = 20

    // Genuine zero score vs missing evidence
    const zeroScore = computeReadinessScoreFromEvidence(
      { ACADEMIC: [0], TECHNICAL: [0], CODING: [0], INTERVIEW: [] },
      config,
    );
    assert.equal(zeroScore.calculation_status, "CALCULATED");
    assert.equal(zeroScore.overall_score, 0);
    assert.equal(zeroScore.readiness_level, "Needs Improvement");

    // Below min_coverage_percentage (2/4 = 50% vs min 60%) -> INSUFFICIENT_DATA
    const lowCov = computeReadinessScoreFromEvidence(
      { ACADEMIC: [80], TECHNICAL: [80], CODING: [], INTERVIEW: [] },
      { ...config, min_coverage_percentage: 60 },
    );
    assert.equal(lowCov.calculation_status, "INSUFFICIENT_DATA");
    assert.equal(lowCov.overall_score, null);
  });

  it("prevents duplicate history snapshots for the same idempotencyKey and compares historical scores with IDOR protection", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const historyStore = [];

    await assert.rejects(
      () => compareStudentReadinessHistory(stuB, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuA, institute_id: instId, cgpa: 8.5 })],
        [tbl_academic_grading_rule, "findOne", () => makeChain(null)],
        [tbl_academic_semester_record, "find", () => makeChain([])],
        [tbl_academic_history, "find", () => makeChain([])],
        [tbl_paper, "find", () => makeChain([{ exam_id: "e1", evaluation_status: "evaluated", percentage: 80 }])],
        [tbl_exam, "find", () => makeChain([{ _id: "e1", title: "Quant Test" }])],
        [tbl_prep_testattempt, "find", () => makeChain([])],
        [tbl_coding_practice_submission, "find", () => makeChain([])],
        [tbl_coding_problem, "find", () => makeChain([])],
        [tbl_interview, "find", () => makeChain([])],
        [tbl_interview_feedback, "find", () => makeChain([])],
        [tbl_scorecard, "find", () => makeChain([])],
        [tbl_training_progress, "find", () => makeChain([])],
        [tbl_training_attendance, "find", () => makeChain([])],
        [tbl_assignment_submission, "find", () => makeChain([])],
        [tbl_readiness_config, "findOne", () => makeChain(null)],
        [tbl_score_component, "find", () => makeChain([])],
        [tbl_student_readiness_score, "findOneAndUpdate", async (_f, u) => u],
        [tbl_student_readiness_score, "findOne", () => makeChain(historyStore[0] || null)],
        [tbl_student_readiness_history, "findOne", (f) => makeChain(
          f.idempotency_key
            ? historyStore.find((h) => h.idempotency_key === f.idempotency_key) || null
            : historyStore[0] || null,
        )],
        [tbl_student_readiness_history, "create", async (d) => { historyStore.unshift(d); return d; }],
        [tbl_student_readiness_history, "find", () => makeChain(historyStore)],
      ],
      async () => {
        await recalculateStudentReadiness(stuA, { instituteId: instId, idempotencyKey: "evt-1", triggerSource: "AUTO_EVENT" });
        await recalculateStudentReadiness(stuA, { instituteId: instId, idempotencyKey: "evt-1", triggerSource: "AUTO_EVENT" });
        assert.equal(historyStore.length, 1);

        // Second distinct event creates a second history snapshot
        await recalculateStudentReadiness(stuA, { instituteId: instId, idempotencyKey: "evt-2", triggerSource: "MANUAL" });
        assert.equal(historyStore.length, 2);

        const cmp = await compareStudentReadinessHistory(stuA, { userId: stuA, role: "Student" });
        assert.equal(cmp.history.length, 2);
        assert.equal(cmp.score_delta, 0);
        assert.ok(cmp.strongest_components.length > 0);
      },
    );
  });

  it("computes target-specific readiness separately from general readiness and reports calculation queue status", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const p1 = new mongoose.Types.ObjectId();

    await withMocks(
      [
        [tbl_skill_target_profile, "find", () => makeChain([])],
        [tbl_student, "findById", () => makeChain({ _id: stuA, institute_id: instId, cgpa: 8.0 })],
        [tbl_coding_practice_submission, "find", () => makeChain([
          { problem_id: p1, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", passed_test_cases: 5, total_test_cases: 5, score: 100, max_score: 100, language: "javascript" },
        ])],
        [tbl_coding_problem, "find", () => makeChain([{ _id: p1, difficulty: "MEDIUM" }])],
        [tbl_paper, "find", () => makeChain([])],
        [tbl_exam, "find", () => makeChain([])],
        [tbl_prep_testattempt, "find", () => makeChain([])],
        [tbl_interview, "find", () => makeChain([])],
        [tbl_interview_feedback, "find", () => makeChain([])],
        [tbl_scorecard, "find", () => makeChain([])],
        [tbl_assignment_submission, "find", () => makeChain([])],
        [tbl_student_skill, "find", () => makeChain([])],
        [tbl_skill_gap_snapshot, "findOne", () => makeChain(null)],
        [tbl_skill_gap_snapshot, "create", async (d) => d],
        [tbl_readiness_config, "findOne", () => makeChain(null)],
      ],
      async () => {
        const target = await calculateTargetReadiness(stuA, {
          targetProfileCode: "FULL_STACK_DEV",
          actor: { userId: stuA, role: "Student", instituteId: instId },
        });
        assert.equal(target.is_target_specific, true);
        assert.equal(target.placement_eligibility_authoritative, false);
        assert.equal(target.target_profile_code, "FULL_STACK_DEV");
        assert.ok(target.target_readiness_score >= 80);
      },
    );

    await withMocks(
      [
        [tbl_readiness_recalc_job, "find", () => makeChain([{ status: "COMPLETED" }, { status: "PENDING" }, { status: "FAILED" }])],
        [tbl_audit_log, "find", () => makeChain([{ action: "READINESS_CONFIG_UPDATED" }])],
      ],
      async () => {
        const st = await getReadinessCalculationStatus({ userId: new mongoose.Types.ObjectId(), role: "Admin", instituteId: instId });
        assert.equal(st.queue_counts.COMPLETED, 1);
        assert.equal(st.queue_counts.PENDING, 1);
        assert.equal(st.queue_counts.FAILED, 1);
      },
    );
  });
});
