import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  exportMyAiHistoryCsv,
  getAdminAiHistoryAnalytics,
  getMyAiHistory,
  getMyAiUsageHistory,
} from "../src/modules/aiHistory/aiHistory.service.js";
import { tbl_career_conversation } from "../src/modules/careerAssistant/careerAssistant.model.js";
import { tbl_resume_analysis } from "../src/modules/resumeAnalysis/resumeAnalysis.model.js";
import { tbl_ai_mock_interview_session } from "../src/modules/mockInterview/mockInterview.model.js";
import { tbl_ai_usage_log } from "../src/modules/aiGovernance/aiGovernance.model.js";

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

describe("S14-12 AI Response and Usage History", () => {
  it("enforces student and admin RBAC boundaries", async () => {
    const stuId = new mongoose.Types.ObjectId();
    await assert.rejects(
      () => getMyAiHistory({ userId: stuId, role: "TPO" }),
      (e) => e.statusCode === 403,
    );
    await assert.rejects(
      () => getAdminAiHistoryAnalytics({ userId: stuId, role: "Student" }),
      (e) => e.statusCode === 403,
    );
  });

  it("aggregates student AI history across S14 modules, paginates, and exports formula-safe CSV", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student" };

    await withMocks(
      [
        [tbl_career_conversation, "find", () => makeChain([{ _id: new mongoose.Types.ObjectId(), title: "Career Chat", status: "ACTIVE", createdAt: new Date("2026-02-02") }])],
        [tbl_resume_analysis, "find", () => makeChain([{ _id: new mongoose.Types.ObjectId(), resume_version: 1, quality_score: 78, status: "COMPLETED", createdAt: new Date("2026-02-03") }])],
        [tbl_ai_mock_interview_session, "find", () => makeChain([{ _id: new mongoose.Types.ObjectId(), interview_type: "TECHNICAL", target_role: "SDE", status: "COMPLETED", createdAt: new Date("2026-02-01") }])],
        [tbl_ai_usage_log, "find", () => makeChain([{ feature_key: "S14_01_CAREER_ASSISTANT", provider: "=openai", model: "gpt-4o-mini", status: "SUCCESS", total_tokens: 120, duration_ms: 450 }])],
      ],
      async () => {
        const res = await getMyAiHistory(actor, { page: 1, limit: 2 });
        assert.equal(res.items.length, 2);
        assert.equal(res.pagination.total, 3);
        assert.equal(res.items[0].feature_key, "S14_02_RESUME_ANALYSIS"); // Newest first

        const usage = await getMyAiUsageHistory(actor);
        assert.equal(usage.usage_logs.length, 1);

        const csv = await exportMyAiHistoryCsv(actor);
        assert.ok(csv.includes("'=openai")); // Formula-injection neutralized
      },
    );
  });
});
