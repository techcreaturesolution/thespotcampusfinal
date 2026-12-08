import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { generate, generateStructured, getProviderHealth } from "../src/modules/aiIntegration/aiGateway.service.js";
import { listPromptTemplates } from "../src/modules/aiIntegration/promptTemplates.service.js";
import { setCareerAiProviderForTest } from "../src/modules/careerAssistant/aiProvider.service.js";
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
    setCareerAiProviderForTest(null);
    for (const [obj, key, desc] of saved.reverse()) {
      if (desc) Object.defineProperty(obj, key, desc);
      else delete obj[key];
    }
  }
}

describe("S14-11 AI Integration API Layer", () => {
  it("lists versioned prompt templates and reports provider health without exposing credentials", () => {
    const templates = listPromptTemplates();
    assert.ok(templates.length >= 7);
    assert.ok(templates.every((t) => t.version === "v1.0"));

    const health = getProviderHealth();
    assert.ok(["HEALTHY", "DEGRADED_FALLBACK_ONLY"].includes(health.status));
    assert.equal(health.apiKey, undefined);
  });

  it("enforces S14-10 governance, propagates correlation_id, and validates structured JSON output", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student" };

    setCareerAiProviderForTest(async () => ({
      text: JSON.stringify({ summary: "Strong backend skills", priority: "HIGH" }),
      provider: "mock-ai",
      model: "mock-gpt",
      fallback_used: false,
      tokens_used: 55,
    }));

    await withMocks(
      [
        [tbl_ai_governance_policy, "findOne", () => makeChain({ scope: "GLOBAL", features: DEFAULT_GOVERNANCE_FEATURES, quotas: { student_daily_requests: 50 } })],
        [tbl_ai_usage_log, "countDocuments", async () => 1],
        [tbl_ai_usage_log, "create", async (doc) => doc],
      ],
      async () => {
        const res = await generate({ actor, featureKey: "S14_01_CAREER_ASSISTANT", message: "Help me" });
        assert.equal(res.success, true);
        assert.ok(res.correlation_id);
        assert.equal(res.template_version, "v1.0");

        const st = await generateStructured({
          actor,
          featureKey: "S14_03_RESUME_FEEDBACK",
          message: "Give feedback",
          requiredKeys: ["summary", "priority"],
        });
        assert.equal(st.structured_output.priority, "HIGH");

        await assert.rejects(
          () =>
            generateStructured({
              actor,
              featureKey: "S14_03_RESUME_FEEDBACK",
              message: "Give feedback",
              requiredKeys: ["missing_required_field"],
            }),
          (e) => e.statusCode === 502,
        );
      },
    );
  });
});
