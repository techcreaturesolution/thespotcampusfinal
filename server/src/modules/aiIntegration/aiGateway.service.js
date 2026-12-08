import crypto from "crypto";
import {
  generateCareerAssistantResponse,
  getAiProviderConfig,
} from "../careerAssistant/aiProvider.service.js";
import {
  evaluateAiAccessAndQuota,
  recordAiUsage,
} from "../aiGovernance/aiGovernance.service.js";
import { getPromptTemplate } from "./promptTemplates.service.js";

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export async function generate({
  actor = {},
  featureKey = "S14_01_CAREER_ASSISTANT",
  message = "",
  history = [],
  contextSummary = {},
  topic = "GENERAL",
  correlationId = null,
}) {
  const corrId = correlationId || crypto.randomUUID();
  const startedAt = Date.now();

  const govCheck = await evaluateAiAccessAndQuota({ actor, featureKey });
  if (!govCheck.allowed) {
    await recordAiUsage({
      actor,
      featureKey,
      status: "BLOCKED",
      failureReason: govCheck.reason,
    });
    throw httpError(govCheck.statusCode || 403, govCheck.reason, govCheck.statusCode === 429 ? "QUOTA_EXCEEDED" : "ACCESS_DENIED");
  }

  const template = getPromptTemplate(featureKey);
  const aiRes = await generateCareerAssistantResponse({
    message,
    history,
    contextSummary,
    topic,
  });

  const durationMs = Date.now() - startedAt;
  await recordAiUsage({
    actor,
    featureKey,
    provider: aiRes.provider,
    model: aiRes.model,
    status: "SUCCESS",
    totalTokens: aiRes.tokens_used || null,
    durationMs,
    configVersion: govCheck.config_version || 1,
  });

  return {
    success: true,
    feature_key: featureKey,
    template_version: template.version,
    provider: aiRes.provider,
    model: aiRes.model,
    content: aiRes.text,
    fallback_used: Boolean(aiRes.fallback_used),
    token_usage: aiRes.tokens_used ? { total_tokens: aiRes.tokens_used } : null,
    duration_ms: durationMs,
    correlation_id: corrId,
  };
}

export async function generateStructured({
  actor = {},
  featureKey = "S14_03_RESUME_FEEDBACK",
  message = "",
  contextSummary = {},
  requiredKeys = [],
  correlationId = null,
}) {
  const res = await generate({
    actor,
    featureKey,
    message,
    contextSummary,
    correlationId,
  });

  let parsed = null;
  try {
    parsed = JSON.parse(res.content);
  } catch {
    throw httpError(502, "AI provider returned malformed structured JSON output", "MALFORMED_STRUCTURED_OUTPUT");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw httpError(502, "Structured output must be a JSON object", "INVALID_SCHEMA");
  }

  for (const key of requiredKeys) {
    if (!(key in parsed)) {
      throw httpError(502, `Structured output missing required field: ${key}`, "MISSING_SCHEMA_FIELD");
    }
  }

  return {
    ...res,
    structured_output: parsed,
  };
}

export async function continueConversation(params) {
  return generate(params);
}

export function getProviderHealth() {
  const cfg = getAiProviderConfig();
  return {
    active_provider: cfg.provider,
    active_model: cfg.model,
    timeout_ms: cfg.timeoutMs,
    max_retries: cfg.maxRetries,
    credentials_configured: cfg.hasApiKey,
    status: cfg.hasApiKey || cfg.provider === "fallback" ? "HEALTHY" : "DEGRADED_FALLBACK_ONLY",
  };
}
