import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  completeMockInterview,
  createMockInterviewSession,
  getMockInterviewSession,
  getTpoMockInterviewAnalytics,
  pauseOrResumeMockInterview,
  submitMockAnswer,
} from "../src/modules/mockInterview/mockInterview.service.js";
import { tbl_ai_mock_interview_session } from "../src/modules/mockInterview/mockInterview.model.js";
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

describe("S14-06 AI Mock Interview", () => {
  it("enforces student ownership (IDOR) and TPO privacy boundaries", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const sesId = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getTpoMockInterviewAnalytics({ userId: stuA, role: "Student" }),
      (e) => e.statusCode === 403,
    );

    await withMocks(
      [[tbl_ai_mock_interview_session, "findById", () => makeChain({ _id: sesId, student_id: stuB, status: "IN_PROGRESS" })]],
      async () => {
        await assert.rejects(() => getMockInterviewSession(sesId, { userId: stuA, role: "Student" }), (e) => e.statusCode === 403);
        await assert.rejects(() => submitMockAnswer(sesId, "q_1", "Answer", { userId: stuA, role: "Student" }), (e) => e.statusCode === 403);
      },
    );
  });

  it("creates session, evaluates answer, prevents duplicate submission, pauses/resumes, and generates final report", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const sesId = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student" };

    setCareerAiProviderForTest(async () => ({
      text: "Good explanation of REST API trade-offs.",
      provider: "mock-ai",
      model: "mock-gpt",
      fallback_used: false,
    }));

    const sessionDoc = {
      _id: sesId,
      student_id: stuId,
      interview_type: "TECHNICAL",
      target_role: "Backend Developer",
      difficulty: "Intermediate",
      status: "IN_PROGRESS",
      current_question_index: 0,
      focus_skills: ["Node.js"],
      questions: [
        { question_id: "q_1", order: 1, question_text: "Explain Node.js event loop", focus_skill: "Node.js", answer_text: null },
        { question_id: "q_2", order: 2, question_text: "Explain indexing in MongoDB", focus_skill: "MongoDB", answer_text: null },
      ],
      async save() {
        return this;
      },
    };

    await withMocks(
      [
        [tbl_ai_mock_interview_session, "create", async (doc) => ({ _id: sesId, ...doc })],
        [tbl_ai_mock_interview_session, "findById", () => makeChain(sessionDoc)],
      ],
      async () => {
        const created = await createMockInterviewSession(actor, {
          interview_type: "TECHNICAL",
          target_role: "Backend Developer",
          focus_skills: ["Node.js"],
          question_count: 2,
        });
        assert.equal(created.session.is_practice_simulation, true);
        assert.equal(created.session.questions.length, 2);

        const ans = await submitMockAnswer(sesId, "q_1", "The Node.js event loop handles non-blocking I/O via phases.", actor);
        assert.ok(ans.evaluated_question.evaluation.score > 0);

        // Duplicate submission prevented
        await assert.rejects(
          () => submitMockAnswer(sesId, "q_1", "Second attempt", actor),
          (e) => e.statusCode === 409,
        );

        const paused = await pauseOrResumeMockInterview(sesId, "PAUSE", actor);
        assert.equal(paused.session.status, "PAUSED");

        const resumed = await pauseOrResumeMockInterview(sesId, "RESUME", actor);
        assert.equal(resumed.session.status, "IN_PROGRESS");

        const done = await completeMockInterview(sesId, actor);
        assert.equal(done.session.status, "COMPLETED");
        assert.equal(done.final_report.answered_count, 1);
        assert.equal(done.final_report.unanswered_count, 1);
      },
    );
  });
});
