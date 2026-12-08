import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student_readiness_score, {
  DEFAULT_READINESS_CATEGORIES,
  DEFAULT_READINESS_LEVELS,
  tbl_readiness_config,
  tbl_readiness_recalc_job,
  tbl_student_readiness_history,
} from "../src/modules/readiness/readiness.model.js";
import {
  bulkRecalculateReadiness,
  classifyReadinessLevel,
  computeReadinessScoreFromEvidence,
  enqueueReadinessRecalculation,
  getStudentReadinessProfile,
  processDueReadinessRecalcJobs,
  recalculateStudentReadiness,
  upsertReadinessConfig,
} from "../src/modules/readiness/readiness.service.js";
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

describe("S13-01 Career Readiness Score Architecture", () => {
  it("validates category weight sum = 100 and coordinator permissions in upsertReadinessConfig", async () => {
    const instId = new mongoose.Types.ObjectId();
    const tpo = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };
    const faculty = { userId: new mongoose.Types.ObjectId(), role: "Faculty", instituteId: instId };

    await assert.rejects(
      () => upsertReadinessConfig({ categories: DEFAULT_READINESS_CATEGORIES }, faculty),
      (err) => err.statusCode === 403,
    );

    const invalidCats = DEFAULT_READINESS_CATEGORIES.map((c, idx) =>
      idx === 0 ? { ...c, weight: c.weight + 5 } : { ...c },
    );
    await assert.rejects(
      () => upsertReadinessConfig({ categories: invalidCats }, tpo),
      (err) => err.statusCode === 400 && /sum to 100/i.test(err.message),
    );

    let createdDoc = null;
    await withMocks(
      [
        [tbl_readiness_config, "findOne", () => makeChain({ config_version: 1 })],
        [tbl_readiness_config, "updateMany", async () => ({ modifiedCount: 1 })],
        [tbl_readiness_config, "create", async (doc) => {
          createdDoc = doc;
          return doc;
        }],
      ],
      async () => {
        const res = await upsertReadinessConfig({ categories: DEFAULT_READINESS_CATEGORIES }, tpo);
        assert.equal(res.config_version, 2);
        assert.equal(res.is_active, true);
        assert.equal(createdDoc.config_version, 2);
      },
    );
  });

  it("computes weighted score, handles missing data policies, attempt policies, and insufficient data", () => {
    const config = {
      min_overall_evidence_categories: 2,
      categories: [
        { key: "APTITUDE", name: "Aptitude", weight: 40, enabled: true, attempt_policy: "BEST", missing_data_policy: "EXCLUDE_AND_REWEIGHT" },
        { key: "CODING", name: "Coding", weight: 40, enabled: true, attempt_policy: "LATEST", missing_data_policy: "EXCLUDE_AND_REWEIGHT" },
        { key: "COMMUNICATION", name: "Communication", weight: 20, enabled: true, attempt_policy: "AVERAGE", missing_data_policy: "EXCLUDE_AND_REWEIGHT" },
      ],
      levels: DEFAULT_READINESS_LEVELS,
    };

    const reweighted = computeReadinessScoreFromEvidence(
      {
        APTITUDE: [60, 80], // BEST -> 80
        CODING: [50, 90], // LATEST -> 90
        COMMUNICATION: [], // missing -> excluded & reweighted
      },
      config,
    );
    assert.equal(reweighted.calculation_status, "CALCULATED");
    assert.equal(reweighted.overall_score, 85);
    assert.equal(reweighted.readiness_level, "Highly Ready");
    assert.deepEqual(reweighted.missing_categories, ["COMMUNICATION"]);

    const zeroConfig = {
      ...config,
      categories: config.categories.map((c) => ({
        ...c,
        missing_data_policy: "TREAT_AS_ZERO",
      })),
    };
    const zeroed = computeReadinessScoreFromEvidence(
      { APTITUDE: [80], CODING: [90], COMMUNICATION: [] },
      zeroConfig,
    );
    // (80*40 + 90*40 + 0*20) / 100 = 68
    assert.equal(zeroed.overall_score, 68);
    assert.equal(zeroed.readiness_level, "Developing");

    const avgRes = computeReadinessScoreFromEvidence(
      { APTITUDE: [80], CODING: [90], COMMUNICATION: [40, 80] }, // AVERAGE -> 60
      config,
    );
    // (80*40 + 90*40 + 60*20) / 100 = 80
    assert.equal(avgRes.overall_score, 80);

    const insufficient = computeReadinessScoreFromEvidence({ APTITUDE: [120] }, config);
    assert.equal(insufficient.calculation_status, "INSUFFICIENT_DATA");
    assert.equal(insufficient.overall_score, null);
    assert.equal(insufficient.readiness_level, "Insufficient Data");

    assert.equal(classifyReadinessLevel(92, DEFAULT_READINESS_LEVELS), "Highly Ready");
    assert.equal(classifyReadinessLevel(35, DEFAULT_READINESS_LEVELS), "Needs Improvement");
  });

  it("enforces student self-isolation and coordinator-only bulk recalculation", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getStudentReadinessProfile(stuB, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await withMocks(
      [[tbl_student_readiness_score, "findOne", () => makeChain({ student_id: stuA, overall_score: 76 })]],
      async () => {
        const own = await getStudentReadinessProfile(stuA, { userId: stuA, role: "Student" });
        assert.equal(own.readiness.overall_score, 76);
      },
    );

    await assert.rejects(
      () => bulkRecalculateReadiness({}, { userId: stuA, role: "Faculty", instituteId: instId }),
      (err) => err.statusCode === 403,
    );
  });

  it("enqueues idempotent jobs and processes due recalculation jobs with retry & failure handling", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const jobStore = new Map();

    await withMocks(
      [
        [
          tbl_readiness_recalc_job,
          "findOneAndUpdate",
          async (filter, update) => {
            if (filter.idempotency_key) {
              if (!jobStore.has(filter.idempotency_key)) {
                jobStore.set(filter.idempotency_key, {
                  _id: new mongoose.Types.ObjectId(),
                  ...update.$setOnInsert,
                  retry_count: 0,
                });
              }
              return jobStore.get(filter.idempotency_key);
            }
            return null;
          },
        ],
      ],
      async () => {
        const j1 = await enqueueReadinessRecalculation({
          studentId: stuId,
          instituteId: instId,
          idempotencyKey: "k1",
        });
        const j2 = await enqueueReadinessRecalculation({
          studentId: stuId,
          instituteId: instId,
          idempotencyKey: "k1",
        });
        assert.equal(j1._id, j2._id);
        assert.equal(jobStore.size, 1);
      },
    );

    const failingJob = {
      _id: new mongoose.Types.ObjectId(),
      student_id: "invalid-id",
      trigger_source: "AUTO_EVENT",
      idempotency_key: "bad-1",
      status: "PENDING",
      retry_count: 2,
      save: async () => {},
    };
    let claimedOnce = false;

    await withMocks(
      [
        [
          tbl_readiness_recalc_job,
          "findOneAndUpdate",
          async () => {
            if (claimedOnce) return null;
            claimedOnce = true;
            failingJob.status = "PROCESSING";
            return failingJob;
          },
        ],
      ],
      async () => {
        const stats = await processDueReadinessRecalcJobs(new Date(), { maxRetries: 3 });
        assert.equal(stats.processed, 1);
        assert.equal(stats.failed, 1);
        assert.equal(failingJob.status, "FAILED");
      },
    );
  });

  it("collects real evidence across modules and persists readiness score + history", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    let savedScore = null;
    let savedHistory = null;

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuId, institute_id: instId, cgpa: 8.5 })],
        [tbl_paper, "find", () => makeChain([{ exam_id: "e1", percentage: 80 }])],
        [tbl_prep_testattempt, "find", () => makeChain([])],
        [tbl_coding_practice_submission, "find", () => makeChain([{ problem_id: "p1", score: 90 }])],
        [tbl_interview_feedback, "find", () => makeChain([{ overall_rating: 4, communication_rating: 4, technical_rating: 4.5 }])],
        [tbl_training_progress, "find", () => makeChain([{ overall_progress: 85 }])],
        [tbl_training_attendance, "find", () => makeChain([{ status: "PRESENT" }, { status: "PRESENT" }])],
        [tbl_assignment_submission, "find", () => makeChain([{ marks_obtained: 88 }])],
        [tbl_readiness_config, "findOne", () => makeChain(null)],
        [tbl_student_readiness_score, "findOneAndUpdate", async (_f, update) => {
          savedScore = update;
          return update;
        }],
        [tbl_student_readiness_history, "create", async (doc) => {
          savedHistory = doc;
          return doc;
        }],
      ],
      async () => {
        const res = await recalculateStudentReadiness(stuId, { instituteId: instId, triggerSource: "MANUAL" });
        assert.equal(res.calculation_status, "CALCULATED");
        assert.ok(res.overall_score >= 80 && res.overall_score <= 95);
        assert.equal(savedScore.overall_score, res.overall_score);
        assert.equal(savedHistory.trigger_source, "MANUAL");
      },
    );
  });
});
