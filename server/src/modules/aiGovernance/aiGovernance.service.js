import mongoose from "mongoose";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  AI_FEATURE_KEYS,
  DEFAULT_GOVERNANCE_FEATURES,
  tbl_ai_governance_policy,
  tbl_ai_usage_log,
} from "./aiGovernance.model.js";

const ADMIN_ROLES = new Set(["Admin", "TPO", "College"]);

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

export async function getEffectivePolicy(instituteId = null) {
  let instPolicy = null;
  let globalPolicy = null;

  if (instituteId && isModelActive(tbl_ai_governance_policy, "findOne")) {
    instPolicy = await resolveQuery(
      tbl_ai_governance_policy.findOne({ scope: "INSTITUTION", institute_id: toObjectId(instituteId, "institute_id") })
    );
  }
  if (isModelActive(tbl_ai_governance_policy, "findOne")) {
    globalPolicy = await resolveQuery(tbl_ai_governance_policy.findOne({ scope: "GLOBAL" }));
  }

  const base = globalPolicy || {
    scope: "GLOBAL",
    config_version: 1,
    maintenance_mode: false,
    features: { ...DEFAULT_GOVERNANCE_FEATURES },
    quotas: { student_daily_requests: 50, student_monthly_requests: 500, warning_thresholds: [70, 85, 100] },
    cost_config: { global_monthly_cost_limit_usd: 500, institution_monthly_cost_limit_usd: 100, hard_limit_action: "BLOCK" },
  };

  if (!instPolicy) return base;
  return {
    ...base,
    ...instPolicy,
    features: { ...(base.features || {}), ...(instPolicy.features || {}) },
    quotas: { ...(base.quotas || {}), ...(instPolicy.quotas || {}) },
    cost_config: { ...(base.cost_config || {}), ...(instPolicy.cost_config || {}) },
  };
}

export async function evaluateAiAccessAndQuota({ actor = {}, featureKey }) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (!AI_FEATURE_KEYS.includes(featureKey)) throw httpError(400, "Invalid AI feature key");

  const policy = await getEffectivePolicy(actor.instituteId || actor.collegeId || null);

  if (policy.maintenance_mode && actor.role !== "Admin") {
    return { allowed: false, statusCode: 503, reason: "AI services are temporarily in maintenance mode." };
  }

  const feat = policy.features?.[featureKey] || DEFAULT_GOVERNANCE_FEATURES[featureKey];
  if (!feat || feat.status === "DISABLED" || feat.status === "SUSPENDED") {
    return { allowed: false, statusCode: 403, reason: `AI feature ${featureKey} is currently ${feat?.status || "DISABLED"}.` };
  }
  if (Array.isArray(feat.allowed_roles) && !feat.allowed_roles.includes(actor.role)) {
    return { allowed: false, statusCode: 403, reason: `Role ${actor.role} is not authorized for ${featureKey}.` };
  }

  const userId = toObjectId(actor.userId, "user_id");
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);

  let dailyUsed = 0;
  if (isModelActive(tbl_ai_usage_log, "countDocuments")) {
    dailyUsed = await tbl_ai_usage_log.countDocuments({
      user_id: userId,
      status: { $in: ["RESERVED", "SUCCESS"] },
      createdAt: { $gte: startOfDay },
    });
  }

  const dailyLimit = Number(feat.daily_limit || policy.quotas?.student_daily_requests || 50);
  if (dailyUsed >= dailyLimit && actor.role === "Student") {
    return {
      allowed: false,
      statusCode: 429,
      reason: `Daily AI request quota (${dailyLimit}) reached for ${featureKey}.`,
      daily_used: dailyUsed,
      daily_limit: dailyLimit,
    };
  }

  return {
    allowed: true,
    daily_used: dailyUsed,
    daily_limit: dailyLimit,
    remaining_daily: Math.max(0, dailyLimit - dailyUsed),
    config_version: policy.config_version || 1,
  };
}

export async function recordAiUsage({
  actor = {},
  featureKey,
  provider = "fallback",
  model = "rule-grounded",
  status = "SUCCESS",
  inputTokens = null,
  outputTokens = null,
  totalTokens = null,
  durationMs = 0,
  configVersion = 1,
  failureReason = "",
}) {
  if (!actor?.userId || !isModelActive(tbl_ai_usage_log, "create")) return null;

  let estimatedCost = null;
  if (typeof totalTokens === "number" && totalTokens > 0) {
    // Only calculate when provider reports token counts
    estimatedCost = Number(((totalTokens / 1000) * 0.0003).toFixed(6));
  }

  try {
    return await tbl_ai_usage_log.create({
      user_id: toObjectId(actor.userId, "user_id"),
      institute_id: actor.instituteId ? toObjectId(actor.instituteId, "institute_id") : null,
      role: actor.role || "Student",
      feature_key: featureKey,
      provider,
      model,
      status,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      total_tokens: totalTokens,
      duration_ms: durationMs,
      estimated_cost_usd: estimatedCost,
      failure_reason: failureReason,
      config_version: configVersion,
    });
  } catch {
    return null;
  }
}

export function requireAiFeatureAccess(featureKey) {
  return async (req, res, next) => {
    const actor = {
      userId: req.user?.userId || null,
      role: req.user?.role || null,
      instituteId: req.user?.instituteId || req.user?.collegeId || null,
      collegeId: req.user?.collegeId || req.user?.instituteId || null,
    };
    const check = await evaluateAiAccessAndQuota({ actor, featureKey });
    if (!check.allowed) {
      await recordAiUsage({ actor, featureKey, status: "BLOCKED", failureReason: check.reason });
      return res.status(check.statusCode || 403).json({ msg: check.reason, quota_exceeded: check.statusCode === 429 });
    }
    req.aiGovernance = check;
    return next();
  };
}

export async function getMyAiUsage(actor = {}) {
  if (!actor?.userId) throw httpError(401, "Authentication required");
  const userId = toObjectId(actor.userId, "user_id");
  const policy = await getEffectivePolicy(actor.instituteId || actor.collegeId || null);

  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const startOfMonth = new Date(startOfDay.getUTCFullYear(), startOfDay.getUTCMonth(), 1);

  const [dailyUsed, monthlyUsed, recent] = await Promise.all([
    isModelActive(tbl_ai_usage_log, "countDocuments")
      ? tbl_ai_usage_log.countDocuments({ user_id: userId, status: { $in: ["RESERVED", "SUCCESS"] }, createdAt: { $gte: startOfDay } })
      : 0,
    isModelActive(tbl_ai_usage_log, "countDocuments")
      ? tbl_ai_usage_log.countDocuments({ user_id: userId, status: { $in: ["RESERVED", "SUCCESS"] }, createdAt: { $gte: startOfMonth } })
      : 0,
    isModelActive(tbl_ai_usage_log, "find")
      ? resolveQuery(tbl_ai_usage_log.find({ user_id: userId }).select("feature_key status total_tokens createdAt").sort({ createdAt: -1 }).limit(20))
      : [],
  ]);

  const dailyLimit = Number(policy.quotas?.student_daily_requests || 50);
  const monthlyLimit = Number(policy.quotas?.student_monthly_requests || 500);

  return {
    daily_used: dailyUsed,
    daily_limit: dailyLimit,
    remaining_daily: Math.max(0, dailyLimit - dailyUsed),
    monthly_used: monthlyUsed,
    monthly_limit: monthlyLimit,
    remaining_monthly: Math.max(0, monthlyLimit - monthlyUsed),
    maintenance_mode: Boolean(policy.maintenance_mode),
    features: Object.entries(policy.features || DEFAULT_GOVERNANCE_FEATURES).map(([key, cfg]) => ({
      feature_key: key,
      status: cfg.status,
    })),
    recent_history: recent || [],
  };
}

export async function getGovernanceOverview(actor = {}, query = {}) {
  if (!actor || !ADMIN_ROLES.has(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College administrators can view AI governance analytics");
  }

  const instId =
    actor.role === "Admin"
      ? query.institute_id
        ? toObjectId(query.institute_id, "institute_id")
        : null
      : actor.instituteId
        ? toObjectId(actor.instituteId, "institute_id")
        : null;

  const filter = instId ? { institute_id: instId } : {};
  const logs = isModelActive(tbl_ai_usage_log, "find")
    ? await resolveQuery(tbl_ai_usage_log.find(filter).sort({ createdAt: -1 }).limit(500))
    : [];

  const totalRequests = (logs || []).length;
  const successRequests = (logs || []).filter((l) => l.status === "SUCCESS").length;
  const failedRequests = (logs || []).filter((l) => l.status === "FAILED").length;
  const totalTokens = (logs || []).reduce((s, l) => s + Number(l.total_tokens || 0), 0);
  const totalCost = Number((logs || []).reduce((s, l) => s + Number(l.estimated_cost_usd || 0), 0).toFixed(4));

  const policy = await getEffectivePolicy(instId);

  return {
    policy,
    overview: {
      total_requests: totalRequests,
      success_requests: successRequests,
      failed_requests: failedRequests,
      total_tokens: totalTokens,
      estimated_cost_usd: totalCost,
    },
  };
}

export async function upsertGovernancePolicy(payload = {}, actor = {}) {
  if (!actor || !ADMIN_ROLES.has(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College administrators can update AI governance policies");
  }

  const scope = actor.role === "Admin" && payload.scope === "GLOBAL" ? "GLOBAL" : "INSTITUTION";
  const instituteId = scope === "INSTITUTION" ? toObjectId(actor.instituteId || actor.collegeId || payload.institute_id, "institute_id") : null;

  const update = {
    scope,
    institute_id: instituteId,
    updated_by: toObjectId(actor.userId, "user_id"),
  };
  if (payload.maintenance_mode !== undefined && actor.role === "Admin") {
    update.maintenance_mode = Boolean(payload.maintenance_mode);
  }
  if (payload.features && typeof payload.features === "object") update.features = payload.features;
  if (payload.quotas && typeof payload.quotas === "object") update.quotas = payload.quotas;
  if (payload.cost_config && typeof payload.cost_config === "object") update.cost_config = payload.cost_config;

  const policy = await resolveQuery(
    tbl_ai_governance_policy.findOneAndUpdate(
      { scope, institute_id: instituteId },
      { $set: update, $inc: { config_version: 1 } },
      { new: true, upsert: true }
    )
  );

  if (isModelActive(tbl_audit_log, "create")) {
    try {
      await tbl_audit_log.create({
        actor_id: actor.userId,
        actor_role: actor.role,
        action: "AI_GOVERNANCE_POLICY_UPDATED",
        entity_type: "AI_GOVERNANCE_POLICY",
        entity_id: policy?._id ? String(policy._id) : null,
        details: { scope, config_version: policy?.config_version || 1 },
      });
    } catch {
      // Non-blocking audit
    }
  }

  return { policy };
}
