import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_language_config,
  tbl_coding_practice_submission,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  getAdminCodingOverview,
  getFacultyCodingOverview,
  getStudentCodingCategoryAnalytics,
  getStudentCodingDifficultyAnalytics,
  getStudentCodingEfficiencyAnalytics,
  getStudentCodingLanguageAnalytics,
  getStudentCodingOverview,
  getStudentCodingRecommendations,
  getStudentCodingTrendsAnalytics,
  getTpoCodingOverview,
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

describe("S11-11 Coding Performance Analytics", () => {
  const instId = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const tpoId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  const p1 = new mongoose.Types.ObjectId();
  const p2 = new mongoose.Types.ObjectId();
  const p3 = new mongoose.Types.ObjectId();

  const subs = [
    // p1: failed once then accepted -> 1 unique solved, 2 submissions, 2 attempts to solve
    {
      _id: new mongoose.Types.ObjectId(),
      submission_code: "SUB-A1",
      problem_id: p1,
      student_id: studentA,
      institute_id: instId,
      language: "python",
      submission_type: "PRACTICE",
      verdict: "WRONG_ANSWER",
      score: 20,
      max_score: 100,
      passed_test_cases: 1,
      total_test_cases: 4,
      runtime_ms: 25,
      memory_kb: 1000,
      createdAt: new Date("2026-12-01T10:00:00Z"),
    },
    {
      _id: new mongoose.Types.ObjectId(),
      submission_code: "SUB-A2",
      problem_id: p1,
      student_id: studentA,
      institute_id: instId,
      language: "python",
      submission_type: "PRACTICE",
      verdict: "ACCEPTED",
      score: 100,
      max_score: 100,
      passed_test_cases: 4,
      total_test_cases: 4,
      runtime_ms: 15,
      memory_kb: 900,
      createdAt: new Date("2026-12-01T10:15:00Z"),
    },
    // Repeat accepted submission for p1 -> still only 1 unique problem solved!
    {
      _id: new mongoose.Types.ObjectId(),
      submission_code: "SUB-A3",
      problem_id: p1,
      student_id: studentA,
      institute_id: instId,
      language: "python",
      submission_type: "ASSESSMENT",
      verdict: "ACCEPTED",
      score: 100,
      max_score: 100,
      passed_test_cases: 4,
      total_test_cases: 4,
      runtime_ms: 14,
      memory_kb: 880,
      createdAt: new Date("2026-12-02T10:15:00Z"),
    },
    // p2: infra failure (must be separated from student coding mistakes)
    {
      _id: new mongoose.Types.ObjectId(),
      submission_code: "SUB-A4",
      problem_id: p2,
      student_id: studentA,
      institute_id: instId,
      language: "legacy-lang",
      submission_type: "RECRUITMENT_ROUND",
      submission_status: "FAILED",
      verdict: "RUNTIME_ERROR",
      score: 0,
      max_score: 100,
      createdAt: new Date("2026-12-03T10:15:00Z"),
    },
  ];

  const problems = [
    { _id: p1, title: "Two Sum", slug: "two-sum", difficulty: "Easy", category_name: "Arrays", topic_name: "Hashing", tags: ["array"], status: "PUBLISHED" },
    { _id: p2, title: "DP Knapsack", slug: "knapsack", difficulty: "Hard", category_name: "Dynamic Programming", topic_name: "DP", tags: ["dp"], status: "PUBLISHED" },
    { _id: p3, title: "Binary Search", slug: "binary-search", difficulty: "Easy", category_name: "Searching", topic_name: "Binary Search", tags: ["bs"], status: "PUBLISHED" },
  ];

  it("distinguishes unique problems solved from total successful submissions and separates contexts", async () => {
    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instId })],
        [tbl_coding_practice_submission, "find", () => makeChain(subs)],
        [tbl_coding_problem, "find", () => makeChain(problems)],
        [tbl_coding_language_config, "find", () => makeChain([{ language: "python", display_name: "Python 3", is_active: true }])],
      ],
      async () => {
        const overview = await getStudentCodingOverview({}, { userId: studentA, role: "Student" });
        assert.equal(overview.summary.total_problems_attempted, 2);
        assert.equal(overview.summary.unique_problems_solved, 1);
        assert.equal(overview.summary.total_successful_submissions, 2);
        assert.equal(overview.summary.current_streak_days, 3);
        assert.equal(overview.context_breakdown.PRACTICE.total_submissions, 2);
        assert.equal(overview.context_breakdown.ASSESSMENT.total_submissions, 1);
        assert.equal(overview.context_breakdown.RECRUITMENT_ROUND.total_submissions, 1);

        const diff = await getStudentCodingDifficultyAnalytics({}, { userId: studentA, role: "Student" });
        const easy = diff.difficulties.find((d) => d.difficulty === "Easy");
        assert.equal(easy.unique_problems_solved, 1);
        assert.equal(easy.average_attempts_to_solve, 2);

        const cats = await getStudentCodingCategoryAnalytics({}, { userId: studentA, role: "Student" });
        assert.ok(cats.categories.some((c) => c.category_name === "Arrays"));

        const langs = await getStudentCodingLanguageAnalytics({}, { userId: studentA, role: "Student" });
        assert.equal(langs.most_used_language, "python");
        const legacy = langs.languages.find((l) => l.language === "legacy-lang");
        assert.equal(legacy.is_active, false);

        const trends = await getStudentCodingTrendsAnalytics({}, { userId: studentA, role: "Student" });
        assert.equal(trends.timeline.length, 3);

        const eff = await getStudentCodingEfficiencyAnalytics({}, { userId: studentA, role: "Student" });
        assert.equal(eff.infrastructure_failures, 1);
        assert.equal(eff.error_frequencies.RUNTIME_ERROR, 0);

        const recs = await getStudentCodingRecommendations({}, { userId: studentA, role: "Student" });
        assert.ok(recs.recommendations.some((r) => String(r.problem_id) === String(p3)));
      }
    );
  });

  it("enforces RBAC on admin, TPO, and faculty analytics and rejects invalid date ranges", async () => {
    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instId })],
        [tbl_student, "find", () => makeChain([{ _id: studentA, student_name: "Alice", academic_batch: "2026", institute_id: instId }])],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoId, institute_id: instId })],
        [tbl_coding_practice_submission, "find", () => makeChain(subs)],
        [tbl_coding_problem, "find", () => makeChain(problems)],
      ],
      async () => {
        await assert.rejects(
          () => getStudentCodingOverview({ date_from: "2026-12-10", date_to: "2026-12-01" }, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 400
        );

        await assert.rejects(
          () => getAdminCodingOverview({}, { userId: tpoId, role: "TPO" }),
          (err) => err.statusCode === 403
        );
        await assert.rejects(
          () => getTpoCodingOverview({}, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 403
        );
        await assert.rejects(
          () => getFacultyCodingOverview({}, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 403
        );

        const adminOv = await getAdminCodingOverview({}, { userId: adminId, role: "Admin" });
        assert.equal(adminOv.summary.unique_problems_solved, 1);

        const tpoOv = await getTpoCodingOverview({}, { userId: tpoId, role: "TPO" });
        assert.equal(tpoOv.batch_comparison.length, 1);
        assert.equal(tpoOv.batch_comparison[0].batch, "2026");

        const facOv = await getFacultyCodingOverview({}, { userId: tpoId, role: "Faculty", instituteId: instId });
        assert.equal(facOv.summary.total_submissions, 4);
      }
    );
  });
});
