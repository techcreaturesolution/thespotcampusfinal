import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  buildAuthoritativeCodingResult,
  exportManagerCodingResultReport,
  getCodingSubmissionResult,
  getManagerCodingResultAnalytics,
  getStudentCodingResultDashboard,
  sanitizeExecutionErrorMessage,
  syncCodingResultToAssessment,
  syncCodingResultToRecruitment,
} from "../src/modules/codingProblem/codingProblem.service.js";

function withMocks(patches, fn) {
  const originals = [];
  for (const [obj, key, val] of patches) {
    originals.push([obj, key, obj[key]]);
    obj[key] = val;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [obj, key, val] of originals) {
        obj[key] = val;
      }
    });
}

function makeChain(result) {
  return {
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    lean() { return Promise.resolve(result); },
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
}

describe("S11-10 Coding Result and Feedback", () => {
  const instId = new mongoose.Types.ObjectId();
  const otherInstId = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const studentB = new mongoose.Types.ObjectId();
  const tpoId = new mongoose.Types.ObjectId();
  const prob1 = new mongoose.Types.ObjectId();
  const prob2 = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();

  it("sanitizes compiler/runtime paths and builds authoritative results for all status categories", () => {
    const cleaned = sanitizeExecutionErrorMessage(
      "D:\\app\\sandbox\\main.cpp:12:5: error: expected ';' before '}' at https://judge.internal/run"
    );
    assert.ok(!cleaned.includes("D:\\app"));
    assert.ok(!cleaned.includes("https://judge.internal"));
    assert.ok(cleaned.includes("[server-path]"));
    assert.ok(cleaned.includes("[provider-endpoint]"));

    const partial = buildAuthoritativeCodingResult({
      _id: new mongoose.Types.ObjectId(),
      submission_code: "SUB-P1",
      student_id: studentA,
      problem_id: prob1,
      language: "cpp",
      verdict: "WRONG_ANSWER",
      score: 40,
      max_score: 100,
      passed_test_cases: 2,
      total_test_cases: 5,
      public_test_summary: [{ name: "Sample 1", passed: true, verdict: "ACCEPTED" }],
      hidden_summary: { total: 4, passed: 1, failed: 3 },
    });
    assert.equal(partial.result_status, "PARTIALLY_ACCEPTED");
    assert.equal(partial.percentage_score, 40);
    assert.equal(partial.test_case_breakdown.public.passed, 1);
    assert.equal(partial.test_case_breakdown.hidden.failed, 3);
    assert.equal(partial.is_infrastructure_failure, false);

    const infraFail = buildAuthoritativeCodingResult({
      _id: new mongoose.Types.ObjectId(),
      student_id: studentA,
      problem_id: prob1,
      language: "python",
      submission_status: "FAILED",
      verdict: "RUNTIME_ERROR",
    });
    assert.equal(infraFail.result_status, "EVALUATION_FAILED");
    assert.equal(infraFail.is_infrastructure_failure, true);

    const pending = buildAuthoritativeCodingResult({
      _id: new mongoose.Types.ObjectId(),
      student_id: studentA,
      problem_id: prob1,
      language: "python",
      submission_status: "PENDING",
    });
    assert.equal(pending.result_status, "PENDING");
  });

  it("computes student result dashboard analytics across problems, categories, difficulties, and topics", async () => {
    const subs = [
      {
        _id: new mongoose.Types.ObjectId(),
        submission_code: "SUB-1",
        problem_id: prob1,
        student_id: studentA,
        institute_id: instId,
        language: "python",
        verdict: "WRONG_ANSWER",
        score: 30,
        max_score: 100,
        passed_test_cases: 1,
        total_test_cases: 3,
        createdAt: new Date("2026-12-01T10:00:00Z"),
      },
      {
        _id: new mongoose.Types.ObjectId(),
        submission_code: "SUB-2",
        problem_id: prob1,
        student_id: studentA,
        institute_id: instId,
        language: "python",
        verdict: "ACCEPTED",
        score: 100,
        max_score: 100,
        passed_test_cases: 3,
        total_test_cases: 3,
        createdAt: new Date("2026-12-01T10:15:00Z"),
      },
      {
        _id: new mongoose.Types.ObjectId(),
        submission_code: "SUB-3",
        problem_id: prob2,
        student_id: studentA,
        institute_id: instId,
        language: "cpp",
        verdict: "TIME_LIMIT_EXCEEDED",
        score: 0,
        max_score: 100,
        passed_test_cases: 0,
        total_test_cases: 4,
        createdAt: new Date("2026-12-01T11:00:00Z"),
      },
    ];

    const problems = [
      { _id: prob1, title: "Two Sum", difficulty: "Easy", category_name: "Arrays", topic_name: "Hashing", tags: ["array"] },
      { _id: prob2, title: "Shortest Path", difficulty: "Hard", category_name: "Graphs", topic_name: "Dijkstra", tags: ["graph"] },
    ];

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instId })],
        [tbl_coding_practice_submission, "find", () => makeChain(subs)],
        [tbl_coding_problem, "find", () => makeChain(problems)],
      ],
      async () => {
        const dash = await getStudentCodingResultDashboard({}, { userId: studentA, role: "Student" });
        assert.equal(dash.summary.total_problems_attempted, 2);
        assert.equal(dash.summary.total_problems_solved, 1);
        assert.equal(dash.summary.best_score, 100);
        assert.equal(dash.difficulty_wise.length, 2);
        assert.equal(dash.category_wise.length, 2);
        assert.ok(dash.areas_needing_improvement.some((t) => t.topic === "Dijkstra"));
        const twoSum = dash.problem_wise.find((p) => p.title === "Two Sum");
        assert.equal(twoSum.improvement_between_attempts, 70);
      }
    );
  });

  it("enforces IDOR and institute isolation on result details, manager analytics, CSV export, and syncs", async () => {
    const subId = new mongoose.Types.ObjectId();
    const assessmentSub = {
      _id: subId,
      submission_code: "SUB-ASM",
      problem_id: prob1,
      student_id: studentB,
      institute_id: otherInstId,
      language: "java",
      submission_type: "ASSESSMENT",
      exam_id: examId,
      verdict: "ACCEPTED",
      score: 100,
      max_score: 100,
      passed_test_cases: 5,
      total_test_cases: 5,
      evaluation_history: [],
      save: async () => {},
      createdAt: new Date(),
    };

    const instSubId = new mongoose.Types.ObjectId();
    const instAssessmentSub = {
      ...assessmentSub,
      _id: instSubId,
      student_id: studentA,
      institute_id: instId,
      evaluation_history: [],
      save: async () => {},
    };

    const driveSubId = new mongoose.Types.ObjectId();
    const driveSub = {
      ...instAssessmentSub,
      _id: driveSubId,
      submission_type: "RECRUITMENT_ROUND",
      exam_id: null,
      placement_drive_id: driveId,
    };

    const byId = {
      [String(subId)]: assessmentSub,
      [String(instSubId)]: instAssessmentSub,
      [String(driveSubId)]: driveSub,
    };

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instId })],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoId, institute_id: instId })],
        [tbl_coding_practice_submission, "findById", (id) => makeChain(byId[String(id)] || null)],
        [tbl_coding_practice_submission, "find", () => makeChain([instAssessmentSub, driveSub])],
        [tbl_coding_problem, "find", () => makeChain([{ _id: prob1, title: "Two Sum", difficulty: "Easy", category_name: "Arrays" }])],
        [tbl_coding_problem, "findOne", () => makeChain({ _id: prob1, title: "Two Sum", difficulty: "Easy", category_name: "Arrays" })],
      ],
      async () => {
        // Student A cannot view Student B's result
        await assert.rejects(
          () => getCodingSubmissionResult(subId, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 403
        );

        // Student cannot access manager analytics or CSV export
        await assert.rejects(
          () => getManagerCodingResultAnalytics({}, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 403
        );
        await assert.rejects(
          () => exportManagerCodingResultReport({ format: "csv" }, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 403
        );

        // TPO gets institute analytics & CSV export without hidden test data
        const analytics = await getManagerCodingResultAnalytics({}, { userId: tpoId, role: "TPO" });
        assert.equal(analytics.summary.total_submissions, 2);
        assert.equal(analytics.assessment_wise.length, 1);
        assert.equal(analytics.recruitment_round_wise.length, 1);

        const csvExport = await exportManagerCodingResultReport({ format: "csv" }, { userId: tpoId, role: "TPO" });
        assert.equal(csvExport.format, "csv");
        assert.ok(csvExport.csv.includes("result_id,submission_id"));
        assert.ok(!csvExport.csv.includes("expected_output"));

        // Assessment sync prevents duplicates
        const sync1 = await syncCodingResultToAssessment(instSubId, { userId: tpoId, role: "TPO" });
        assert.equal(sync1.synced, true);
        const sync2 = await syncCodingResultToAssessment(instSubId, { userId: tpoId, role: "TPO" });
        assert.equal(sync2.duplicate_prevented, true);

        // Recruitment sync never auto-decides
        const recSync = await syncCodingResultToRecruitment(driveSubId, { userId: tpoId, role: "TPO" });
        assert.equal(recSync.synced, true);
        assert.equal(recSync.auto_decision_applied, false);
      }
    );
  });
});
