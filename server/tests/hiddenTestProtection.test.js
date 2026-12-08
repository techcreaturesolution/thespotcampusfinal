import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_execution_job,
  tbl_coding_hidden_test_audit,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "../src/modules/codingProblem/codingProblem.model.js";
import { setSandboxRunner } from "../src/modules/exam/codeExecution.service.js";
import {
  bulkImportTestCases,
  createCodingProblem,
  exportProblemTestCases,
  getCodingProblemById,
  getHiddenTestSecurityStatus,
  getProblemTestCaseDetails,
  listCodingProblems,
  listHiddenTestAuditLogs,
  listProblemPracticeSubmissions,
  listProblemTestCases,
  runCodingProblemPractice,
} from "../src/modules/codingProblem/codingProblem.service.js";

const oid = () => new mongoose.Types.ObjectId();

function createStore() {
  const problems = [];
  const audits = [];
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

  return {
    audits,
    installMocks(originals) {
      const patch = (model, arr) => {
        originals.push([model, "find", model.find]);
        originals.push([model, "findOne", model.findOne]);
        originals.push([model, "findById", model.findById]);
        originals.push([model, "create", model.create]);
        originals.push([model, "countDocuments", model.countDocuments]);
        originals.push([model, "findOneAndUpdate", model.findOneAndUpdate]);

        model.find = (filter = {}) => makeChain(arr.filter((d) => matchesFilter(d, filter)));
        model.findOne = (filter = {}) => {
          const found = arr.find((d) => matchesFilter(d, filter));
          return {
            lean: async () => (found ? { ...found } : null),
            then: (res, rej) => Promise.resolve(found || null).then(res, rej),
          };
        };
        model.findById = (id) => model.findOne({ _id: id });
        model.create = async (payload) => {
          const doc = { _id: payload._id || oid(), createdAt: new Date(), updatedAt: new Date(), is_deleted: false, ...payload };
          arr.push(doc);
          return doc;
        };
        model.countDocuments = async (filter = {}) => arr.filter((d) => matchesFilter(d, filter)).length;
        model.findOneAndUpdate = async (filter, update) => {
          const idx = arr.findIndex((d) => matchesFilter(d, filter));
          if (idx >= 0) {
            arr[idx] = { ...arr[idx], ...update, updatedAt: new Date() };
            return arr[idx];
          }
          const created = { _id: oid(), ...update, createdAt: new Date(), updatedAt: new Date() };
          arr.push(created);
          return created;
        };
      };

      patch(tbl_coding_problem, problems);
      patch(tbl_coding_hidden_test_audit, audits);
      patch(tbl_coding_execution_job, jobs);
      patch(tbl_coding_practice_submission, submissions);
      patch(tbl_coding_problem_test_case, testCases);
      patch(tbl_coding_problem_version, versions);
    },
  };
}

describe("S11-08 Hidden Test Protection", () => {
  let originals;
  let store;
  const instA = oid();
  const instB = oid();
  const tpoA = { userId: oid(), role: "TPO", instituteId: instA };
  const tpoB = { userId: oid(), role: "TPO", instituteId: instB };
  const stuA = { userId: oid(), role: "Student", instituteId: instA };

  beforeEach(() => {
    originals = [];
    store = createStore();
    store.installMocks(originals);
    setSandboxRunner(async () => ({ stdout: "PUBLIC_OK", runtime_ms: 9, memory_kb: 1024 }));
  });

  afterEach(() => {
    setSandboxRunner(null);
    for (const [model, method, fn] of originals) {
      model[method] = fn;
    }
  });

  it("prevents any leakage of hidden inputs, expected outputs, or reference solutions across all student APIs and records audit trail", async () => {
    const { problem } = await createCodingProblem(
      {
        title: "Secret Test Problem",
        slug: "secret-test-problem",
        description: "Desc",
        statement: "Stmt",
        supported_languages: ["python"],
        reference_solutions: [{ language: "python", source_code: "SECRET_REF_CODE" }],
        test_cases: [
          { type: "SAMPLE", input: "PUB_IN", expected_output: "PUBLIC_OK", order: 1 },
          { type: "HIDDEN", input: "SECRET_HIDDEN_IN", expected_output: "SECRET_HIDDEN_OUT", order: 2 },
        ],
        status: "PUBLISHED",
      },
      tpoA
    );

    const hiddenTc = problem.test_cases.find((t) => t.type === "HIDDEN");

    // 1. Student problem detail & list never contain hidden inputs, outputs, or reference solutions
    const stuDetail = JSON.stringify(await getCodingProblemById(problem._id, stuA));
    assert.ok(!stuDetail.includes("SECRET_HIDDEN_IN"));
    assert.ok(!stuDetail.includes("SECRET_HIDDEN_OUT"));
    assert.ok(!stuDetail.includes("SECRET_REF_CODE"));

    const stuList = JSON.stringify(await listCodingProblems({}, stuA));
    assert.ok(!stuList.includes("SECRET_HIDDEN_IN"));
    assert.ok(!stuList.includes("SECRET_REF_CODE"));

    const stuTcList = JSON.stringify(await listProblemTestCases(problem._id, stuA));
    assert.ok(!stuTcList.includes("SECRET_HIDDEN_IN"));

    // 2. Direct access to hidden test case ID blocked & audited
    await assert.rejects(
      () => getProblemTestCaseDetails(problem._id, hiddenTc._id, stuA),
      /Hidden test cases cannot be accessed/
    );
    assert.ok(store.audits.some((a) => a.action === "UNAUTHORIZED_HIDDEN_ACCESS" && a.result === "DENIED"));

    // 3. Submission & evaluation responses mask hidden test details completely
    const submitRes = JSON.stringify(
      await runCodingProblemPractice(
        problem._id,
        { language: "python", source_code: "print('PUBLIC_OK')", mode: "SUBMIT" },
        stuA
      )
    );
    assert.ok(!submitRes.includes("SECRET_HIDDEN_IN"));
    assert.ok(!submitRes.includes("SECRET_HIDDEN_OUT"));
    assert.ok(submitRes.includes('"hidden_summary"'));

    const subList = JSON.stringify(await listProblemPracticeSubmissions(problem._id, stuA));
    assert.ok(!subList.includes("SECRET_HIDDEN_IN"));
    assert.ok(!subList.includes("evaluation_history"));

    // 4. Bulk import/export restricted to authorized institute managers
    await assert.rejects(
      () => bulkImportTestCases(problem._id, [{ type: "HIDDEN", input: "x", expected_output: "y" }], stuA),
      /Only authorized managers/
    );
    await assert.rejects(() => exportProblemTestCases(problem._id, stuA), /Only authorized managers/);
    await assert.rejects(() => exportProblemTestCases(problem._id, tpoB), /Cross-institute/);

    const impRes = await bulkImportTestCases(
      problem._id,
      [{ type: "HIDDEN", input: "H2", expected_output: "O2" }],
      tpoA
    );
    assert.equal(impRes.hidden_count, 1);

    const expRes = await exportProblemTestCases(problem._id, tpoA);
    assert.equal(expRes.test_cases.length, 3);

    // 5. Security status & audit logs for TPO A (zero hidden inputs/outputs in audit logs)
    const secStatus = await getHiddenTestSecurityStatus({}, tpoA);
    assert.equal(secStatus.problems_missing_hidden_tests, 0);

    const auditLogs = await listHiddenTestAuditLogs({ problem_id: problem._id }, tpoA);
    assert.ok(auditLogs.audit_logs.length >= 4);
    const auditJson = JSON.stringify(auditLogs);
    assert.ok(!auditJson.includes("SECRET_HIDDEN_IN"));
    assert.ok(!auditJson.includes("SECRET_HIDDEN_OUT"));
  });
});
