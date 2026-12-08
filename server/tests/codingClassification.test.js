import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_category,
  tbl_coding_difficulty_config,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  createCodingCategory,
  createCodingProblem,
  getCodingCategoryDetails,
  getCodingProblemById,
  getCodingProblemStats,
  listCodingCategories,
  listCodingDifficulties,
  listCodingProblems,
  reorderCodingCategories,
  updateCodingCategory,
  updateCodingDifficultyConfig,
  updateCodingProblemStatus,
} from "../src/modules/codingProblem/codingProblem.service.js";

const oid = () => new mongoose.Types.ObjectId();

function createStore() {
  const problems = [];
  const categories = [];
  const difficulties = [];
  const testCases = [];
  const versions = [];
  const submissions = [];
  const students = [];
  const tpos = [];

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
        if ("$nin" in v && v.$nin.map(String).includes(String(doc[k]))) return false;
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
    categories,
    difficulties,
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
      patch(tbl_coding_category, categories);
      patch(tbl_coding_difficulty_config, difficulties);
      patch(tbl_coding_problem_test_case, testCases);
      patch(tbl_coding_problem_version, versions);
      patch(tbl_coding_practice_submission, submissions);
      patch(tbl_student, students);
      patch(tbl_tpo, tpos);
    },
  };
}

describe("S11-02 Problem Categories, Topics, Subtopics & Difficulty", () => {
  let originals;
  let store;
  const instA = oid();
  const instB = oid();
  const adminActor = { userId: oid(), role: "Admin" };
  const tpoActorA = { userId: oid(), role: "TPO", instituteId: instA };
  const tpoActorB = { userId: oid(), role: "TPO", instituteId: instB };
  const studentActorA = { userId: oid(), role: "Student", instituteId: instA };

  beforeEach(() => {
    originals = [];
    store = createStore();
    store.installMocks(originals);
  });

  afterEach(() => {
    for (const [model, method, fn] of originals) {
      model[method] = fn;
    }
  });

  it("enforces category-topic-subtopic hierarchy, duplicate prevention, and reordering", async () => {
    const { category: catDS } = await createCodingCategory(
      { name: "Data Structures", type: "CATEGORY", icon: "layers", scope: "GLOBAL" },
      adminActor
    );
    const { category: catAlgo } = await createCodingCategory(
      { name: "Algorithms", type: "CATEGORY", scope: "GLOBAL" },
      adminActor
    );

    // Duplicate category name/slug rejected
    await assert.rejects(
      () => createCodingCategory({ name: "data structures", type: "CATEGORY", scope: "GLOBAL" }, adminActor),
      /Duplicate category/
    );

    // Topic requires parent CATEGORY
    await assert.rejects(
      () => createCodingCategory({ name: "Arrays", type: "TOPIC", scope: "GLOBAL" }, adminActor),
      /must specify parent_category_id/
    );

    const { category: topicArrays } = await createCodingCategory(
      { name: "Arrays", type: "TOPIC", parent_category_id: catDS._id, scope: "GLOBAL" },
      adminActor
    );
    const { category: topicDP } = await createCodingCategory(
      { name: "Dynamic Programming", type: "TOPIC", parent_category_id: catAlgo._id, scope: "GLOBAL" },
      adminActor
    );

    // Subtopic requires parent TOPIC
    await assert.rejects(
      () => createCodingCategory({ name: "Two Pointers", type: "SUBTOPIC", parent_category_id: catDS._id, scope: "GLOBAL" }, adminActor),
      /Invalid parent TOPIC/
    );

    const { category: subTwoPointers } = await createCodingCategory(
      { name: "Two Pointers", type: "SUBTOPIC", parent_category_id: topicArrays._id, scope: "GLOBAL" },
      adminActor
    );

    // Reorder categories
    const reordered = await reorderCodingCategories(
      [
        { id: catAlgo._id, display_order: 1 },
        { id: catDS._id, display_order: 2 },
      ],
      adminActor
    );
    assert.equal(reordered.categories.length, 2);

    // Cross-category topic rejected in problem creation
    await assert.rejects(
      () =>
        createCodingProblem(
          {
            title: "Bad Topic Link",
            description: "Desc",
            statement: "Stmt",
            category_id: catDS._id,
            topic_id: topicDP._id,
          },
          tpoActorA
        ),
      /does not belong to the selected category/
    );

    // Invalid subtopic-parent rejected
    await assert.rejects(
      () =>
        createCodingProblem(
          {
            title: "Bad Subtopic Link",
            description: "Desc",
            statement: "Stmt",
            category_id: catAlgo._id,
            topic_id: topicDP._id,
            subtopic_id: subTwoPointers._id,
          },
          tpoActorA
        ),
      /does not belong to the selected topic/
    );
  });

  it("supports difficulty config, combined filters, stats, and preserves historical problems on deactivation", async () => {
    const { category: catDS } = await createCodingCategory(
      { name: "Data Structures", type: "CATEGORY" },
      tpoActorA
    );
    const { category: topicArrays } = await createCodingCategory(
      { name: "Arrays", type: "TOPIC", parent_category_id: catDS._id },
      tpoActorA
    );
    const { category: subPrefix } = await createCodingCategory(
      { name: "Prefix Sum", type: "SUBTOPIC", parent_category_id: topicArrays._id },
      tpoActorA
    );

    const { problem: prob } = await createCodingProblem(
      {
        title: "Subarray Sum",
        slug: "subarray-sum",
        description: "Prefix sum problem",
        statement: "Find subarray sum",
        difficulty: "Medium",
        category_id: catDS._id,
        topic_ids: [topicArrays._id],
        subtopic_ids: [subPrefix._id],
        supported_languages: ["python"],
        test_cases: [{ type: "SAMPLE", input: "1", expected_output: "1", order: 1 }],
        status: "PUBLISHED",
      },
      tpoActorA
    );

    // Student combined filter
    const filtered = await listCodingProblems(
      {
        category_id: catDS._id,
        topic_id: topicArrays._id,
        subtopic_id: subPrefix._id,
        difficulty: "Medium",
        search: "subarray",
      },
      studentActorA
    );
    assert.equal(filtered.problems.length, 1);

    // Category details includes affected_problem_count
    const details = await getCodingCategoryDetails(catDS._id, tpoActorA);
    assert.equal(details.category.affected_problem_count, 1);

    // Deactivating category preserves historical problem and blocks new PUBLISHED problem using it
    await updateCodingCategory(catDS._id, { is_active: false }, tpoActorA);
    const existingStillReadable = await getCodingProblemById(prob._id, studentActorA);
    assert.equal(existingStillReadable.problem.title, "Subarray Sum");

    await assert.rejects(
      () =>
        createCodingProblem(
          {
            title: "New Problem Inactive Cat",
            description: "Desc",
            statement: "Stmt",
            category_id: catDS._id,
            status: "PUBLISHED",
          },
          tpoActorA
        ),
      /is inactive/
    );

    // Difficulty config & stats
    const diffs = await listCodingDifficulties(studentActorA);
    assert.equal(diffs.difficulties.length, 3);
    await updateCodingDifficultyConfig("hard", { is_active: false }, adminActor);
    await assert.rejects(
      () =>
        createCodingProblem(
          {
            title: "Inactive Hard",
            description: "Desc",
            statement: "Stmt",
            difficulty: "Hard",
            status: "PUBLISHED",
          },
          adminActor
        ),
      /Difficulty 'Hard' is currently inactive/
    );

    // Institute isolation & student read-only
    await assert.rejects(
      () => updateCodingCategory(catDS._id, { name: "Hacked" }, tpoActorB),
      /Cross-institute/
    );
    await assert.rejects(
      () => createCodingCategory({ name: "Stu Cat", type: "CATEGORY" }, studentActorA),
      /Only authorized managers/
    );

    // Stats
    const stats = await getCodingProblemStats({}, tpoActorA);
    assert.equal(stats.total_categories, 1);
    assert.equal(stats.active_categories, 0);
    assert.equal(stats.total_topics, 1);
    assert.equal(stats.total_subtopics, 1);
    assert.equal(stats.medium_count, 1);

    // Inactive category list for students hides deactivated category
    const stuCats = await listCodingCategories({ type: "CATEGORY" }, studentActorA);
    assert.equal(stuCats.categories.length, 0);
  });
});
