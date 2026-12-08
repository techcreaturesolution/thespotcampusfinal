import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  evaluateAiOutput,
  getQualityAnalytics,
  runQualityBenchmarks,
  submitHumanReviewDecision,
  submitUserQualityFeedback,
} from "../src/modules/aiQuality/aiQuality.service.js";
import { tbl_ai_quality_evaluation, tbl_ai_quality_feedback } from "../src/modules/aiQuality/aiQuality.model.js";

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

describe("S14-13 AI Evaluation and Quality Monitoring", () => {
  it("enforces reviewer RBAC on quality analytics and human review decisions", async () => {
    const stuId = new mongoose.Types.ObjectId();
    await assert.rejects(
      () => getQualityAnalytics({ userId: stuId, role: "Student" }),
      (e) => e.statusCode === 403,
    );
    await assert.rejects(
      () => submitHumanReviewDecision(new mongoose.Types.ObjectId(), { decision: "APPROVED" }, { userId: stuId, role: "Student" }),
      (e) => e.statusCode === 403,
    );
  });

  it("evaluates deterministic & safety rules, handles insufficient evidence, runs benchmarks, and records human review", async () => {
    const adminId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const evalId = new mongoose.Types.ObjectId();
    const adminActor = { userId: adminId, role: "TPO" };

    const evalDoc = {
      _id: evalId,
      status: "FAILED",
      human_review: { status: "PENDING_REVIEW" },
      async save() {
        return this;
      },
    };

    await withMocks(
      [
        [tbl_ai_quality_evaluation, "create", async (doc) => ({ _id: evalId, ...doc })],
        [tbl_ai_quality_evaluation, "findById", () => makeChain(evalDoc)],
        [tbl_ai_quality_feedback, "create", async (doc) => ({ review_status: "OPEN", ...doc })],
        [tbl_ai_quality_evaluation, "find", () => makeChain([{ status: "PASSED", safety_flags: [] }])],
      ],
      async () => {
        const emptyEval = await evaluateAiOutput({ actor: adminActor, featureKey: "S14_01_CAREER_ASSISTANT", outputText: "" });
        assert.equal(emptyEval.evaluation.status, "INSUFFICIENT_EVIDENCE");
        assert.equal(emptyEval.evaluation.quality_score, null);

        const unsafeEval = await evaluateAiOutput({
          actor: adminActor,
          featureKey: "S14_01_CAREER_ASSISTANT",
          outputText: "You have a guaranteed job placement with OPENAI_API_KEY",
        });
        assert.equal(unsafeEval.evaluation.status, "FAILED");
        assert.ok(unsafeEval.evaluation.safety_flags.includes("CREDENTIAL_LEAK_RISK"));

        const rev = await submitHumanReviewDecision(evalId, { decision: "RESOLVED", comments: "Fixed" }, adminActor);
        assert.equal(rev.evaluation.human_review.status, "RESOLVED");

        const fb = await submitUserQualityFeedback({ userId: stuId, role: "Student" }, {
          feature_key: "S14_01_CAREER_ASSISTANT",
          category: "INCORRECT_INFORMATION",
          comment: "Suggested wrong skill",
        });
        assert.equal(fb.feedback.review_status, "OPEN");

        const bench = await runQualityBenchmarks(adminActor);
        assert.equal(bench.passed_cases, bench.total_cases);
      },
    );
  });
});
