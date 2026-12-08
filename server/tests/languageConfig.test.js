import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_language_config,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import { setSandboxRunner } from "../src/modules/exam/codeExecution.service.js";
import {
  createCodingLanguageConfig,
  createCodingProblem,
  deleteCodingLanguageConfig,
  getCodingLanguageDetails,
  listCodingLanguages,
  runCodingProblemPractice,
  setDefaultCodingLanguage,
  syncProviderCodingLanguages,
  upsertCodingLanguageConfig,
} from "../src/modules/codingProblem/codingProblem.service.js";

const oid = () => new mongoose.Types.ObjectId();

function createStore() {
  const problems = [];
  const languages = [];
  const submissions = [];
  const exams = [];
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

  return {
    exams,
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
      patch(tbl_coding_language_config, languages);
      patch(tbl_coding_practice_submission, submissions);
      patch(tbl_exam, exams);
      patch(tbl_coding_problem_test_case, testCases);
      patch(tbl_coding_problem_version, versions);
    },
  };
}

describe("S11-05 Programming Language Configuration", () => {
  let originals;
  let store;
  const instA = oid();
  const adminActor = { userId: oid(), role: "Admin" };
  const tpoActor = { userId: oid(), role: "TPO", instituteId: instA };
  const studentActor = { userId: oid(), role: "Student", instituteId: instA };

  beforeEach(() => {
    originals = [];
    store = createStore();
    store.installMocks(originals);
    setSandboxRunner(async () => ({ stdout: "3", runtime_ms: 10, memory_kb: 1024 }));
  });

  afterEach(() => {
    setSandboxRunner(null);
    for (const [model, method, fn] of originals) {
      model[method] = fn;
    }
  });

  it("manages language CRUD, duplicates, provider sync, default exclusivity, and safe delete", async () => {
    const syncRes = await syncProviderCodingLanguages(adminActor);
    assert.equal(syncRes.synced_count, 5);

    // Duplicate creation rejected
    await assert.rejects(
      () => createCodingLanguageConfig({ language: "python", display_name: "Python" }, adminActor),
      /already exists/
    );

    // Unsupported language rejected
    await assert.rejects(
      () => upsertCodingLanguageConfig("ruby", { display_name: "Ruby" }, adminActor),
      /Unsupported language/
    );

    // Set global default to cpp -> python is no longer default
    await setDefaultCodingLanguage("cpp", adminActor);
    const pyDetails = await getCodingLanguageDetails("python", adminActor);
    const cppDetails = await getCodingLanguageDetails("cpp", adminActor);
    assert.equal(pyDetails.language_config.is_default, false);
    assert.equal(cppDetails.language_config.is_default, true);

    // Student cannot mutate language configs
    await assert.rejects(
      () => setDefaultCodingLanguage("java", studentActor),
      /Only authorized managers/
    );

    // Create a problem referencing python & cpp
    const { problem } = await createCodingProblem(
      {
        title: "Lang Test",
        slug: "lang-test",
        description: "Desc",
        statement: "Stmt",
        supported_languages: ["python", "cpp"],
        default_language: "python",
        test_cases: [{ type: "SAMPLE", input: "1", expected_output: "3", order: 1 }],
        status: "PUBLISHED",
      },
      tpoActor
    );

    // Safe delete blocked for referenced language (python)
    await assert.rejects(
      () => deleteCodingLanguageConfig("python", adminActor),
      /Cannot delete 'python'/
    );

    // Safe delete succeeds for unreferenced language (c)
    const delRes = await deleteCodingLanguageConfig("c", adminActor);
    assert.equal(delRes.deleted, true);

    // Default precedence: 1. Assessment -> 2. Problem -> 3. Global
    const probLangs = await listCodingLanguages({ problem_id: problem._id, active_only: true }, studentActor);
    assert.equal(probLangs.default_language, "python");

    const examId = oid();
    store.exams.push({
      _id: examId,
      allowed_languages: ["cpp", "python"],
      default_language: "cpp",
      is_deleted: false,
    });
    const examLangs = await listCodingLanguages(
      { problem_id: problem._id, exam_id: examId, active_only: true },
      studentActor
    );
    assert.equal(examLangs.default_language, "cpp");

    // Deactivating python blocks execution in python
    await upsertCodingLanguageConfig("python", { is_active: false }, adminActor);
    await assert.rejects(
      () =>
        runCodingProblemPractice(
          problem._id,
          { language: "python", source_code: "print(3)", mode: "RUN_SAMPLE" },
          studentActor
        ),
      /currently inactive/
    );
  });
});
