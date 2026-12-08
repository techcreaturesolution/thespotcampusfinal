import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student_readiness_score, {
  tbl_readiness_config,
  tbl_score_component,
  tbl_score_component_history,
  tbl_student_readiness_history,
} from "../src/modules/readiness/readiness.model.js";
import {
  aggregateCategoryScoresFromComponents,
  computeComponentScore,
  createScoreComponent,
  previewComponentCalculation,
  toggleScoreComponentStatus,
  updateCategoryComponentWeights,
  updateScoreComponent,
  validateComponentConfiguration,
} from "../src/modules/readiness/scoreComponent.service.js";
import { recalculateStudentReadiness } from "../src/modules/readiness/readiness.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_prep_testattempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import { tbl_coding_practice_submission } from "../src/modules/codingProblem/codingProblem.model.js";
import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
import {
  tbl_training_attendance,
  tbl_training_progress,
} from "../src/modules/training/training.model.js";
import { tbl_assignment_submission } from "../src/modules/assignment/assignment.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    sort() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return c;
}

async function withMocks(mocks, fn) {
  const saved = [];
  for (const [obj, key, impl] of mocks) {
    saved.push([obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
    obj[key] = impl;
  }
  try {
    return await fn();
  } finally {
    for (const [obj, key, desc] of saved.reverse()) {
      if (desc) Object.defineProperty(obj, key, desc);
      else delete obj[key];
    }
  }
}

describe("S13-02 Configurable Score Components", () => {
  it("creates, updates, versions, and enforces unique codes, valid categories, and compatible calculation methods", async () => {
    const instId = new mongoose.Types.ObjectId();
    const collegeActor = { userId: new mongoose.Types.ObjectId(), role: "College", instituteId: instId };
    const tpoReadOnly = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };
    const studentActor = { userId: new mongoose.Types.ObjectId(), role: "Student" };

    // Security: TPO (without explicit permission) and Student cannot create components
    await assert.rejects(
      () => createScoreComponent({ name: "Quant", code: "APT_QUANT", category_key: "APTITUDE", data_source: "APTITUDE_EXAM", calculation_method: "BEST_ATTEMPT", weight: 40 }, tpoReadOnly),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => createScoreComponent({ name: "Quant", code: "APT_QUANT", category_key: "APTITUDE", data_source: "APTITUDE_EXAM", calculation_method: "BEST_ATTEMPT", weight: 40 }, studentActor),
      (err) => err.statusCode === 403,
    );

    // Invalid category & incompatible calculation method
    await assert.rejects(
      () => createScoreComponent({ name: "Bad", code: "BAD_CAT", category_key: "UNKNOWN", data_source: "APTITUDE_EXAM", calculation_method: "BEST_ATTEMPT", weight: 40 }, collegeActor),
      (err) => err.statusCode === 400,
    );
    await assert.rejects(
      () => createScoreComponent({ name: "BadMethod", code: "BAD_M", category_key: "APTITUDE", data_source: "TRAINING_ATTENDANCE", calculation_method: "BEST_ATTEMPT", weight: 40 }, collegeActor),
      (err) => err.statusCode === 400 && /not compatible/i.test(err.message),
    );

    // Duplicate code rejected
    await withMocks(
      [[tbl_score_component, "findOne", () => makeChain({ _id: new mongoose.Types.ObjectId(), code: "APT_QUANT" })]],
      async () => {
        await assert.rejects(
          () => createScoreComponent({ name: "Quant", code: "APT_QUANT", category_key: "APTITUDE", data_source: "APTITUDE_EXAM", calculation_method: "BEST_ATTEMPT", weight: 40 }, collegeActor),
          (err) => err.statusCode === 409,
        );
      },
    );

    // Valid create + update increments version & records history
    const historyDocs = [];
    const createdDoc = {
      _id: new mongoose.Types.ObjectId(),
      institute_id: instId,
      name: "Quantitative Aptitude",
      code: "APT_QUANT",
      category_key: "APTITUDE",
      data_source: "APTITUDE_EXAM",
      calculation_method: "BEST_ATTEMPT",
      normalization_method: "PERCENTAGE",
      attempt_selection_rule: "BEST",
      weight: 40,
      min_score: 0,
      max_score: 100,
      min_required_attempts: 1,
      config_version: 1,
      is_enabled: true,
      is_mandatory: true,
      is_deleted: false,
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_score_component, "findOne", () => makeChain(null)],
        [tbl_score_component, "create", async (d) => ({ _id: createdDoc._id, ...d })],
        [tbl_score_component, "findById", async () => createdDoc],
        [tbl_score_component_history, "create", async (h) => { historyDocs.push(h); return h; }],
      ],
      async () => {
        const res = await createScoreComponent({ name: "Quantitative Aptitude", code: "APT_QUANT", category_key: "APTITUDE", data_source: "APTITUDE_EXAM", calculation_method: "BEST_ATTEMPT", weight: 40, is_mandatory: true }, collegeActor);
        assert.equal(res.config_version, 1);
        const upd = await updateScoreComponent(createdDoc._id, { weight: 50, name: "Quant Aptitude v2" }, collegeActor);
        assert.equal(upd.config_version, 2);
        assert.equal(upd.weight, 50);
        assert.equal(historyDocs.length, 2);
        assert.equal(historyDocs[1].action, "UPDATED");
        assert.equal(historyDocs[1].previous_state.weight, 40);
        assert.equal(historyDocs[1].new_state.weight, 50);
      },
    );
  });

  it("prevents deactivating mandatory component and validates category weight totals (including decimals)", async () => {
    const instId = new mongoose.Types.ObjectId();
    const admin = { userId: new mongoose.Types.ObjectId(), role: "Admin", instituteId: instId };

    const mandatoryComp = {
      _id: new mongoose.Types.ObjectId(),
      institute_id: instId,
      name: "Core Coding",
      code: "CORE_CODING",
      category_key: "CODING",
      is_mandatory: true,
      is_enabled: true,
      is_deleted: false,
      config_version: 1,
      save: async () => {},
    };

    await withMocks(
      [[tbl_score_component, "findById", async () => mandatoryComp]],
      async () => {
        await assert.rejects(
          () => toggleScoreComponentStatus(mandatoryComp._id, false, admin),
          (err) => err.statusCode === 400 && /mandatory/i.test(err.message),
        );
      },
    );

    // Invalid weight sum rejected
    await assert.rejects(
      () => updateCategoryComponentWeights("APTITUDE", [{ code: "A", weight: 40 }, { code: "B", weight: 50 }], admin),
      (err) => err.statusCode === 400 && /100%/i.test(err.message),
    );

    // Decimal weights summing to 100% succeed
    const docsByCode = {
      A: { _id: new mongoose.Types.ObjectId(), code: "A", category_key: "APTITUDE", weight: 50, config_version: 1, save: async () => {} },
      B: { _id: new mongoose.Types.ObjectId(), code: "B", category_key: "APTITUDE", weight: 50, config_version: 1, save: async () => {} },
    };
    await withMocks(
      [
        [tbl_score_component, "findOne", async (f) => docsByCode[f.code]],
        [tbl_score_component_history, "create", async (h) => h],
      ],
      async () => {
        const res = await updateCategoryComponentWeights(
          "APTITUDE",
          [{ code: "A", weight: 33.33 }, { code: "B", weight: 66.67 }],
          admin,
        );
        assert.equal(res.total_weight, 100);
        assert.equal(docsByCode.A.config_version, 2);
      },
    );

    // validateComponentConfiguration detects invalid totals
    await withMocks(
      [
        [tbl_score_component, "find", () => makeChain([
          { category_key: "APTITUDE", weight: 30, is_enabled: true },
          { category_key: "APTITUDE", weight: 50, is_enabled: true },
        ])],
      ],
      async () => {
        const val = await validateComponentConfiguration(instId, "APTITUDE");
        assert.equal(val.valid, false);
        assert.ok(val.errors[0].includes("80%"));
      },
    );
  });

  it("computes component scores across calculation methods, deduplicates evidence, and aggregates category scores for S13-01", async () => {
    const components = [
      { code: "APT_QUANT", name: "Quantitative", category_key: "APTITUDE", data_source: "APTITUDE_EXAM", calculation_method: "BEST_ATTEMPT", normalization_method: "PERCENTAGE", weight: 40, is_enabled: true, config_version: 2 },
      { code: "APT_PREP", name: "Prep Logical", category_key: "APTITUDE", data_source: "PREP_MOCK_TEST", calculation_method: "LATEST_ATTEMPT", normalization_method: "PERCENTAGE", weight: 60, is_enabled: true, config_version: 2 },
      { code: "TRAIN_ATT", name: "Attendance", category_key: "TRAINING", data_source: "TRAINING_ATTENDANCE", calculation_method: "ATTENDANCE_PERCENTAGE", normalization_method: "PERCENTAGE", weight: 100, is_enabled: true, config_version: 1 },
    ];

    const rawData = {
      papers: [
        { exam_id: "e1", evaluation_status: "evaluated", percentage: 80 },
        { exam_id: "e1", evaluation_status: "evaluated", percentage: 80 }, // duplicate ignored
        { exam_id: "e2", evaluation_status: "pending", percentage: 99 }, // unevaluated ignored
      ],
      prepAttempts: [
        { test_id: "t1", percentage: 60 },
        { test_id: "t2", percentage: 70 }, // LATEST -> 70
      ],
      trainingAtt: [{ status: "PRESENT" }, { status: "ABSENT" }], // 50%
    };

    const agg = aggregateCategoryScoresFromComponents(components, rawData);
    // APTITUDE = (80*40 + 70*60)/100 = 74
    assert.deepEqual(agg.categoryScoresByKey.APTITUDE, [74]);
    assert.deepEqual(agg.categoryScoresByKey.TRAINING, [50]);
    assert.equal(agg.componentConfigVersion, 2);

    // Missing data does not crash and marks INSUFFICIENT_DATA
    const missingRes = computeComponentScore(components[0], { papers: [] });
    assert.equal(missingRes.missing_data, true);
    assert.equal(missingRes.score, null);
    assert.equal(missingRes.status, "INSUFFICIENT_DATA");

    // Preview does not persist to DB
    const preview = await previewComponentCalculation(
      {
        component: components[0],
        sample_records: [70, 90, 85],
      },
      { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: new mongoose.Types.ObjectId() },
    );
    assert.equal(preview.is_preview, true);
    assert.equal(preview.calculated_score, 90);
  });

  it("integrates active score components directly into S13-01 recalculateStudentReadiness", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    let savedSnapshot = null;

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuId, institute_id: instId, cgpa: 8.5 })],
        [tbl_paper, "find", () => makeChain([{ exam_id: "e1", evaluation_status: "evaluated", percentage: 80 }])],
        [tbl_prep_testattempt, "find", () => makeChain([{ test_id: "t1", percentage: 90 }])],
        [tbl_coding_practice_submission, "find", () => makeChain([{ problem_id: "p1", score: 85 }])],
        [tbl_interview_feedback, "find", () => makeChain([{ overall_rating: 4, communication_rating: 4, technical_rating: 4 }])],
        [tbl_training_progress, "find", () => makeChain([{ overall_progress: 80 }])],
        [tbl_training_attendance, "find", () => makeChain([{ status: "PRESENT" }])],
        [tbl_assignment_submission, "find", () => makeChain([{ assignment_id: "a1", marks_obtained: 85 }])],
        [tbl_readiness_config, "findOne", () => makeChain(null)],
        [tbl_score_component, "find", () => makeChain([])],
        [tbl_student_readiness_score, "findOneAndUpdate", async (_f, u) => { savedSnapshot = u; return u; }],
        [tbl_student_readiness_history, "create", async (d) => d],
      ],
      async () => {
        const res = await recalculateStudentReadiness(stuId, { instituteId: instId, triggerSource: "MANUAL" });
        assert.equal(res.calculation_status, "CALCULATED");
        assert.ok(Array.isArray(savedSnapshot.component_breakdown));
        assert.ok(savedSnapshot.component_breakdown.length >= 5);
        assert.equal(savedSnapshot.component_config_version, 1);
      },
    );
  });
});
