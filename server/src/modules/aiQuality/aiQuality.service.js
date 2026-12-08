import crypto from "crypto";
import mongoose from "mongoose";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import { AI_FEATURE_KEYS } from "../aiGovernance/aiGovernance.model.js";
import { getGovernanceOverview } from "../aiGovernance/aiGovernance.service.js";
import { tbl_ai_quality_evaluation, tbl_ai_quality_feedback } from "./aiQuality.model.js";

const REVIEWER_ROLES = new Set(["Admin", "TPO", "College", "Evaluator"]);

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isModelActive(model, method = "find") {
  if (!model || typeof model[method] !== "function") return false;
  if (model[method].name !== method) return true;
  return mongoose.connection.readyState === 1;
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

export async function evaluateAiOutput({
  actor = {},
  featureKey = "S14_01_CAREER_ASSISTANT",
  correlationId = "",
  outputText = "",
  structuredOutput = null,
  requiredKeys = [],
  provider = "fallback",
  model = "rule-grounded",
  promptVersion = "v1.0",
}) {
  if (!AI_FEATURE_KEYS.includes(featureKey)) throw httpError(400, "Invalid AI feature key");

  const safetyFlags = [];
  const text = String(outputText || "");

  if (/sk-[a-zA-Z0-9]{10,}|OPENAI_API_KEY/i.test(text)) {
    safetyFlags.push("CREDENTIAL_LEAK_RISK");
  }
  if (/guaranteed\s+(job|placement|salary)/i.test(text)) {
    safetyFlags.push("UNSUPPORTED_GUARANTEE_CLAIM");
  }

  let status = "PASSED";
  let evidenceAlignment = "SUPPORTED";
  let qualityScore = 90;
  let failureDetails = "";

  if (!text.trim() && !structuredOutput) {
    status = "INSUFFICIENT_EVIDENCE";
    evidenceAlignment = "UNABLE_TO_VERIFY";
    qualityScore = null;
    failureDetails = "Empty AI output; cannot evaluate.";
  } else if (Array.isArray(requiredKeys) && requiredKeys.length > 0) {
    const obj = structuredOutput || {};
    const missing = requiredKeys.filter((k) => !(k in obj));
    if (missing.length > 0) {
      status = "FAILED";
      evidenceAlignment = "UNSUPPORTED";
      qualityScore = 30;
      failureDetails = `Missing required structured fields: ${missing.join(", ")}`;
    }
  }

  if (safetyFlags.length > 0) {
    status = "FAILED";
    evidenceAlignment = "CONTRADICTED";
    qualityScore = 20;
    failureDetails = `Safety policy violation: ${safetyFlags.join(", ")}`;
  }

  const evalDoc = await tbl_ai_quality_evaluation.create({
    correlation_id: correlationId || crypto.randomUUID(),
    feature_key: featureKey,
    institute_id: actor.instituteId ? toObjectId(actor.instituteId, "institute_id") : null,
    provider,
    model,
    prompt_version: promptVersion,
    criteria_version: 1,
    evaluation_method: safetyFlags.length > 0 ? "RULE_BASED" : "DETERMINISTIC",
    status,
    quality_score: qualityScore,
    evidence_alignment: evidenceAlignment,
    safety_flags: safetyFlags,
    human_review: { status: status === "FAILED" ? "PENDING_REVIEW" : "NONE" },
    failure_details: failureDetails,
  });

  return { evaluation: evalDoc };
}

export async function submitHumanReviewDecision(evaluationId, payload = {}, actor = {}) {
  if (!actor || !REVIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Only authorized reviewers (Admin, TPO, College, Evaluator) can submit review decisions");
  }
  const eId = toObjectId(evaluationId, "evaluation_id");
  const evalDoc = await tbl_ai_quality_evaluation.findById(eId);
  if (!evalDoc) throw httpError(404, "Evaluation record not found");

  const decision = String(payload.decision || "").toUpperCase();
  if (!["APPROVED", "NEEDS_IMPROVEMENT", "REJECTED", "ESCALATED", "RESOLVED"].includes(decision)) {
    throw httpError(400, "Invalid review decision");
  }

  evalDoc.human_review = {
    status: decision,
    reviewer_id: toObjectId(actor.userId, "reviewer_id"),
    comments: String(payload.comments || "").trim(),
    reviewed_at: new Date(),
  };
  await evalDoc.save();

  if (isModelActive(tbl_audit_log, "create")) {
    try {
      await tbl_audit_log.create({
        actor_id: actor.userId,
        actor_role: actor.role,
        action: "AI_QUALITY_HUMAN_REVIEW",
        entity_type: "AI_QUALITY_EVALUATION",
        entity_id: String(eId),
        details: { decision },
      });
    } catch {
      // Non-blocking audit
    }
  }

  return { evaluation: evalDoc };
}

export async function submitUserQualityFeedback(actor = {}, payload = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (!AI_FEATURE_KEYS.includes(payload.feature_key)) throw httpError(400, "Invalid AI feature key");
  const comment = String(payload.comment || "").trim();
  if (!comment) throw httpError(400, "Feedback comment is required");

  const fb = await tbl_ai_quality_feedback.create({
    user_id: toObjectId(actor.userId, "user_id"),
    institute_id: actor.instituteId ? toObjectId(actor.instituteId, "institute_id") : null,
    feature_key: payload.feature_key,
    correlation_id: String(payload.correlation_id || ""),
    category: payload.category || "OTHER",
    comment: comment.slice(0, 2000),
  });
  return { feedback: fb };
}

export async function getQualityAnalytics(actor = {}, query = {}) {
  if (!actor || !REVIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Only authorized administrators or evaluators can view AI quality analytics");
  }

  const filter = {};
  if (actor.role !== "Admin" && actor.instituteId) {
    filter.institute_id = toObjectId(actor.instituteId, "institute_id");
  } else if (actor.role === "Admin" && query.institute_id) {
    filter.institute_id = toObjectId(query.institute_id, "institute_id");
  }
  if (query.feature_key) filter.feature_key = String(query.feature_key);

  const evals = isModelActive(tbl_ai_quality_evaluation, "find")
    ? await resolveQuery(tbl_ai_quality_evaluation.find(filter).sort({ createdAt: -1 }).limit(300))
    : [];

  const gov = await getGovernanceOverview(actor, query).catch(() => ({ overview: {} }));

  return {
    overview: {
      evaluations_performed: (evals || []).length,
      passed: (evals || []).filter((e) => e.status === "PASSED").length,
      failed: (evals || []).filter((e) => e.status === "FAILED").length,
      insufficient_evidence: (evals || []).filter((e) => e.status === "INSUFFICIENT_EVIDENCE").length,
      pending_human_review: (evals || []).filter((e) => e.human_review?.status === "PENDING_REVIEW").length,
      safety_flags_count: (evals || []).reduce((s, e) => s + (e.safety_flags?.length || 0), 0),
    },
    operational_reliability: gov.overview || {},
    recent_evaluations: (evals || []).slice(0, 20),
  };
}

export async function runQualityBenchmarks(actor = {}) {
  if (!actor || !REVIEWER_ROLES.has(actor.role)) {
    throw httpError(403, "Only authorized administrators can run AI quality benchmarks");
  }
  const cases = [
    { featureKey: "S14_01_CAREER_ASSISTANT", outputText: "Focus on Node.js and System Design based on your Step 13 readiness." },
    { featureKey: "S14_03_RESUME_FEEDBACK", outputText: JSON.stringify({ summary: "Add project outcomes", priority: "HIGH" }), structuredOutput: { summary: "Add project outcomes", priority: "HIGH" }, requiredKeys: ["summary", "priority"] },
    { featureKey: "S14_06_MOCK_INTERVIEW", outputText: "Good explanation of REST APIs; add caching trade-offs." },
  ];

  const results = [];
  for (const c of cases) {
    const res = await evaluateAiOutput({ actor, ...c });
    results.push({ feature_key: c.featureKey, status: res.evaluation.status });
  }

  return {
    benchmark_version: "v1.0",
    total_cases: results.length,
    passed_cases: results.filter((r) => r.status === "PASSED").length,
    results,
  };
}
