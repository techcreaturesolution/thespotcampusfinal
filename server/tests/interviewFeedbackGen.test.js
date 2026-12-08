import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  generateMockInterviewFeedbackReport,
  generateRecruitmentFeedbackDraft,
  getMyInterviewFeedbackReports,
  reviewRecruitmentFeedbackDraft,
} from "../src/modules/mockInterview/interviewFeedbackGen.service.js";
import { tbl_ai_interview_feedback_report } from "../src/modules/mockInterview/interviewFeedbackGen.model.js";
import { tbl_ai_mock_interview_session } from "../src/modules/mockInterview/mockInterview.model.js";
import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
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

describe("S14-07 Interview Feedback Generation", () => {
  it("enforces student ownership and evaluator-only recruitment draft approval", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const sesId = new mongoose.Types.ObjectId();

    await withMocks(
      [[tbl_ai_mock_interview_session, "findById", () => makeChain({ _id: sesId, student_id: stuB })]],
      async () => {
        await assert.rejects(
          () => generateMockInterviewFeedbackReport(sesId, { userId: stuA, role: "Student" }),
          (e) => e.statusCode === 403,
        );
      },
    );

    await assert.rejects(
      () => generateRecruitmentFeedbackDraft(new mongoose.Types.ObjectId(), { userId: stuA, role: "Student" }),
      (e) => e.statusCode === 403,
    );
  });

  it("generates mock interview feedback report and protects finalized recruitment feedback", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const evalId = new mongoose.Types.ObjectId();
    const sesId = new mongoose.Types.ObjectId();
    const ivFbId = new mongoose.Types.ObjectId();
    const repId = new mongoose.Types.ObjectId();

    setCareerAiProviderForTest(async () => ({
      text: "Strong Node.js fundamentals; practice database indexing explanations.",
      provider: "mock-ai",
      model: "mock-gpt",
      fallback_used: false,
    }));

    const mockSession = {
      _id: sesId,
      student_id: stuId,
      interview_type: "TECHNICAL",
      target_role: "Backend Developer",
      rubric_version: 1,
      questions: [
        {
          question_id: "q_1",
          question_text: "Explain indexing in MongoDB",
          focus_skill: "MongoDB",
          answer_text: "Indexes speed up queries.",
          evaluation: { score: 55, what_went_well: "Identified speedup", what_was_missing: "B-tree & compound index details" },
        },
      ],
      final_report: { overall_score: 55 },
    };

    const draftDoc = {
      _id: repId,
      source_type: "RECRUITMENT_INTERVIEW",
      student_id: stuId,
      approval_status: "DRAFT_PENDING_EVALUATOR",
      revision_history: [],
      async save() {
        return this;
      },
    };

    await withMocks(
      [
        [tbl_ai_mock_interview_session, "findById", () => makeChain(mockSession)],
        [tbl_ai_interview_feedback_report, "findOne", () => makeChain(null)],
        [tbl_ai_interview_feedback_report, "create", async (doc) => ({ _id: repId, ...doc })],
        [tbl_interview_feedback, "findById", () => makeChain({ _id: ivFbId, student_id: stuId, comments: "Good problem solving", overall_rating: 4 })],
        [tbl_ai_interview_feedback_report, "findById", () => makeChain(draftDoc)],
        [tbl_ai_interview_feedback_report, "find", () => makeChain([{ _id: repId, approval_status: "AUTO_GENERATED_PRACTICE" }])],
      ],
      async () => {
        const mockRep = await generateMockInterviewFeedbackReport(sesId, { userId: stuId, role: "Student" });
        assert.equal(mockRep.report.approval_status, "AUTO_GENERATED_PRACTICE");
        assert.ok(mockRep.report.recurring_weaknesses.includes("MongoDB"));

        const draft = await generateRecruitmentFeedbackDraft(ivFbId, { userId: evalId, role: "Evaluator" });
        assert.equal(draft.draft.approval_status, "DRAFT_PENDING_EVALUATOR");

        const approved = await reviewRecruitmentFeedbackDraft(repId, { action: "APPROVE", evaluator_edits: "Verified" }, { userId: evalId, role: "Evaluator" });
        assert.equal(approved.report.approval_status, "APPROVED");

        // Finalized feedback cannot be overwritten
        await assert.rejects(
          () => reviewRecruitmentFeedbackDraft(repId, { action: "REJECT" }, { userId: evalId, role: "Evaluator" }),
          (e) => e.statusCode === 409,
        );

        const myList = await getMyInterviewFeedbackReports({ userId: stuId, role: "Student" });
        assert.equal(myList.reports.length, 1);
      },
    );
  });
});
