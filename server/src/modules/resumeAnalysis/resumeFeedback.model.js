import mongoose from "mongoose";

export const FEEDBACK_CATEGORIES = Object.freeze([
  "Content Improvement",
  "Formatting",
  "Grammar and Language",
  "Technical Skills",
  "Project Presentation",
  "Experience Presentation",
  "Education",
  "ATS Compatibility",
  "Job Role Relevance",
  "Missing Information",
]);

export const FEEDBACK_PRIORITIES = Object.freeze(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
export const FEEDBACK_ITEM_STATUSES = Object.freeze(["PENDING", "IN_PROGRESS", "COMPLETED", "ACCEPTED", "REJECTED"]);

const FeedbackItemSchema = new mongoose.Schema(
  {
    item_id: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    category: { type: String, enum: FEEDBACK_CATEGORIES, required: true },
    section: { type: String, required: true, trim: true },
    issue: { type: String, required: true },
    supporting_evidence: { type: String, default: "" },
    why_it_matters: { type: String, default: "" },
    suggested_improvement: { type: String, required: true },
    priority: { type: String, enum: FEEDBACK_PRIORITIES, default: "MEDIUM" },
    action_required: { type: Boolean, default: true },
    status: { type: String, enum: FEEDBACK_ITEM_STATUSES, default: "PENDING" },
    original_text: { type: String, default: "" },
    suggested_text: { type: String, default: "" },
    change_explanation: { type: String, default: "" },
    created_at: { type: Date, default: Date.now },
    completed_at: { type: Date, default: null },
  },
  { _id: false },
);

const ResumeFeedbackSchema = new mongoose.Schema(
  {
    analysis_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_resume_analysis",
      required: true,
      index: true,
    },
    resume_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_uploaded_resume",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    resume_version: {
      type: Number,
      required: true,
      min: 1,
    },
    idempotency_key: {
      type: String,
      default: null,
      index: true,
    },
    overall_quality_score: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    quality_classification: {
      type: String,
      enum: ["Strong", "Good", "Developing", "Needs Improvement"],
      default: "Developing",
    },
    strongest_sections: { type: [String], default: [] },
    weakest_sections: { type: [String], default: [] },
    section_feedback: { type: mongoose.Schema.Types.Mixed, default: {} },
    feedback_items: { type: [FeedbackItemSchema], default: [] },
    ats_feedback: { type: mongoose.Schema.Types.Mixed, default: {} },
    job_role_feedback: { type: mongoose.Schema.Types.Mixed, default: null },
    verified_skills_crosscheck: { type: mongoose.Schema.Types.Mixed, default: {} },
    ai_metadata: {
      provider: { type: String, default: "fallback" },
      model: { type: String, default: "rule-grounded" },
      fallback_used: { type: Boolean, default: false },
      latency_ms: { type: Number, default: 0 },
    },
    note: {
      type: String,
      default: "Advisory resume feedback only. Does not modify official Step 13 employability scores or placement eligibility.",
    },
  },
  { timestamps: true },
);

export const tbl_resume_feedback =
  mongoose.models.tbl_resume_feedback ||
  mongoose.model("tbl_resume_feedback", ResumeFeedbackSchema);

export default tbl_resume_feedback;
