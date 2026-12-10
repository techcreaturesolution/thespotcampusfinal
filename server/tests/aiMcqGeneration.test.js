import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  AI_ERROR_CODES,
  generateMCQsWithResult,
  validateQuestionStructure,
} from "../src/utils/generateMCQs.js";
import tbl_job from "../src/modules/job/job.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import {
  createExamFromJD,
  reviewGeneratedExamQuestions,
} from "../src/modules/exam/exam.controller.js";
import { EXAM_STATUS } from "../src/utils/constants.js";

const origJobFindById = tbl_job.findById;
const origExamSave = tbl_exam.prototype.save;
const origExamFindById = tbl_exam.findById;

afterEach(() => {
  tbl_job.findById = origJobFindById;
  tbl_exam.prototype.save = origExamSave;
  tbl_exam.findById = origExamFindById;
});

function mockRes() {
  const out = { statusCode: null, body: null };
  return {
    status(code) {
      out.statusCode = code;
      return this;
    },
    json(payload) {
      out.body = payload;
      return this;
    },
    out,
  };
}

describe("AI MCQ Generation Reliability & No-Mock-Fallback Suite", () => {
  it("1. Returns standardized success response with PENDING_REVIEW metadata for valid OpenAI output", async () => {
    const fakeClient = {
      chat: {
        completions: {
          create: async () => ({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    questions: [
                      {
                        questionText: "What does HTTP 403 mean?",
                        difficulty: "medium",
                        options: [
                          { optionText: "Not Found", isCorrect: false },
                          { optionText: "Forbidden", isCorrect: true },
                          { optionText: "OK", isCorrect: false },
                          { optionText: "Created", isCorrect: false },
                        ],
                      },
                    ],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 50, completion_tokens: 80, total_tokens: 130 },
          }),
        },
      },
    };

    const res = await generateMCQsWithResult("Generate 1 question", 1, "medium", {
      apiKey: "sk-test-valid",
      openaiClient: fakeClient,
      baseBackoffMs: 0,
    });

    assert.equal(res.success, true);
    assert.equal(res.provider, "openai");
    assert.equal(res.generationStatus, "completed");
    assert.equal(res.generatedQuestions.length, 1);
    assert.equal(res.generatedQuestions[0].review_status, "PENDING_REVIEW");
    assert.equal(res.usage.totalTokens, 130);
    assert.ok(res.requestId.startsWith("ai-mcq-"));
  });

  it("2. Handles API timeout with bounded retries and returns failed contract with []", async () => {
    let callCount = 0;
    const fakeClient = {
      chat: {
        completions: {
          create: async () => {
            callCount++;
            const err = new Error("Request timed out");
            err.name = "APIConnectionTimeoutError";
            throw err;
          },
        },
      },
    };

    const res = await generateMCQsWithResult("Prompt", 2, "medium", {
      apiKey: "sk-test",
      openaiClient: fakeClient,
      maxRetries: 2,
      baseBackoffMs: 0,
    });

    assert.equal(callCount, 3); // 1 initial + 2 bounded retries
    assert.equal(res.success, false);
    assert.equal(res.generationStatus, "failed");
    assert.deepEqual(res.generatedQuestions, []);
    assert.equal(res.errorCode, AI_ERROR_CODES.RETRY_EXHAUSTED);
  });

  it("3. Handles invalid API key without retrying or leaking secret", async () => {
    let callCount = 0;
    const fakeClient = {
      chat: {
        completions: {
          create: async () => {
            callCount++;
            const err = new Error("Incorrect API key provided: sk-secret-12345");
            err.status = 401;
            throw err;
          },
        },
      },
    };

    const res = await generateMCQsWithResult("Prompt", 2, "medium", {
      apiKey: "sk-secret-12345",
      openaiClient: fakeClient,
      maxRetries: 2,
      baseBackoffMs: 0,
    });

    assert.equal(callCount, 1); // Never retries non-retryable auth failure
    assert.equal(res.success, false);
    assert.equal(res.errorCode, AI_ERROR_CODES.API_KEY_INVALID);
    assert.deepEqual(res.generatedQuestions, []);
    assert.equal(res.userSafeMessage.includes("sk-secret-12345"), false);
  });

  it("4. Handles rate limit (429) and provider unavailable (503) with bounded retry exhaustion", async () => {
    let rlCalls = 0;
    const rlClient = {
      chat: {
        completions: {
          create: async () => {
            rlCalls++;
            const err = new Error("Rate limit reached");
            err.status = 429;
            throw err;
          },
        },
      },
    };
    const rRate = await generateMCQsWithResult("Prompt", 1, "easy", {
      apiKey: "sk-test",
      openaiClient: rlClient,
      maxRetries: 1,
      baseBackoffMs: 0,
    });
    assert.equal(rlCalls, 2);
    assert.equal(rRate.success, false);
    assert.deepEqual(rRate.generatedQuestions, []);
    assert.equal(rRate.errorCode, AI_ERROR_CODES.RETRY_EXHAUSTED);

    const unavailClient = {
      chat: {
        completions: {
          create: async () => {
            const err = new Error("Service unavailable");
            err.status = 503;
            throw err;
          },
        },
      },
    };
    const r503 = await generateMCQsWithResult("Prompt", 1, "easy", {
      apiKey: "sk-test",
      openaiClient: unavailClient,
      maxRetries: 1,
      baseBackoffMs: 0,
    });
    assert.equal(r503.success, false);
    assert.deepEqual(r503.generatedQuestions, []);
  });

  it("5. Rejects empty AI response, malformed JSON, and invalid question schema (never fabricates answers)", async () => {
    // Missing correct answer must NOT fabricate options[0]
    const fabricatedCheck = validateQuestionStructure({
      questionText: "Q without answer?",
      options: [
        { optionText: "A", isCorrect: false },
        { optionText: "B", isCorrect: false },
      ],
    });
    assert.equal(fabricatedCheck, null);

    const emptyClient = {
      chat: { completions: { create: async () => ({ choices: [{ message: { content: "" } }] }) } },
    };
    const rEmpty = await generateMCQsWithResult("Prompt", 1, "medium", {
      apiKey: "sk-test",
      openaiClient: emptyClient,
    });
    assert.equal(rEmpty.success, false);
    assert.equal(rEmpty.errorCode, AI_ERROR_CODES.EMPTY_RESPONSE);
    assert.deepEqual(rEmpty.generatedQuestions, []);

    const badJsonClient = {
      chat: { completions: { create: async () => ({ choices: [{ message: { content: "{not-valid-json" } }] }) } },
    };
    const rJson = await generateMCQsWithResult("Prompt", 1, "medium", {
      apiKey: "sk-test",
      openaiClient: badJsonClient,
    });
    assert.equal(rJson.success, false);
    assert.equal(rJson.errorCode, AI_ERROR_CODES.MALFORMED_JSON);
    assert.deepEqual(rJson.generatedQuestions, []);

    const invalidQClient = {
      chat: {
        completions: {
          create: async () => ({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    questions: [
                      {
                        questionText: "Invalid no-correct-option Q",
                        options: [{ optionText: "A", isCorrect: false }, { optionText: "B", isCorrect: false }],
                      },
                    ],
                  }),
                },
              },
            ],
          }),
        },
      },
    };
    const rSchema = await generateMCQsWithResult("Prompt", 1, "medium", {
      apiKey: "sk-test",
      openaiClient: invalidQClient,
    });
    assert.equal(rSchema.success, false);
    assert.equal(rSchema.errorCode, AI_ERROR_CODES.INVALID_QUESTION_SCHEMA);
    assert.deepEqual(rSchema.generatedQuestions, []);
  });

  it("6. createExamFromJD returns structured failure without saving mock exam, and review workflow controls publishing", async () => {
    const compId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    let examSaved = false;

    tbl_job.findById = async () => ({
      _id: jobId,
      job_company_id: compId,
      job_title: "Backend Engineer",
      job_position: "SDE-1",
      job_type: "Full-Time",
      job_work_mode: "Remote",
      job_skills: "Node.js, MongoDB",
    });
    tbl_exam.prototype.save = async () => {
      examSaved = true;
    };

    const prevKey = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "";
    try {
      const failRes = mockRes();
      await createExamFromJD(
        {
          user: { userId: String(compId), role: "Company" },
          body: { job_id: String(jobId), noOfQuestion: 5, hard: 20, medium: 40, easy: 40 },
        },
        failRes,
      );
      assert.equal(failRes.out.statusCode, 502);
      assert.equal(failRes.out.body.success, false);
      assert.equal(failRes.out.body.generationStatus, "failed");
      assert.deepEqual(failRes.out.body.generatedQuestions, []);
      assert.equal(examSaved, false);
    } finally {
      process.env.OPENAI_API_KEY = prevKey;
    }

    // Human review workflow: exam starts as DRAFT until all PENDING_REVIEW questions are reviewed
    const q1Id = new mongoose.Types.ObjectId();
    const examDoc = {
      _id: new mongoose.Types.ObjectId(),
      company_id: compId,
      status: EXAM_STATUS.DRAFT,
      ai_review_required: true,
      questions: [{ _id: q1Id, review_status: "PENDING_REVIEW", is_active: true }],
      async save() {},
    };
    tbl_exam.findById = async () => examDoc;

    const revRes = mockRes();
    await reviewGeneratedExamQuestions(
      {
        params: { id: String(examDoc._id) },
        user: { userId: String(compId), role: "Company" },
        body: { decisions: [{ questionId: String(q1Id), review_status: "APPROVED" }], publish: true },
      },
      revRes,
    );
    assert.equal(revRes.out.statusCode, 200);
    assert.equal(examDoc.ai_review_required, false);
    assert.equal(examDoc.status, EXAM_STATUS.PUBLISHED);
  });
});
