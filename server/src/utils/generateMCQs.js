import { OpenAI } from "openai";
import crypto from "crypto";
import dotenv from "dotenv";
import { recordAuditLog } from "../modules/audit/audit.service.js";

dotenv.config();

export const AI_ERROR_CODES = Object.freeze({
  INVALID_PROMPT: "AI_INVALID_PROMPT",
  NOT_CONFIGURED: "AI_NOT_CONFIGURED",
  API_KEY_INVALID: "AI_API_KEY_INVALID",
  RATE_LIMITED: "AI_RATE_LIMITED",
  TIMEOUT: "AI_TIMEOUT",
  PROVIDER_UNAVAILABLE: "AI_PROVIDER_UNAVAILABLE",
  EMPTY_RESPONSE: "AI_EMPTY_RESPONSE",
  MALFORMED_JSON: "AI_MALFORMED_JSON",
  INVALID_QUESTION_SCHEMA: "AI_INVALID_QUESTION_SCHEMA",
  RETRY_EXHAUSTED: "AI_RETRY_EXHAUSTED",
});

const RETRYABLE_ERROR_CODES = new Set([
  AI_ERROR_CODES.TIMEOUT,
  AI_ERROR_CODES.RATE_LIMITED,
  AI_ERROR_CODES.PROVIDER_UNAVAILABLE,
]);

function generateRequestId() {
  return `ai-mcq-${crypto.randomBytes(8).toString("hex")}`;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Strict schema validation for AI-generated MCQ items.
 * Never fabricates a correct answer when none is designated.
 */
export const validateQuestionStructure = (q, fallbackDifficulty = "medium", meta = {}) => {
  if (!q || typeof q !== "object") return null;
  const questionText = q.questionText || q.question_text || q.text;
  if (!questionText || typeof questionText !== "string" || questionText.trim().length === 0) {
    return null;
  }

  const rawOptions = q.options;
  if (!Array.isArray(rawOptions) || rawOptions.length < 2) {
    return null;
  }

  const validOptions = [];
  let correctCount = 0;

  for (const opt of rawOptions) {
    if (!opt || typeof opt !== "object") continue;
    const optionText = opt.optionText || opt.text || opt.title;
    if (!optionText || typeof optionText !== "string" || optionText.trim().length === 0) continue;
    const isCorrect = opt.isCorrect === true || opt.is_correct === true;
    if (isCorrect) correctCount++;
    validOptions.push({
      optionText: optionText.trim(),
      isCorrect,
    });
  }

  if (validOptions.length < 2) return null;

  // Reject questions without an explicit valid answer key (never fabricate option[0])
  if (correctCount !== 1) {
    return null;
  }

  const allowedDiff = new Set(["easy", "medium", "hard"]);
  const rawDiff = String(q.difficulty || fallbackDifficulty).toLowerCase();
  const difficulty = allowedDiff.has(rawDiff) ? rawDiff : fallbackDifficulty;

  return {
    questionText: questionText.trim(),
    difficulty,
    options: validOptions,
    review_status: "PENDING_REVIEW",
    ai_request_id: meta.requestId || null,
    ai_provider: meta.provider || "openai",
  };
};

function classifyProviderError(error) {
  const status = error?.status || error?.statusCode;
  const code = String(error?.code || "").toLowerCase();
  const msg = String(error?.message || "").toLowerCase();

  if (status === 401 || status === 403 || code === "invalid_api_key" || msg.includes("incorrect api key")) {
    return {
      errorCode: AI_ERROR_CODES.API_KEY_INVALID,
      userSafeMessage: "AI service authentication failed. Please contact the system administrator.",
    };
  }
  if (status === 429 || code === "rate_limit_exceeded" || msg.includes("rate limit")) {
    return {
      errorCode: AI_ERROR_CODES.RATE_LIMITED,
      userSafeMessage: "AI question service is currently rate-limited. Please retry shortly or add questions manually.",
    };
  }
  if (error?.name === "APIConnectionTimeoutError" || code === "etimedout" || msg.includes("timeout") || msg.includes("timed out")) {
    return {
      errorCode: AI_ERROR_CODES.TIMEOUT,
      userSafeMessage: "AI question generation timed out. Please retry or create questions manually.",
    };
  }
  if ((status && status >= 500) || code === "econnrefused" || code === "enotfound" || msg.includes("unavailable")) {
    return {
      errorCode: AI_ERROR_CODES.PROVIDER_UNAVAILABLE,
      userSafeMessage: "AI provider is temporarily unavailable. Please retry or create questions manually.",
    };
  }
  return {
    errorCode: AI_ERROR_CODES.PROVIDER_UNAVAILABLE,
    userSafeMessage: "AI question generation failed. Please retry or create questions manually.",
  };
}

function buildStandardResponse({
  success,
  provider = "openai",
  model = "gpt-4o-mini",
  generationStatus,
  generatedQuestions = [],
  errorCode = null,
  userSafeMessage = "",
  requestId,
  durationMs = 0,
  usage = null,
}) {
  return {
    success,
    provider,
    model,
    generationStatus,
    generatedQuestions,
    errorCode,
    userSafeMessage,
    requestId,
    durationMs,
    usage,
  };
}

export async function generateMCQsWithResult(
  prompt,
  expectedCount = 5,
  expectedDifficulty = "medium",
  options = {},
) {
  const requestId = options.requestId || generateRequestId();
  const provider = "openai";
  const model = options.model || process.env.OPENAI_MODEL || "gpt-4o-mini";
  const maxRetries = Number.isInteger(options.maxRetries) ? Math.min(options.maxRetries, 3) : 2;
  const timeoutMs = Number.isFinite(options.timeoutMs) ? options.timeoutMs : 35000;
  const baseBackoffMs = Number.isFinite(options.baseBackoffMs) ? options.baseBackoffMs : 250;
  const sleep = options.sleepFn || defaultSleep;
  const startedAt = Date.now();

  const recordLog = (result) => {
    const logPayload = {
      requestId: result.requestId,
      provider: result.provider,
      model: result.model,
      generationStatus: result.generationStatus,
      errorCode: result.errorCode,
      durationMs: result.durationMs,
      usage: result.usage,
      actorId: options.actor?.userId || null,
      tenantId: options.actor?.companyId || options.actor?.collegeId || null,
      timestamp: new Date().toISOString(),
    };
    if (!result.success) {
      console.error("[AI Question Generation Failed]:", logPayload);
    }
    if (options.actor?.userId) {
      recordAuditLog({
        actorId: options.actor.userId,
        actorRole: options.actor.role || "System",
        targetUserId: options.actor.userId,
        targetModel: "tbl_exam",
        companyId: options.actor.companyId || null,
        instituteId: options.actor.collegeId || null,
        action: result.success ? "AI_MCQ_GENERATED" : "AI_MCQ_GENERATION_FAILED",
        newValues: logPayload,
      }).catch(() => {});
    }
  };

  if (!prompt || typeof prompt !== "string" || prompt.trim().length === 0) {
    const res = buildStandardResponse({
      success: false,
      provider,
      model,
      generationStatus: "failed",
      generatedQuestions: [],
      errorCode: AI_ERROR_CODES.INVALID_PROMPT,
      userSafeMessage: "Valid job description or prompt is required for AI question generation.",
      requestId,
      durationMs: Date.now() - startedAt,
    });
    recordLog(res);
    return res;
  }

  const apiKey = options.apiKey !== undefined ? options.apiKey : process.env.OPENAI_API_KEY;
  if (!apiKey || String(apiKey).trim() === "" || apiKey === "your-openai-api-key") {
    const res = buildStandardResponse({
      success: false,
      provider,
      model,
      generationStatus: "failed",
      generatedQuestions: [],
      errorCode: AI_ERROR_CODES.NOT_CONFIGURED,
      userSafeMessage: "AI question generation is not configured. Please create questions manually.",
      requestId,
      durationMs: Date.now() - startedAt,
    });
    recordLog(res);
    return res;
  }

  const openai =
    options.openaiClient ||
    new OpenAI({
      apiKey,
      timeout: timeoutMs,
      maxRetries: 0, // Managed by explicit bounded retry loop below
    });

  let lastClassification = null;
  let attempts = 0;

  while (attempts <= maxRetries) {
    attempts += 1;
    try {
      const response = await openai.chat.completions.create({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.7,
        max_tokens: 4000,
        response_format: { type: "json_object" },
      });

      const content = response?.choices?.[0]?.message?.content?.trim();
      if (!content) {
        const res = buildStandardResponse({
          success: false,
          provider,
          model,
          generationStatus: "failed",
          generatedQuestions: [],
          errorCode: AI_ERROR_CODES.EMPTY_RESPONSE,
          userSafeMessage: "AI provider returned an empty response. Please retry or create questions manually.",
          requestId,
          durationMs: Date.now() - startedAt,
        });
        recordLog(res);
        return res;
      }

      let parsed;
      try {
        parsed = JSON.parse(content);
      } catch {
        const match = content.match(/\[\s*{[\s\S]*}\s*]/);
        if (match) {
          try {
            parsed = JSON.parse(match[0]);
          } catch {
            parsed = null;
          }
        }
      }

      if (!parsed || typeof parsed !== "object") {
        const res = buildStandardResponse({
          success: false,
          provider,
          model,
          generationStatus: "failed",
          generatedQuestions: [],
          errorCode: AI_ERROR_CODES.MALFORMED_JSON,
          userSafeMessage: "AI provider returned an unreadable response format. Please retry or add questions manually.",
          requestId,
          durationMs: Date.now() - startedAt,
        });
        recordLog(res);
        return res;
      }

      const questionList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed.questions)
          ? parsed.questions
          : Array.isArray(parsed.data)
            ? parsed.data
            : Object.values(parsed).find((val) => Array.isArray(val));

      if (!Array.isArray(questionList) || questionList.length === 0) {
        const res = buildStandardResponse({
          success: false,
          provider,
          model,
          generationStatus: "failed",
          generatedQuestions: [],
          errorCode: AI_ERROR_CODES.INVALID_QUESTION_SCHEMA,
          userSafeMessage: "AI response did not contain valid questions. Please retry or create questions manually.",
          requestId,
          durationMs: Date.now() - startedAt,
        });
        recordLog(res);
        return res;
      }

      const validatedQuestions = [];
      for (const item of questionList) {
        const valid = validateQuestionStructure(item, expectedDifficulty, { requestId, provider });
        if (valid) validatedQuestions.push(valid);
      }

      if (validatedQuestions.length === 0) {
        const res = buildStandardResponse({
          success: false,
          provider,
          model,
          generationStatus: "failed",
          generatedQuestions: [],
          errorCode: AI_ERROR_CODES.INVALID_QUESTION_SCHEMA,
          userSafeMessage: "AI-generated questions failed validation checks. Please retry or create questions manually.",
          requestId,
          durationMs: Date.now() - startedAt,
        });
        recordLog(res);
        return res;
      }

      const usage = response?.usage
        ? {
            promptTokens: response.usage.prompt_tokens || 0,
            completionTokens: response.usage.completion_tokens || 0,
            totalTokens: response.usage.total_tokens || 0,
          }
        : null;

      const res = buildStandardResponse({
        success: true,
        provider,
        model,
        generationStatus: "completed",
        generatedQuestions: validatedQuestions.slice(0, Math.max(1, expectedCount)),
        errorCode: null,
        userSafeMessage: `Generated ${Math.min(validatedQuestions.length, Math.max(1, expectedCount))} questions pending human review.`,
        requestId,
        durationMs: Date.now() - startedAt,
        usage,
      });
      recordLog(res);
      return res;
    } catch (error) {
      lastClassification = classifyProviderError(error);
      if (!RETRYABLE_ERROR_CODES.has(lastClassification.errorCode) || attempts > maxRetries) {
        break;
      }
      if (baseBackoffMs > 0) {
        await sleep(baseBackoffMs * Math.pow(2, attempts - 1));
      }
    }
  }

  const exhausted = attempts > 1 && lastClassification && RETRYABLE_ERROR_CODES.has(lastClassification.errorCode);
  const finalResult = buildStandardResponse({
    success: false,
    provider,
    model,
    generationStatus: "failed",
    generatedQuestions: [],
    errorCode: exhausted ? AI_ERROR_CODES.RETRY_EXHAUSTED : (lastClassification?.errorCode || AI_ERROR_CODES.PROVIDER_UNAVAILABLE),
    userSafeMessage: lastClassification?.userSafeMessage || "AI question generation failed. Please retry or create questions manually.",
    requestId,
    durationMs: Date.now() - startedAt,
  });
  recordLog(finalResult);
  return finalResult;
}

const generateMCQs = async (prompt, expectedCount = 5, expectedDifficulty = "medium", options = {}) => {
  const result = await generateMCQsWithResult(prompt, expectedCount, expectedDifficulty, options);
  if (!result.success) {
    const err = new Error(result.userSafeMessage);
    err.errorCode = result.errorCode;
    err.requestId = result.requestId;
    err.aiResult = result;
    throw err;
  }
  return result.generatedQuestions;
};

export function buildJobDescriptionPrompt(jobDescription, count = 5, difficulty = "medium") {
  return `
You are an expert technical assessor. Based on the following Job Description, generate exactly ${count} ${difficulty}-level multiple-choice assessment questions.

Job Description:
"""
${jobDescription}
"""

Requirements:
- Each question must evaluate relevant practical skills, competencies, and responsibilities required for this role.
- Each question must have 4 options.
- Exactly one option must be correct, with "isCorrect": true.
- Format the response STRICTLY as a JSON object containing a "questions" array:
{
  "questions": [
    {
      "questionText": "Question string here?",
      "difficulty": "${difficulty}",
      "options": [
        { "optionText": "Option A", "isCorrect": false },
        { "optionText": "Option B", "isCorrect": true },
        { "optionText": "Option C", "isCorrect": false },
        { "optionText": "Option D", "isCorrect": false }
      ]
    }
  ]
}
`.trim();
}

export const generateFromJobDescriptionResult = async (
  jobDescription,
  count = 5,
  difficulty = "medium",
  options = {},
) => {
  if (!jobDescription || jobDescription.trim().length === 0) {
    return buildStandardResponse({
      success: false,
      generationStatus: "failed",
      generatedQuestions: [],
      errorCode: AI_ERROR_CODES.INVALID_PROMPT,
      userSafeMessage: "Job description is required to generate assessment questions.",
      requestId: options.requestId || generateRequestId(),
    });
  }
  const prompt = buildJobDescriptionPrompt(jobDescription, count, difficulty);
  return generateMCQsWithResult(prompt, count, difficulty, options);
};

export const generateFromJobDescription = async (jobDescription, count = 5, difficulty = "medium", options = {}) => {
  if (!jobDescription || jobDescription.trim().length === 0) {
    throw new Error("Job description is required to generate assessment questions.");
  }
  const prompt = buildJobDescriptionPrompt(jobDescription, count, difficulty);
  return generateMCQs(prompt, count, difficulty, options);
};

export default generateMCQs;
