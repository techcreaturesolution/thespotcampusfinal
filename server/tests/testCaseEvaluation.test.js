import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_execution_job,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "../src/modules/codingProblem/codingProblem.model.js";
import {
  compareOutputs,
  executeAndEvaluateTestCases,
  setSandboxRunner,
} from "../src/modules/exam/codeExecution.service.js";
import {
  createCodingProblem,
  deleteProblemTestCase,
  getProblemEvaluationStats,
  getProblemTestCaseDetails,
  getSubmissionEvaluation,
  reEvaluateSubmission,
  runCodingProblemPractice,
} from "../src/modules/codingProblem/codingProblem.service.js";

const oid = () => new mongoose.Types.ObjectId();

function createStore() {
  const problems = [];
  const jobs = [];
  const submissions = [];
  const testCases = [];
  const versions = [];

  const matchesFilter = (doc, filter = {}) => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === "$or") {
        if (!v.some((sub) => matchesFilter(doc, sub))) return false;
      } else if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof mongoose.Types.ObjectId)) {
        if ("$ne" in v && String(doc[k]) === String(v.$ne)) return false;
        if ("$in" in v && !v.$in.map(String).includes(String(doc[k]))) return false;
      } else {
        if (String(doc[k] ?? "") !== String(v ?? "")) return false;
      }
    }
    return true;
  };

  const makeChain = (arr) => {
    let data = [...arr];
    const chain = {
      sort() { return chain; },
      skip(n) { data = data.slice(n); return chain; },
      limit(n) { data = data.slice(0, n); return chain; },
      select() { return chain; },
      lean: async () => data.map((d) => ({ ...d })),
      then: (res, rej) => Promise.resolve(data).then(res, rej),
    };
    return chain;
  };

  const wrapDoc = (arr, raw) => {
    const doc = { ...raw };
    doc.save = async () => {
      const idx = arr.findIndex((x) => String(x._id) === String(doc._id));
      if (idx >= 0) arr[idx] = { ...doc };
      return doc;
    };
    doc.toObject = () => ({ ...doc });
    return doc;
  };

  return {
    submissions,
    installMocks(originals) {
      const patch = (model, arr) => {
        originals.push([model, "find", model.find]);
        originals.push([model, "findOne", model.findOne]);
        originals.push([model, "findById", model.findById]);
        originals.push([model, "create", model.create]);
        originals.push([model, "findOneAndUpdate", model.findOneAndUpdate]);

        model.find = (filter = {}) => makeChain(arr.filter((d) => matchesFilter(d, filter)));
        model.findOne = (filter = {}) => {
          const found = arr.find((d) => matchesFilter(d, filter));
          const wrapped = found ? wrapDoc(arr, found) : null;
          return {
            lean: async () => (wrapped ? { ...wrapped } : null),
            then: (res, rej) => Promise.resolve(wrapped).then(res, rej),
          };
        };
        model.findById = (id) => model.findOne({ _id: id });
        model.create = async (payload) => {
          const doc = { _id: payload._id || oid(), createdAt: new Date(), updatedAt: new Date(), is_deleted: false, ...payload };
          arr.push(doc);
          return wrapDoc(arr, doc);
        };
        model.findOneAndUpdate = async (filter, update) => {
          const idx = arr.findIndex((d) => matchesFilter(d, filter));
          if (idx >= 0) {
            arr[idx] = { ...arr[idx], ...update, updatedAt: new Date() };
            return wrapDoc(arr, arr[idx]);
          }
          const created = { _id: oid(), ...update, createdAt: new Date(), updatedAt: new Date() };
          arr.push(created);
          return wrapDoc(arr, created);
        };
      };

      patch(tbl_coding_problem, problems);
      patch(tbl_coding_execution_job, jobs);
      patch(tbl_coding_practice_submission, submissions);
      patch(tbl_coding_problem_test_case, testCases);
      patch(tbl_coding_problem_version, versions);
    },
  };
}

describe("S11-07 Test-Case Evaluation", () => {
  let originals;
  let store;
  const instA = oid();
  const tpoActor = { userId: oid(), role: "TPO", instituteId: instA };
  const stuA1 = { userId: oid(), role: "Student", instituteId: instA };
  const stuA2 = { userId: oid(), role: "Student", instituteId: instA };

  beforeEach(() => {
    originals = [];
    store = createStore();
    store.installMocks(originals);
    setSandboxRunner(async ({ stdin }) => ({
      stdout: stdin.trim() === "1" ? "10" : "WRONG",
      runtime_ms: 12,
      memory_kb: 1024,
    }));
  });

  afterEach(() => {
    setSandboxRunner(null);
    for (const [model, method, fn] of originals) {
      model[method] = fn;
    }
  });

  it("supports strict, trim, case-insensitive, and numeric-tolerance output comparison and partial/all-or-nothing scoring", async () => {
    assert.equal(compareOutputs("hello ", "hello", { mode: "STRICT" }), false);
    assert.equal(compareOutputs("hello \r\n", "hello", { mode: "TRIM" }), true);
    assert.equal(compareOutputs("YES", "yes", { mode: "CASE_INSENSITIVE" }), true);
    assert.equal(compareOutputs("3.141592", "3.141593", { mode: "NUMERIC_TOLERANCE", tolerance: 1e-5 }), true);

    // Partial scoring: 1 of 2 equal-weight cases passes -> 5 / 10 marks
    const partialRes = await executeAndEvaluateTestCases({
      language: "python",
      sourceCode: "print()",
      problem: { marks: 10, scoring_mode: "PARTIAL", supported_languages: ["python"] },
      testCases: [
        { type: "PUBLIC", input: "1", expected_output: "10", weight: 1 },
        { type: "HIDDEN", input: "2", expected_output: "20", weight: 1 },
      ],
    });
    assert.equal(partialRes.score, 5);
    assert.equal(partialRes.passed_test_cases, 1);
    assert.equal(partialRes.hidden_summary.total, 1);
    assert.equal(partialRes.hidden_summary.failed, 1);

    // All-or-nothing scoring: 1 of 2 passes -> 0 / 10 marks
    const aonRes = await executeAndEvaluateTestCases({
      language: "python",
      sourceCode: "print()",
      problem: { marks: 10, scoring_mode: "ALL_OR_NOTHING", supported_languages: ["python"] },
      testCases: [
        { type: "PUBLIC", input: "1", expected_output: "10", weight: 1 },
        { type: "HIDDEN", input: "2", expected_output: "20", weight: 1 },
      ],
    });
    assert.equal(aonRes.score, 0);
  });

  it("protects hidden test cases, tracks submission evaluation, supports manager re-evaluation, and computes problem stats", async () => {
    const { problem } = await createCodingProblem(
      {
        title: "Eval Test",
        slug: "eval-test",
        description: "Desc",
        statement: "Stmt",
        marks: 20,
        scoring_mode: "PARTIAL",
        supported_languages: ["python"],
        test_cases: [
          { type: "PUBLIC", name: "Pub 1", input: "1", expected_output: "10", weight: 1, order: 1 },
          { type: "HIDDEN", name: "Hid 1", input: "2", expected_output: "20", weight: 1, order: 2 },
        ],
        status: "PUBLISHED",
      },
      tpoActor
    );

    const hiddenTc = problem.test_cases.find((t) => t.type === "HIDDEN");
    const publicTc = problem.test_cases.find((t) => t.type === "PUBLIC");

    // Student blocked from hidden test case details, allowed for public
    await assert.rejects(
      () => getProblemTestCaseDetails(problem._id, hiddenTc._id, stuA1),
      /Hidden test cases cannot be accessed/
    );
    const pubDetail = await getProblemTestCaseDetails(problem._id, publicTc._id, stuA1);
    assert.equal(pubDetail.test_case.type, "PUBLIC");

    // Student submits solution
    const submitRes = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "print(10)", mode: "SUBMIT" },
      stuA1
    );
    assert.equal(submitRes.score, 10);
    assert.equal(submitRes.hidden_summary.total, 1);
    assert.equal(submitRes.public_results.length, 1);

    const subId = store.submissions[0]._id;

    // Student gets own submission evaluation; stuA2 blocked (IDOR)
    const evalView = await getSubmissionEvaluation(subId, stuA1);
    assert.equal(evalView.submission.score, 10);
    assert.equal(evalView.submission.evaluation_history, undefined);
    await assert.rejects(() => getSubmissionEvaluation(subId, stuA2), /Unauthorized access/);

    // Manager re-evaluates after fixing runner -> score becomes 20 & history preserved
    setSandboxRunner(async ({ stdin }) => ({
      stdout: stdin.trim() === "1" ? "10" : "20",
      runtime_ms: 8,
      memory_kb: 1024,
    }));

    await assert.rejects(() => reEvaluateSubmission(subId, {}, stuA1), /Only authorized managers/);
    const reEval = await reEvaluateSubmission(subId, { reason: "Test fix" }, tpoActor);
    assert.equal(reEval.submission.score, 20);
    assert.equal(reEval.submission.evaluation_history.length, 1);
    assert.equal(reEval.submission.evaluation_history[0].score, 10);

    // Stats & safe soft delete
    const stats = await getProblemEvaluationStats(problem._id, tpoActor);
    assert.equal(stats.total_submissions, 1);
    assert.equal(stats.accepted_count, 1);

    await deleteProblemTestCase(problem._id, hiddenTc._id, tpoActor);
  });
});
