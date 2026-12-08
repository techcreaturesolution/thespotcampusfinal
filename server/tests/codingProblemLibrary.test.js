import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_category,
  tbl_coding_language_config,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import { setSandboxRunner } from "../src/modules/exam/codeExecution.service.js";
import {
  addProblemTestCase,
  createCodingCategory,
  createCodingProblem,
  getCodingProblemById,
  getCodingProblemHistory,
  getCodingProblemStats,
  listCodingLanguages,
  listCodingProblems,
  listProblemTestCases,
  runCodingProblemPractice,
  updateCodingCategory,
  updateCodingProblem,
  updateCodingProblemStatus,
  updateProblemStarterCode,
  updateProblemTestCase,
} from "../src/modules/codingProblem/codingProblem.service.js";

const oid = () => new mongoose.Types.ObjectId();

function createInMemoryStore() {
  const problems = [];
  const testCases = [];
  const versions = [];
  const categories = [];
  const languages = [];
  const submissions = [];
  const students = [];
  const tpos = [];

  const matchesFilter = (doc, filter = {}) => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === "$or") {
        if (!v.some((sub) => matchesFilter(doc, sub))) return false;
      } else if (k === "$and") {
        if (!v.every((sub) => matchesFilter(doc, sub))) return false;
      } else if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof mongoose.Types.ObjectId)) {
        if ("$ne" in v && String(doc[k]) === String(v.$ne)) return false;
        if ("$in" in v && !v.$in.map(String).includes(String(doc[k]))) return false;
        if ("$nin" in v && v.$nin.map(String).includes(String(doc[k]))) return false;
      } else if (v instanceof RegExp) {
        if (!v.test(String(doc[k] || ""))) return false;
      } else if (Array.isArray(doc[k])) {
        if (!doc[k].map(String).includes(String(v))) return false;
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
    problems,
    testCases,
    versions,
    categories,
    languages,
    submissions,
    students,
    tpos,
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
          const wrapped = found ? wrapDoc(arr, found) : null;
          return {
            lean: async () => (wrapped ? { ...wrapped } : null),
            then: (res, rej) => Promise.resolve(wrapped).then(res, rej),
          };
        };
        model.findById = (id) => model.findOne({ _id: id });
        model.create = async (payload) => {
          const doc = {
            _id: payload._id || oid(),
            createdAt: new Date(),
            updatedAt: new Date(),
            is_deleted: false,
            ...payload,
          };
          arr.push(doc);
          return wrapDoc(arr, doc);
        };
        model.countDocuments = async (filter = {}) => arr.filter((d) => matchesFilter(d, filter)).length;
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
      patch(tbl_coding_problem_test_case, testCases);
      patch(tbl_coding_problem_version, versions);
      patch(tbl_coding_category, categories);
      patch(tbl_coding_language_config, languages);
      patch(tbl_coding_practice_submission, submissions);
      patch(tbl_student, students);
      patch(tbl_tpo, tpos);
    },
  };
}

describe("S11-01 Coding Problem Library Service", () => {
  let store;
  let originals;
  const instA = oid();
  const instB = oid();
  const adminActor = { userId: oid(), role: "Admin" };
  const tpoActorA = { userId: oid(), role: "TPO", instituteId: instA };
  const facultyActorA = { userId: oid(), role: "Faculty", instituteId: instA };
  const tpoActorB = { userId: oid(), role: "TPO", instituteId: instB };
  const studentActorA = { userId: oid(), role: "Student", instituteId: instA };

  beforeEach(() => {
    originals = [];
    store = createInMemoryStore();
    store.installMocks(originals);
    setSandboxRunner(async ({ stdin }) => ({
      stdout: stdin.trim() === "1 2" ? "3" : "0",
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

  it("creates, updates, prevents duplicate slugs, and tracks version history", async () => {
    const { problem } = await createCodingProblem(
      {
        title: "Two Sum",
        slug: "two-sum",
        description: "Find two numbers <script>alert(1)</script>",
        statement: "Given an array, return indices.",
        difficulty: "Easy",
        supported_languages: ["python", "javascript"],
        test_cases: [
          { type: "SAMPLE", input: "1 2", expected_output: "3", order: 1 },
          { type: "HIDDEN", input: "5 5", expected_output: "10", order: 2 },
        ],
        reference_solutions: [{ language: "python", source_code: "print(sum(map(int, input().split())))" }],
      },
      tpoActorA
    );

    assert.equal(problem.slug, "two-sum");
    assert.ok(!problem.description.includes("<script>"));
    assert.equal(problem.current_version, 1);
    assert.equal(problem.test_cases.length, 2);

    await assert.rejects(
      () =>
        createCodingProblem(
          {
            title: "Two Sum Duplicate",
            slug: "two-sum",
            description: "Dup",
            statement: "Dup",
          },
          tpoActorA
        ),
      /already exists/
    );

    const updated = await updateCodingProblem(
      problem._id,
      { title: "Two Sum Revised", difficulty: "Medium" },
      facultyActorA
    );
    assert.equal(updated.problem.title, "Two Sum Revised");
    assert.equal(updated.problem.current_version, 2);

    const hist = await getCodingProblemHistory(problem._id, tpoActorA);
    assert.equal(hist.versions.length, 2);
  });

  it("protects hidden test cases and reference solutions from students and enforces institute isolation", async () => {
    const { problem } = await createCodingProblem(
      {
        title: "Inst A Secret Problem",
        slug: "inst-a-secret",
        description: "Desc",
        statement: "Stmt",
        supported_languages: ["python"],
        test_cases: [
          { type: "SAMPLE", input: "1 2", expected_output: "3", order: 1 },
          { type: "HIDDEN", input: "secret", expected_output: "hidden_ans", order: 2 },
        ],
        reference_solutions: [{ language: "python", source_code: "SECRET_REF_SOL" }],
      },
      tpoActorA
    );

    // Unpublished problem blocked for student
    await assert.rejects(() => getCodingProblemById(problem._id, studentActorA), /not published/);

    // Publish it
    await updateCodingProblemStatus(problem._id, "PUBLISHED", tpoActorA);

    // Student sees only SAMPLE/PUBLIC test cases and NO reference_solutions
    const stuView = await getCodingProblemById(problem._id, studentActorA);
    assert.equal(stuView.problem.test_cases.length, 1);
    assert.equal(stuView.problem.test_cases[0].type, "SAMPLE");
    assert.equal(stuView.problem.reference_solutions, undefined);
    assert.equal(stuView.problem.hidden_test_case_count, 1);

    const tcList = await listProblemTestCases(problem._id, studentActorA);
    assert.equal(tcList.test_cases.length, 1);

    // Cross-institute TPO B cannot read or modify Institute A problem
    await assert.rejects(() => getCodingProblemById(problem._id, tpoActorB), /Cross-institute/);
    await assert.rejects(() => updateCodingProblem(problem._id, { title: "Hacked" }, tpoActorB), /Cross-institute/);

    // Student cannot mutate problems or categories
    await assert.rejects(
      () => createCodingProblem({ title: "X", description: "X", statement: "X" }, studentActorA),
      /Only Admin, TPO, College, or Faculty/
    );
  });

  it("manages categories, topics, languages, starter code, test cases, stats, and practice execution", async () => {
    const { category } = await createCodingCategory(
      { name: "Dynamic Programming", type: "CATEGORY" },
      adminActor
    );
    await updateCodingCategory(category._id, { is_active: true }, adminActor);

    const langs = await listCodingLanguages(tpoActorA);
    assert.ok(langs.supported_identifiers.includes("python"));

    const { problem } = await createCodingProblem(
      {
        title: "Add Numbers",
        slug: "add-numbers",
        description: "Add two numbers",
        statement: "Read two integers and print sum",
        difficulty: "Easy",
        category_id: category._id,
        category_name: "Dynamic Programming",
        supported_languages: ["python"],
        scope: "GLOBAL",
      },
      adminActor
    );

    // Cannot publish without active test cases
    await assert.rejects(
      () => updateCodingProblemStatus(problem._id, "PUBLISHED", adminActor),
      /At least one active test case/
    );

    const { test_case: tc } = await addProblemTestCase(
      problem._id,
      { type: "SAMPLE", input: "1 2", expected_output: "3", order: 1 },
      adminActor
    );
    await updateProblemTestCase(problem._id, tc._id, { weight: 2 }, adminActor);

    await updateProblemStarterCode(
      problem._id,
      { language: "python", starter_code: "def solve():\n    pass\n" },
      adminActor
    );

    await updateCodingProblemStatus(problem._id, "PUBLISHED", adminActor);

    // Student runs practice using reused codeExecution.service.js
    const runRes = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "print(3)", mode: "RUN_SAMPLE" },
      studentActorA
    );
    assert.equal(runRes.verdict, "ACCEPTED");
    assert.equal(runRes.passed_test_cases, 1);

    // Search, filter & pagination
    const listRes = await listCodingProblems(
      { search: "add", difficulty: "Easy", page: 1, limit: 5 },
      studentActorA
    );
    assert.equal(listRes.problems.length, 1);
    assert.equal(listRes.problems[0].completion_status, "SOLVED");

    // Dashboard stats
    const stats = await getCodingProblemStats({}, adminActor);
    assert.equal(stats.total_problems, 1);
    assert.equal(stats.published_problems, 1);
    assert.equal(stats.difficulty_distribution.Easy, 1);
  });
});
