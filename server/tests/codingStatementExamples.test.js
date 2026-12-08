import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_category,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "../src/modules/codingProblem/codingProblem.model.js";
import { setSandboxRunner } from "../src/modules/exam/codeExecution.service.js";
import {
  addProblemExample,
  createCodingProblem,
  deleteProblemExample,
  getCodingProblemHistory,
  previewCodingProblem,
  reorderProblemExamples,
  updateProblemExample,
  validateProblemExamples,
  validateProblemForPublish,
} from "../src/modules/codingProblem/codingProblem.service.js";

const oid = () => new mongoose.Types.ObjectId();

function createStore() {
  const problems = [];
  const categories = [];
  const testCases = [];
  const versions = [];

  const matchesFilter = (doc, filter = {}) => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === "$or") {
        if (!v.some((sub) => matchesFilter(doc, sub))) return false;
      } else if (k === "$and") {
        if (!v.every((sub) => matchesFilter(doc, sub))) return false;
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
    installMocks(originals) {
      const patch = (model, arr) => {
        originals.push([model, "find", model.find]);
        originals.push([model, "findOne", model.findOne]);
        originals.push([model, "findById", model.findById]);
        originals.push([model, "create", model.create]);
        originals.push([model, "countDocuments", model.countDocuments]);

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
            samples: (payload.samples || []).map((s) => ({ _id: oid(), ...s })),
          };
          arr.push(doc);
          return wrapDoc(arr, doc);
        };
        model.countDocuments = async (filter = {}) => arr.filter((d) => matchesFilter(d, filter)).length;
      };

      patch(tbl_coding_problem, problems);
      patch(tbl_coding_category, categories);
      patch(tbl_coding_problem_test_case, testCases);
      patch(tbl_coding_problem_version, versions);
    },
  };
}

describe("S11-03 Problem Statements & Examples", () => {
  let originals;
  const instA = oid();
  const tpoActor = { userId: oid(), role: "TPO", instituteId: instA };
  const studentActor = { userId: oid(), role: "Student", instituteId: instA };

  beforeEach(() => {
    originals = [];
    createStore().installMocks(originals);
    setSandboxRunner(async ({ stdin }) => ({
      stdout: stdin.trim() === "1 2" ? "3" : "10",
      runtime_ms: 10,
      memory_kb: 1024,
    }));
  });

  afterEach(() => {
    setSandboxRunner(null);
    for (const [model, method, fn] of originals) {
      model[method] = fn;
    }
  });

  it("sanitizes XSS, validates structured constraints, and supports CRUD + reordering of sample examples", async () => {
    // Reject malformed numeric constraint
    await assert.rejects(
      () =>
        createCodingProblem(
          {
            title: "Bad Constraint",
            description: "Desc",
            statement: "Stmt",
            structured_constraints: [{ expression: "100 <= N <= 10", is_numeric_range: true }],
          },
          tpoActor
        ),
      /lower bound exceeds upper bound/
    );

    const { problem } = await createCodingProblem(
      {
        title: "Sum Two",
        slug: "sum-two",
        description: "Add two numbers",
        objective: "Practice basic I/O <iframe src='evil'></iframe>",
        statement: "Read A and B <script>alert(1)</script> <img onerror=alert(1) src=x>",
        input_format: "Two space-separated integers A and B.",
        output_format: "Single integer A + B.",
        structured_constraints: [{ expression: "1 <= N <= 100000", is_numeric_range: true }],
        notes: "Watch integer overflow.",
        expected_behavior: "Return sum.",
        supported_languages: ["python"],
        samples: [{ title: "Example 1", input: "1 2", output: "3", explanation: "1+2=3", order: 1 }],
        reference_solutions: [{ language: "python", source_code: "print(3)" }],
        test_cases: [{ type: "HIDDEN", input: "5 5", expected_output: "10", order: 1 }],
      },
      tpoActor
    );

    assert.ok(!problem.statement.includes("<script>"));
    assert.ok(!problem.statement.includes("onerror="));
    assert.ok(!problem.objective.includes("<iframe"));

    // Add second example, update it, reorder, and delete
    const added = await addProblemExample(
      problem._id,
      { title: "Example 2", input: "5 5", output: "10", is_edge_case: true },
      tpoActor
    );
    assert.equal(added.samples.length, 2);
    const ex2 = added.samples[1];
    if (!ex2._id) ex2._id = oid();

    await updateProblemExample(problem._id, ex2._id, { explanation: "Edge case" }, tpoActor);
    const reordered = await reorderProblemExamples(problem._id, [ex2._id, added.samples[0]._id], tpoActor);
    assert.equal(reordered.samples[0].title, "Example 2");

    const afterDel = await deleteProblemExample(problem._id, ex2._id, tpoActor);
    assert.equal(afterDel.samples.length, 1);

    // Validate examples via isolated runner & validate for publish
    const exVal = await validateProblemExamples(problem._id, tpoActor);
    assert.equal(exVal.automated_verification_available, true);
    assert.equal(exVal.verdict, "ACCEPTED");

    const pubVal = await validateProblemForPublish(problem._id, tpoActor);
    assert.equal(pubVal.valid, true);

    // Preview matches student view (hides hidden test cases and reference_solutions) without publishing
    const prev = await previewCodingProblem(problem._id, tpoActor);
    assert.equal(prev.preview.reference_solutions, undefined);
    assert.equal(prev.preview.test_cases.length, 0);
    assert.equal(prev.preview.hidden_test_case_count, 1);
    assert.equal(prev.preview.status, "DRAFT");

    // Student cannot preview draft problems
    await assert.rejects(() => previewCodingProblem(problem._id, studentActor), /Only authorized managers/);

    // Version history preserved
    const hist = await getCodingProblemHistory(problem._id, tpoActor);
    assert.ok(hist.versions.length >= 4);
  });
});
