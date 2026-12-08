import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_execution_job,
  tbl_coding_language_config,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  compareStudentSubmissions,
  exportSubmissionReport,
  getSubmissionDashboardStats,
  getSubmissionEvaluation,
  listCodingSubmissions,
  runCodingProblemPractice,
} from "../src/modules/codingProblem/codingProblem.service.js";
import { setSandboxRunner } from "../src/modules/exam/codeExecution.service.js";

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
    skip() { return this; },
    select() { return this; },
    lean() { return Promise.resolve(result); },
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
}

describe("S11-09 Submission Management Service", () => {
  const instId = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const studentB = new mongoose.Types.ObjectId();
  const tpoId = new mongoose.Types.ObjectId();
  const problemId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();

  const problemDoc = {
    _id: problemId,
    title: "Two Sum",
    slug: "two-sum",
    status: "PUBLISHED",
    scope: "INSTITUTE",
    institute_id: instId,
    current_version: 1,
    scoring_mode: "PARTIAL",
    supported_languages: ["python", "javascript"],
    time_limit_ms: 2000,
    memory_limit_mb: 256,
  };

  it("creates structured submission records with submission_code, attempt_number, context, and notification", async () => {
    const createdSubs = [];
    const createdNotifs = [];

    setSandboxRunner(async () => ({
      stdout: "3\n",
      stderr: "",
      compile_output: "",
      exit_code: 0,
      runtime_ms: 15,
      memory_kb: 1024,
      timed_out: false,
      status_label: "OK",
    }));

    try {
      await withMocks(
        [
          [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instId })],
          [tbl_coding_problem, "findOne", () => makeChain(problemDoc)],
          [tbl_coding_language_config, "find", () => makeChain([])],
          [
            tbl_coding_problem_test_case,
            "find",
            () =>
              makeChain([
                {
                  _id: new mongoose.Types.ObjectId(),
                  type: "SAMPLE",
                  input: "1 2",
                  expected_output: "3",
                  weight: 10,
                  is_active: true,
                },
              ]),
          ],
          [tbl_coding_execution_job, "create", async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc })],
          [tbl_coding_execution_job, "findOneAndUpdate", async () => ({})],
          [tbl_coding_practice_submission, "countDocuments", async () => 2],
          [
            tbl_coding_practice_submission,
            "create",
            async (doc) => {
              const saved = { _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...doc };
              createdSubs.push(saved);
              return saved;
            },
          ],
          [
            tbl_notification,
            "create",
            async (doc) => {
              createdNotifs.push(doc);
              return doc;
            },
          ],
        ],
        async () => {
          const res = await runCodingProblemPractice(
            problemId,
            {
              mode: "SUBMIT",
              language: "python",
              source_code: "print(3)",
              submission_type: "ASSESSMENT",
              exam_id: String(examId),
            },
            { userId: studentA, role: "Student" }
          );

          assert.equal(res.verdict, "ACCEPTED");
          assert.ok(res.submission_code.startsWith("SUB-"));
          assert.equal(res.submission_type, "ASSESSMENT");
          assert.equal(res.attempt_number, 3);
          assert.equal(createdSubs.length, 1);
          assert.equal(createdSubs[0].submission_type, "ASSESSMENT");
          assert.equal(String(createdSubs[0].exam_id), String(examId));
          assert.equal(createdNotifs.length, 1);
          assert.equal(createdNotifs[0].type, "CODING_SUBMISSION");
        }
      );
    } finally {
      setSandboxRunner(null);
    }
  });

  it("lists submissions with student own-only scoping, filtering, search, and pagination", async () => {
    const subs = [
      {
        _id: new mongoose.Types.ObjectId(),
        submission_code: "SUB-AAA111",
        problem_id: problemId,
        student_id: studentA,
        institute_id: instId,
        language: "python",
        submission_type: "PRACTICE",
        verdict: "ACCEPTED",
        score: 100,
        max_score: 100,
        passed_test_cases: 5,
        total_test_cases: 5,
        runtime_ms: 20,
        memory_kb: 512,
        createdAt: new Date(),
      },
      {
        _id: new mongoose.Types.ObjectId(),
        submission_code: "SUB-BBB222",
        problem_id: problemId,
        student_id: studentA,
        institute_id: instId,
        language: "javascript",
        submission_type: "ASSESSMENT",
        verdict: "WRONG_ANSWER",
        score: 20,
        max_score: 100,
        passed_test_cases: 1,
        total_test_cases: 5,
        runtime_ms: 35,
        memory_kb: 600,
        createdAt: new Date(),
      },
    ];

    let capturedFilter = null;
    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instId })],
        [
          tbl_coding_practice_submission,
          "find",
          (filter) => {
            capturedFilter = filter;
            return makeChain(subs);
          },
        ],
      ],
      async () => {
        const res = await listCodingSubmissions(
          { search: "SUB-AAA", page: 1, limit: 10 },
          { userId: studentA, role: "Student" }
        );
        assert.equal(String(capturedFilter.student_id), String(studentA));
        assert.equal(res.submissions.length, 1);
        assert.equal(res.submissions[0].submission_code, "SUB-AAA111");
        assert.equal(res.pagination.total, 1);
      }
    );
  });

  it("compares two student submissions and blocks cross-student IDOR access", async () => {
    const sub1Id = new mongoose.Types.ObjectId();
    const sub2Id = new mongoose.Types.ObjectId();
    const subOtherId = new mongoose.Types.ObjectId();

    const sub1 = {
      _id: sub1Id,
      submission_code: "SUB-111",
      problem_id: problemId,
      student_id: studentA,
      institute_id: instId,
      language: "python",
      source_code: "x = 1\nprint(x)",
      score: 50,
      max_score: 100,
      runtime_ms: 40,
      memory_kb: 1000,
      verdict: "WRONG_ANSWER",
      createdAt: new Date(),
    };
    const sub2 = {
      _id: sub2Id,
      submission_code: "SUB-222",
      problem_id: problemId,
      student_id: studentA,
      institute_id: instId,
      language: "python",
      source_code: "x = 2\nprint(x)",
      score: 100,
      max_score: 100,
      runtime_ms: 15,
      memory_kb: 900,
      verdict: "ACCEPTED",
      createdAt: new Date(),
    };
    const subOther = {
      ...sub2,
      _id: subOtherId,
      student_id: studentB,
    };

    const byId = {
      [String(sub1Id)]: sub1,
      [String(sub2Id)]: sub2,
      [String(subOtherId)]: subOther,
    };

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instId })],
        [tbl_coding_practice_submission, "findById", (id) => makeChain(byId[String(id)] || null)],
      ],
      async () => {
        const cmp = await compareStudentSubmissions(sub1Id, sub2Id, { userId: studentA, role: "Student" });
        assert.equal(cmp.comparison.same_problem, true);
        assert.equal(cmp.comparison.score_delta, 50);
        assert.equal(cmp.comparison.runtime_delta_ms, -25);
        assert.equal(cmp.comparison.changed_lines, 1);

        await assert.rejects(
          () => compareStudentSubmissions(sub1Id, subOtherId, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 403
        );
      }
    );
  });

  it("provides manager dashboard stats, sanitized report export, and full evaluation details", async () => {
    const subId = new mongoose.Types.ObjectId();
    const subDoc = {
      _id: subId,
      submission_code: "SUB-EXP01",
      problem_id: problemId,
      student_id: studentA,
      institute_id: instId,
      language: "cpp",
      mode: "SUBMIT",
      submission_type: "RECRUITMENT_ROUND",
      attempt_number: 1,
      submission_status: "COMPLETED",
      verdict: "ACCEPTED",
      score: 100,
      max_score: 100,
      passed_test_cases: 4,
      total_test_cases: 4,
      runtime_ms: 12,
      memory_kb: 800,
      source_code: "int main() { return 0; }",
      hidden_summary: { total: 2, passed: 2, failed: 0 },
      createdAt: new Date(),
    };

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instId })],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoId, institute_id: instId })],
        [tbl_coding_practice_submission, "find", () => makeChain([subDoc])],
        [tbl_coding_practice_submission, "findById", () => makeChain(subDoc)],
      ],
      async () => {
        await assert.rejects(
          () => getSubmissionDashboardStats({}, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 403
        );

        const stats = await getSubmissionDashboardStats({}, { userId: tpoId, role: "TPO" });
        assert.equal(stats.total_submissions, 1);
        assert.equal(stats.acceptance_rate, 100);
        assert.equal(stats.type_breakdown.RECRUITMENT_ROUND, 1);

        const exp = await exportSubmissionReport({}, { userId: tpoId, role: "TPO" });
        assert.equal(exp.total_rows, 1);
        assert.equal(exp.rows[0].submission_code, "SUB-EXP01");
        assert.equal("expected_output" in exp.rows[0], false);

        const evalDetail = await getSubmissionEvaluation(subId, { userId: studentA, role: "Student" });
        assert.equal(evalDetail.submission.submission_code, "SUB-EXP01");
        assert.equal(evalDetail.submission.source_code, "int main() { return 0; }");
      }
    );
  });
});
