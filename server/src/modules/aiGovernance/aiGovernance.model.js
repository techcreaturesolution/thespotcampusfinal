import mongoose from "mongoose";

export const AI_FEATURE_KEYS = Object.freeze([
  "S14_01_CAREER_ASSISTANT",
  "S14_02_RESUME_ANALYSIS",
  "S14_03_RESUME_FEEDBACK",
  "S14_04_JOB_MATCHING",
  "S14_05_MISSING_SKILLS",
  "S14_06_MOCK_INTERVIEW",
  "S14_07_INTERVIEW_FEEDBACK",
  "S14_08_CAREER_RECOMMENDATIONS",
  "S14_09_PERFORMANCE_INSIGHTS",
]);

export const DEFAULT_GOVERNANCE_FEATURES = Object.freeze(
  Object.fromEntries(
    AI_FEATURE_KEYS.map((key) => [
      key,
      {
        status: "ENABLED",
        allowed_roles: ["Student", "Admin", "TPO", "College", "Faculty", "Evaluator", "Company", "Recruiter"],
        daily_limit: 50,
        monthly_limit: 500,
      },
    ])
  )
);

const AiGovernancePolicySchema = new mongoose.Schema(
  {
    scope: {
      type: String,
      enum: ["GLOBAL", "INSTITUTION"],
      default: "GLOBAL",
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    config_version: { type: Number, default: 1 },
    maintenance_mode: { type: Boolean, default: false },
    features: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({ ...DEFAULT_GOVERNANCE_FEATURES }),
    },
    quotas: {
      student_daily_requests: { type: Number, default: 50 },
      student_monthly_requests: { type: Number, default: 500 },
      institution_monthly_requests: { type: Number, default: 25000 },
      max_input_tokens: { type: Number, default: 4000 },
      max_output_tokens: { type: Number, default: 1000 },
      warning_thresholds: { type: [Number], default: [70, 85, 100] },
    },
    cost_config: {
      global_monthly_cost_limit_usd: { type: Number, default: 500 },
      institution_monthly_cost_limit_usd: { type: Number, default: 100 },
      hard_limit_action: { type: String, enum: ["BLOCK", "RESTRICT", "ALLOW_WITH_OVERRIDE"], default: "BLOCK" },
      provider_pricing: {
        type: mongoose.Schema.Types.Mixed,
        default: () => ({
          "gpt-4o-mini": { input_per_1k: 0.00015, output_per_1k: 0.0006 },
        }),
      },
    },
    provider_config: {
      active_provider: { type: String, default: "openai" },
      active_model: { type: String, default: "gpt-4o-mini" },
      fallback_enabled: { type: Boolean, default: true },
    },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

const AiUsageLogSchema = new mongoose.Schema(
  {
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    role: { type: String, required: true },
    feature_key: { type: String, enum: AI_FEATURE_KEYS, required: true, index: true },
    provider: { type: String, default: "fallback" },
    model: { type: String, default: "rule-grounded" },
    request_id: { type: String, default: "" },
    status: { type: String, enum: ["RESERVED", "SUCCESS", "FAILED", "BLOCKED"], default: "SUCCESS", index: true },
    input_tokens: { type: Number, default: null },
    output_tokens: { type: Number, default: null },
    total_tokens: { type: Number, default: null },
    duration_ms: { type: Number, default: 0 },
    estimated_cost_usd: { type: Number, default: null },
    failure_reason: { type: String, default: "" },
    config_version: { type: Number, default: 1 },
  },
  { timestamps: true },
);

export const tbl_ai_governance_policy =
  mongoose.models.tbl_ai_governance_policy ||
  mongoose.model("tbl_ai_governance_policy", AiGovernancePolicySchema);

export const tbl_ai_usage_log =
  mongoose.models.tbl_ai_usage_log ||
  mongoose.model("tbl_ai_usage_log", AiUsageLogSchema);

export default tbl_ai_governance_policy;
