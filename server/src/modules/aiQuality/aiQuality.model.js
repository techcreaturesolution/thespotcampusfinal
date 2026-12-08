import mongoose from "mongoose";
import { AI_FEATURE_KEYS } from "../aiGovernance/aiGovernance.model.js";

const AiQualityEvaluationSchema = new mongoose.Schema(
  {
    correlation_id: { type: String, required: true, index: true },
    feature_key: { type: String, enum: AI_FEATURE_KEYS, required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    provider: { type: String, default: "fallback" },
    model: { type: String, default: "rule-grounded" },
    prompt_version: { type: String, default: "v1.0" },
    criteria_version: { type: Number, default: 1 },
    evaluation_method: {
      type: String,
      enum: ["DETERMINISTIC", "RULE_BASED", "HUMAN", "AUTOMATED_AI"],
      default: "DETERMINISTIC",
    },
    status: {
      type: String,
      enum: ["PASSED", "WARNING", "FAILED", "INSUFFICIENT_EVIDENCE", "PENDING_REVIEW"],
      default: "PASSED",
      index: true,
    },
    quality_score: { type: Number, default: null, min: 0, max: 100 },
    evidence_alignment: {
      type: String,
      enum: ["SUPPORTED", "PARTIALLY_SUPPORTED", "UNSUPPORTED", "CONTRADICTED", "UNABLE_TO_VERIFY"],
      default: "SUPPORTED",
    },
    safety_flags: { type: [String], default: [] },
    human_review: {
      status: {
        type: String,
        enum: ["NONE", "PENDING_REVIEW", "APPROVED", "NEEDS_IMPROVEMENT", "REJECTED", "ESCALATED", "RESOLVED"],
        default: "NONE",
      },
      reviewer_id: { type: mongoose.Schema.Types.ObjectId, default: null },
      comments: { type: String, default: "" },
      reviewed_at: { type: Date, default: null },
    },
    failure_details: { type: String, default: "" },
  },
  { timestamps: true },
);

const AiQualityFeedbackSchema = new mongoose.Schema(
  {
    user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    feature_key: { type: String, enum: AI_FEATURE_KEYS, required: true },
    correlation_id: { type: String, default: "" },
    category: {
      type: String,
      enum: [
        "INCORRECT_INFORMATION",
        "IRRELEVANT_RESPONSE",
        "INCOMPLETE_RESPONSE",
        "UNSUPPORTED_RECOMMENDATION",
        "MISLEADING_RESULT",
        "INAPPROPRIATE_RESPONSE",
        "PRIVACY_CONCERN",
        "TECHNICAL_FAILURE",
        "OTHER",
      ],
      default: "OTHER",
    },
    comment: { type: String, required: true, maxlength: 2000 },
    review_status: { type: String, enum: ["OPEN", "RESOLVED"], default: "OPEN" },
  },
  { timestamps: true },
);

export const tbl_ai_quality_evaluation =
  mongoose.models.tbl_ai_quality_evaluation ||
  mongoose.model("tbl_ai_quality_evaluation", AiQualityEvaluationSchema);

export const tbl_ai_quality_feedback =
  mongoose.models.tbl_ai_quality_feedback ||
  mongoose.model("tbl_ai_quality_feedback", AiQualityFeedbackSchema);

export default tbl_ai_quality_evaluation;
