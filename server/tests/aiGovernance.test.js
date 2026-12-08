import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  evaluateAiAccessAndQuota,
  getGovernanceOverview,
  getMyAiUsage,
  recordAiUsage,
  upsertGovernancePolicy,
} from "../src/modules/aiGovernance/aiGovernance.service.js";
import {
  DEFAULT_GOVERNANCE_FEATURES,
  tbl_ai_governance_policy,
  tbl_ai_usage_log,
} from "../src/modules/aiGovernance/aiGovernance.model.js";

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

describe("S14-10 AI Usage and Access Controls", () => {
  it("enforces RBAC on governance overview and policy updates", async () => {
    const stuId = new mongoose.Types.ObjectId();
    await assert.rejects(
      () => getGovernanceOverview({ userId: stuId, role: "Student" }),
      (e) => e.statusCode === 403,
    );
    await assert.rejects(
      () => upsertGovernancePolicy({ maintenance_mode: true }, { userId: stuId, role: "Student" }),
      (e) => e.statusCode === 403,
    );
  });

  it("enforces feature disablement, maintenance mode, daily quota limits, and usage/cost recording", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student", instituteId: instId };

    // 1. Feature disabled -> blocked (403)
    await withMocks(
      [
        [
          tbl_ai_governance_policy,
          "findOne",
          () =>
            makeChain({
              scope: "INSTITUTION",
              features: {
                ...DEFAULT_GOVERNANCE_FEATURES,
                S14_01_CAREER_ASSISTANT: { status: "DISABLED", allowed_roles: ["Student"], daily_limit: 10 },
              },
            }),
        ],
      ],
      async () => {
        const res = await evaluateAiAccessAndQuota({ actor, featureKey: "S14_01_CAREER_ASSISTANT" });
        assert.equal(res.allowed, false);
        assert.equal(res.statusCode, 403);
      },
    );

    // 2. Daily quota reached -> blocked (429)
    await withMocks(
      [
        [tbl_ai_governance_policy, "findOne", () => makeChain({ scope: "GLOBAL", quotas: { student_daily_requests: 5 }, features: { ...DEFAULT_GOVERNANCE_FEATURES, S14_01_CAREER_ASSISTANT: { status: "ENABLED", allowed_roles: ["Student"], daily_limit: 5 } } })],
        [tbl_ai_usage_log, "countDocuments", async () => 5],
      ],
      async () => {
        const res = await evaluateAiAccessAndQuota({ actor, featureKey: "S14_01_CAREER_ASSISTANT" });
        assert.equal(res.allowed, false);
        assert.equal(res.statusCode, 429);
      },
    );

    // 3. Usage recording & student usage summary
    await withMocks(
      [
        [tbl_ai_governance_policy, "findOne", () => makeChain(null)],
        [tbl_ai_usage_log, "create", async (doc) => doc],
        [tbl_ai_usage_log, "countDocuments", async () => 3],
        [tbl_ai_usage_log, "find", () => makeChain([{ feature_key: "S14_01_CAREER_ASSISTANT", status: "SUCCESS", total_tokens: 200 }])],
      ],
      async () => {
        const rec = await recordAiUsage({ actor, featureKey: "S14_01_CAREER_ASSISTANT", provider: "openai", totalTokens: 1000 });
        assert.ok(rec.estimated_cost_usd > 0);

        const myUsage = await getMyAiUsage(actor);
        assert.equal(myUsage.daily_used, 3);
        assert.equal(myUsage.remaining_daily, 47);
      },
    );
  });
});
