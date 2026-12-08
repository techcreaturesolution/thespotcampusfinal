import mongoose from "mongoose";

const RevisionEntrySchema = new mongoose.Schema(
  {
    revised_at: { type: Date, default: Date.now },
    revised_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    action: { type: String, required: true },
    summary: { type: String, default: "" },
  },
  { _id: false },
);

const AiInterviewFeedbackReportSchema = new mongoose.Schema(
  {
    source_type: {
      type: String,
      enum: ["AI_MOCK_INTERVIEW", "RECRUITMENT_INTERVIEW"],
      required: true,
      index: true,
    },
    source_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    interview_type: { type: String, default: "TECHNICAL" },
    target_role: { type: String, default: "Software Developer" },
    rubric_version: { type: Number, default: 1 },
    prompt_version: { type: String, default: "v1.0" },
    idempotency_key: { type: String, default: null, index: true },
    approval_status: {
      type: String,
      enum: ["AUTO_GENERATED_PRACTICE", "DRAFT_PENDING_EVALUATOR", "APPROVED", "REJECTED"],
      default: "AUTO_GENERATED_PRACTICE",
      index: true,
    },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approved_at: { type: Date, default: null },
    evaluator_edits: { type: String, default: "" },
    revision_history: { type: [RevisionEntrySchema], default: [] },
    overall_summary: { type: String, default: "" },
    category_feedback: { type: mongoose.Schema.Types.Mixed, default: {} },
    question_feedback: { type: [mongoose.Schema.Types.Mixed], default: [] },
    recurring_weaknesses: { type: [String], default: [] },
    recommended_actions: { type: [mongoose.Schema.Types.Mixed], default: [] },
    ai_metadata: {
      provider: { type: String, default: "fallback" },
      model: { type: String, default: "rule-grounded" },
      fallback_used: { type: Boolean, default: false },
      latency_ms: { type: Number, default: 0 },
    },
    note: {
      type: String,
      default: "Advisory interview feedback only. Does not modify official Step 13 employability scores.",
    },
  },
  { timestamps: true },
);

export const tbl_ai_interview_feedback_report =
  mongoose.models.tbl_ai_interview_feedback_report ||
  mongoose.model("tbl_ai_interview_feedback_report", AiInterviewFeedbackReportSchema);

export default tbl_ai_interview_feedback_report;
