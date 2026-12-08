import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_improvement_recommendation from "../src/modules/readiness/recommendation.model.js";
import {
  assignRecommendationActivity,
  calculateRecommendationPriority,
  generateStudentRecommendations,
  getCoordinatorRecommendationAnalytics,
  listStudentRecommendations,
  updateRecommendationStatus,
  verifyRecommendationImprovement,
} from "../src/modules/readiness/recommendation.service.js";
import tbl_coding_problem from "../src/modules/codingProblem/codingProblem.model.js";
import { tbl_training_program } from "../src/modules/training/training.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    sort() { return c; },
    limit() { return c; },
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

describe("S13-09 Improvement Recommendations", () => {
  it("calculates evidence-based priorities and never marks missing evidence as CRITICAL", () => {
    assert.equal(calculateRecommendationPriority({ score: null }), "MEDIUM");
    assert.equal(calculateRecommendationPriority({ score: 30, isMandatory: true }), "CRITICAL");
    assert.equal(calculateRecommendationPriority({ score: 50 }), "HIGH");
    assert.equal(calculateRecommendationPriority({ score: 65 }), "MEDIUM");
    assert.equal(calculateRecommendationPriority({ score: 80 }), "LOW");
    assert.equal(calculateRecommendationPriority({ score: 45, gapClassification: "CRITICAL_GAP" }), "CRITICAL");
  });

  it("generates recommendations across modules, prevents duplicates, links real resources, and dispatches notifications", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const createdRecs = [];
    const notifications = [];

    await withMocks(
      [
        [tbl_training_program, "find", () => makeChain([
          { _id: new mongoose.Types.ObjectId(), title: "Aptitude Booster", category: "Aptitude" },
        ])],
        [tbl_coding_problem, "find", () => makeChain([
          { _id: new mongoose.Types.ObjectId(), title: "Two Sum", difficulty: "EASY", tags: ["arrays"] },
        ])],
        [tbl_improvement_recommendation, "findOne", async (f) => createdRecs.find((r) => r.dedup_key === f.dedup_key) || null],
        [tbl_improvement_recommendation, "create", async (d) => {
          const doc = { _id: new mongoose.Types.ObjectId(), ...d, save: async () => {} };
          createdRecs.push(doc);
          return doc;
        }],
        [tbl_notification, "create", async (n) => { notifications.push(n); return n; }],
      ],
      async () => {
        const opts = {
          instituteId: instId,
          acad: { overall_academic_score: 55, completion: { completed_semesters: 4 } },
          tech: { overall_technical_score: 60, evidence_coverage_percentage: 75 },
          apt: { overall_aptitude_score: 30, attempt_count: 2 },
          coding: { overall_coding_score: 45, problem_solving: { unique_problems_evaluated: 2 } },
          interview: { overall_interview_score: null, readiness_status: "Not Started", evaluated_sessions_count: 0 },
          skillGapRes: { snapshot: { target_profile_code: "FULL_STACK_DEV", skill_gaps: [] } },
        };

        const firstRun = await generateStudentRecommendations(stuId, opts);
        assert.equal(firstRun.length, 5);
        assert.ok(notifications.length >= 2); // CRITICAL/HIGH notified once

        const notifCountBefore = notifications.length;
        // Second run updates in-place without creating duplicates or spamming notifications
        const secondRun = await generateStudentRecommendations(stuId, opts);
        assert.equal(secondRun.length, 5);
        assert.equal(createdRecs.length, 5);
        assert.equal(notifications.length, notifCountBefore);
      },
    );
  });

  it("enforces student IDOR, coordinator assignment, verified improvement tracking, and effectiveness analytics", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const recId = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => listStudentRecommendations(stuB, {}, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    const recDoc = {
      _id: recId,
      student_id: stuA,
      institute_id: instId,
      title: "Improve Coding",
      category: "CODING",
      initial_score: 45,
      latest_score: 45,
      status: "GENERATED",
      verification_status: "UNVERIFIED",
      is_deleted: false,
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_improvement_recommendation, "findById", async () => recDoc],
        [tbl_audit_log, "create", async (d) => d],
        [tbl_notification, "create", async (n) => n],
        [tbl_improvement_recommendation, "find", () => makeChain([recDoc])],
      ],
      async () => {
        // Student cannot set ASSIGNED
        await assert.rejects(
          () => updateRecommendationStatus(recId, "ASSIGNED", { userId: stuA, role: "Student" }),
          (err) => err.statusCode === 403,
        );

        // Student accepts & completes
        await updateRecommendationStatus(recId, "ACCEPTED", { userId: stuA, role: "Student" });
        assert.equal(recDoc.status, "ACCEPTED");

        // Coordinator assigns resource
        await assignRecommendationActivity(
          recId,
          { resource_title: "DSA Bootcamp", coordinator_notes: "Complete by Friday" },
          { userId: new mongoose.Types.ObjectId(), role: "College", instituteId: instId },
        );
        assert.equal(recDoc.status, "ASSIGNED");

        // Student completes, then verifies improvement using new verified score (78 > 45)
        await updateRecommendationStatus(recId, "COMPLETED", { userId: stuA, role: "Student" });
        await verifyRecommendationImprovement(recId, { userId: stuA, role: "Student" }, { latestScore: 78 });
        assert.equal(recDoc.status, "VERIFIED");
        assert.equal(recDoc.verification_status, "IMPROVED");
        assert.equal(recDoc.improvement_amount, 33);

        const analytics = await getCoordinatorRecommendationAnalytics({}, { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId });
        assert.equal(analytics.total_recommendations, 1);
        assert.equal(analytics.verified_improved, 1);
        assert.equal(analytics.effectiveness_rate, 100);
      },
    );
  });
});
