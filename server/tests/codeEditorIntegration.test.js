import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_practice_draft,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "../src/modules/codingProblem/codingProblem.model.js";
import { setSandboxRunner } from "../src/modules/exam/codeExecution.service.js";
import {
  createCodingProblem,
  getCodingPracticeDraft,
  getProblemStarterCode,
  listProblemPracticeSubmissions,
  runCodingProblemPractice,
  saveCodingPracticeDraft,
} from "../src/modules/codingProblem/codingProblem.service.js";

const oid = () => new mongoose.Types.ObjectId();

function createStore() {
  const problems = [];
  const drafts = [];
  const submissions = [];
  const testCases = [];
  const versions = [];

  const matchesFilter = (doc, filter = {}) => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === "$or") {
        if (!v.some((sub) => matchesFilter(doc, sub))) return false;
      } else if (v instanceof RegExp) {
        if (!v.test(String(doc[k] || ""))) return false;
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
    installMocks(originals) {
      const patch = (model, arr) => {
        originals.push([model, "find", model.find]);
        originals.push([model, "findOne", model.findOne]);
        originals.push([model, "create", model.create]);
        originals.push([model, "findOneAndUpdate", model.findOneAndUpdate]);

        model.find = (filter = {}) => makeChain(arr.filter((d) => matchesFilter(d, filter)));
        model.findOne = (filter = {}) => {
          const found = arr.find((d) => matchesFilter(d, filter));
          return {
            lean: async () => (found ? { ...found } : null),
            then: (res, rej) => Promise.resolve(found || null).then(res, rej),
          };
        };
        model.create = async (payload) => {
          const doc = { _id: oid(), createdAt: new Date(), updatedAt: new Date(), is_deleted: false, ...payload };
          arr.push(doc);
          return doc;
        };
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
      patch(tbl_coding_practice_draft, drafts);
      patch(tbl_coding_practice_submission, submissions);
      patch(tbl_coding_problem_test_case, testCases);
      patch(tbl_coding_problem_version, versions);
    },
  };
}

describe("S11-04 Code Editor Integration", () => {
  let originals;
  const instA = oid();
  const instB = oid();
  const tpoActor = { userId: oid(), role: "TPO", instituteId: instA };
  const stuA1 = { userId: oid(), role: "Student", instituteId: instA };
  const stuA2 = { userId: oid(), role: "Student", instituteId: instA };
  const stuB = { userId: oid(), role: "Student", instituteId: instB };

  beforeEach(() => {
    originals = [];
    createStore().installMocks(originals);
    setSandboxRunner(async ({ source_code, stdin }) => {
      if (source_code.includes("COMPILE_ERR")) {
        return { compile_error: "SyntaxError: invalid syntax" };
      }
      if (source_code.includes("RUNTIME_ERR")) {
        return { runtime_error: "ZeroDivisionError" };
      }
      return {
        stdout: stdin.trim() === "custom_in" ? "custom_out" : "3",
        runtime_ms: 14,
        memory_kb: 2048,
      };
    });
  });

  afterEach(() => {
    setSandboxRunner(null);
    for (const [model, method, fn] of originals) {
      model[method] = fn;
    }
  });

  it("loads starter code, saves/restores drafts with stale protection, executes sample/custom/submit, and isolates student data", async () => {
    const { problem } = await createCodingProblem(
      {
        title: "Editor Test Problem",
        slug: "editor-test",
        description: "Desc",
        statement: "Stmt",
        supported_languages: ["python", "javascript"],
        starter_code: [{ language: "python", starter_code: "def solve():\n    pass", is_active: true }],
        reference_solutions: [{ language: "python", source_code: "SECRET" }],
        test_cases: [
          { type: "SAMPLE", input: "1 2", expected_output: "3", order: 1 },
          { type: "HIDDEN", input: "hidden_in", expected_output: "3", order: 2 },
        ],
        status: "PUBLISHED",
      },
      tpoActor
    );

    // Starter code retrieval
    const starterRes = await getProblemStarterCode(problem._id, { language: "python" }, stuA1);
    assert.equal(starterRes.starter_code.starter_code, "def solve():\n    pass");

    // Draft save & stale overwrite guard
    const newerTime = new Date("2026-12-07T10:30:00Z").toISOString();
    const olderTime = new Date("2026-12-07T10:25:00Z").toISOString();
    await saveCodingPracticeDraft(
      problem._id,
      { language: "python", source_code: "print(3)", client_updated_at: newerTime },
      stuA1
    );
    const staleRes = await saveCodingPracticeDraft(
      problem._id,
      { language: "python", source_code: "old_code", client_updated_at: olderTime },
      stuA1
    );
    assert.equal(staleRes.stale_ignored, true);

    const restored = await getCodingPracticeDraft(problem._id, { language: "python" }, stuA1);
    assert.equal(restored.draft.source_code, "print(3)");

    // Student A2 does not see Student A1's draft
    const otherStuDraft = await getCodingPracticeDraft(problem._id, { language: "python" }, stuA2);
    assert.equal(otherStuDraft.draft, null);

    // Cross-institute student B blocked
    await assert.rejects(() => getProblemStarterCode(problem._id, {}, stuB), /Cross-institute/);

    // Run Sample
    const sampleRun = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "print(3)", mode: "RUN_SAMPLE" },
      stuA1
    );
    assert.equal(sampleRun.verdict, "ACCEPTED");
    assert.equal(sampleRun.sample_results.length, 1);

    // Run Custom Input
    const customRun = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "print('custom_out')", mode: "RUN_CUSTOM", custom_input: "custom_in" },
      stuA1
    );
    assert.equal(customRun.stdout, "custom_out");

    // Compile error & runtime error display
    const compErr = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "COMPILE_ERR", mode: "RUN_CUSTOM" },
      stuA1
    );
    assert.equal(compErr.verdict, "COMPILATION_ERROR");
    assert.ok(compErr.compile_output.includes("SyntaxError"));

    const rtErr = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "RUNTIME_ERR", mode: "RUN_CUSTOM" },
      stuA1
    );
    assert.equal(rtErr.verdict, "RUNTIME_ERROR");
    assert.ok(rtErr.stderr.includes("ZeroDivisionError"));

    // Submit & Submission history
    const submitRes = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "print(3)", mode: "SUBMIT" },
      stuA1
    );
    assert.equal(submitRes.verdict, "ACCEPTED");
    assert.equal(submitRes.total_test_cases, 2);

    const hist = await listProblemPracticeSubmissions(problem._id, stuA1);
    assert.ok(hist.submissions.length >= 1);
  });
});
