import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  compareFeedbackVersions,
  generateOrGetFeedbackForAnalysis,
  updateFeedbackItemStatus,
} from "../src/modules/resumeAnalysis/resumeFeedback.service.js";
import { tbl_resume_feedback } from "../src/modules/resumeAnalysis/resumeFeedback.model.js";
import { tbl_resume_analysis, tbl_uploaded_resume } from "../src/modules/resumeAnalysis/resumeAnalysis.model.js";
import { setCareerAiProviderForTest } from "../src/modules/careerAssistant/aiProvider.service.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    populate() { return c; },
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

describe("S14-03 Resume Quality Feedback", () => {
  it("enforces student ownership (IDOR) on feedback generation, checklist updates, and version comparison", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const analysisId = new mongoose.Types.ObjectId();
    const fbId = new mongoose.Types.ObjectId();

    await withMocks(
      [
        [tbl_resume_analysis, "findById", () => makeChain({ _id: analysisId, student_id: stuB })],
        [tbl_resume_feedback, "findById", () => makeChain({ _id: fbId, student_id: stuB, feedback_items: [] })],
      ],
      async () => {
        await assert.rejects(() => generateOrGetFeedbackForAnalysis(analysisId, { userId: stuA, role: "Student" }), (e) => e.statusCode === 403);
        await assert.rejects(() => updateFeedbackItemStatus(fbId, "fb_1", "ACCEPTED", { userId: stuA, role: "Student" }), (e) => e.statusCode === 403);
        await assert.rejects(() => compareFeedbackVersions(fbId, fbId, { userId: stuA, role: "Student" }), (e) => e.statusCode === 403);
      },
    );
  });

  it("generates section-wise prioritized feedback from S14-02 analysis, updates checklist, and compares versions", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const resId = new mongoose.Types.ObjectId();
    const analysisId = new mongoose.Types.ObjectId();
    const fbId1 = new mongoose.Types.ObjectId();
    const fbId2 = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student" };

    setCareerAiProviderForTest(async () => ({
      text: "Focus on adding Projects and Professional Summary.",
      provider: "mock-ai",
      model: "mock-gpt",
      fallback_used: false,
    }));

    const analysisDoc = {
      _id: analysisId,
      resume_id: resId,
      student_id: stuId,
      resume_version: 1,
      quality_score: 58,
      dimension_scores: [
        { dimension: "technical_skills_presentation", score: 80 },
        { dimension: "project_descriptions", score: 30 },
      ],
      skill_classification: {
        resume_mentioned: ["Node.js"],
        institutionally_assessed: ["Node.js", "Python"],
      },
      ats_analysis: { headings_ok: false, extraction_quality: "MEDIUM", layout_risks: [] },
      job_match: { job_title: "Backend Developer", missing_skills: ["Docker"], evidence_coverage: 50, source: "USER_PROVIDED_JD" },
    };

    const fbDoc1 = {
      _id: fbId1,
      student_id: stuId,
      resume_version: 1,
      overall_quality_score: 58,
      feedback_items: [
        { item_id: "fb_missing_projects", title: "Add Projects Section", status: "PENDING" },
        { item_id: "fb_missing_summary", title: "Add Targeted Professional Summary", status: "PENDING" },
      ],
      async save() {
        return this;
      },
    };

    const fbDoc2 = {
      _id: fbId2,
      student_id: stuId,
      resume_version: 2,
      overall_quality_score: 78,
      feedback_items: [
        { item_id: "fb_missing_summary", title: "Add Targeted Professional Summary", status: "PENDING" },
        { item_id: "fb_ats_headings", title: "Use Standard ATS Section Headings", status: "PENDING" },
      ],
    };

    await withMocks(
      [
        [tbl_resume_analysis, "findById", () => makeChain(analysisDoc)],
        [tbl_uploaded_resume, "findById", () => makeChain({ _id: resId, extracted_sections: { education: { present: true }, technical_skills: { present: true } } })],
        [tbl_resume_feedback, "findOne", () => makeChain(null)],
        [tbl_resume_feedback, "create", async (doc) => ({ _id: fbId1, ...doc })],
        [tbl_resume_feedback, "findById", (id) => makeChain(String(id) === String(fbId2) ? fbDoc2 : fbDoc1)],
      ],
      async () => {
        const res = await generateOrGetFeedbackForAnalysis(analysisId, actor);
        assert.equal(res.feedback.quality_classification, "Developing");
        assert.ok(res.feedback.feedback_items.some((i) => i.priority === "CRITICAL" && i.item_id === "fb_missing_projects"));
        assert.ok(res.feedback.feedback_items.some((i) => i.item_id === "fb_missing_verified_skills"));

        const upd = await updateFeedbackItemStatus(fbId1, "fb_missing_projects", "ACCEPTED", actor);
        assert.equal(upd.official_score_unchanged, true);

        const cmp = await compareFeedbackVersions(fbId1, fbId2, actor);
        assert.equal(cmp.score_delta, 20);
        assert.ok(cmp.resolved_items.includes("Add Projects Section"));
        assert.ok(cmp.new_issues.includes("Use Standard ATS Section Headings"));
      },
    );
  });
});
