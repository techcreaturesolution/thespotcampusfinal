import mongoose from "mongoose";

export const CAREER_TOPICS = Object.freeze([
  "GENERAL",
  "CAREER_GUIDANCE",
  "JOB_MATCHING",
  "SKILL_GAP",
  "READINESS_SCORE",
  "PREPARATION_PLAN",
  "INTERVIEW_PREP",
  "RESUME_GUIDANCE",
]);

const CareerConversationSchema = new mongoose.Schema(
  {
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
      index: true,
    },
    title: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "Career Guidance Session",
    },
    topic: {
      type: String,
      enum: CAREER_TOPICS,
      default: "GENERAL",
    },
    status: {
      type: String,
      enum: ["ACTIVE", "ARCHIVED"],
      default: "ACTIVE",
    },
    message_count: {
      type: Number,
      default: 0,
      min: 0,
    },
    last_message_at: {
      type: Date,
      default: Date.now,
    },
    retention_expires_at: {
      type: Date,
      default: () => new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    },
    is_deleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true },
);

const CareerMessageSchema = new mongoose.Schema(
  {
    conversation_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_career_conversation",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ["user", "assistant"],
      required: true,
    },
    content: {
      type: String,
      required: true,
      maxlength: 12000,
    },
    topic: {
      type: String,
      enum: CAREER_TOPICS,
      default: "GENERAL",
    },
    evidence_sources: {
      type: [String],
      default: [],
    },
    structured_payload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    ai_metadata: {
      provider: { type: String, default: "fallback" },
      model: { type: String, default: "rule-grounded" },
      fallback_used: { type: Boolean, default: false },
      latency_ms: { type: Number, default: 0 },
      tokens_used: { type: Number, default: 0 },
    },
    is_deleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

const PlanActivitySchema = new mongoose.Schema(
  {
    activity_id: { type: String, required: true },
    title: { type: String, required: true, trim: true },
    target_skill: { type: String, default: "General Readiness" },
    category: { type: String, default: "TECHNICAL" },
    reason: { type: String, default: "" },
    priority: { type: String, enum: ["CRITICAL", "HIGH", "MEDIUM", "LOW"], default: "MEDIUM" },
    suggested_duration_minutes: { type: Number, default: 45 },
    day_number: { type: Number, default: 1, min: 1 },
    linked_resource_type: { type: String, default: null },
    linked_resource_id: { type: String, default: null },
    linked_resource_url: { type: String, default: null },
    status: { type: String, enum: ["PENDING", "IN_PROGRESS", "COMPLETED"], default: "PENDING" },
    verification_requirement: { type: String, default: "Complete verified assessment/practice in Step 11/12" },
    completed_at: { type: Date, default: null },
  },
  { _id: false },
);

const CareerPrepPlanSchema = new mongoose.Schema(
  {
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
    title: { type: String, required: true, trim: true },
    target_role: { type: String, default: "Software Developer" },
    duration_days: { type: Number, required: true, min: 1, max: 180 },
    status: {
      type: String,
      enum: ["DRAFT", "ACTIVE", "COMPLETED", "ARCHIVED"],
      default: "DRAFT",
    },
    student_approved: { type: Boolean, default: false },
    approved_at: { type: Date, default: null },
    activities: { type: [PlanActivitySchema], default: [] },
    note: {
      type: String,
      default: "Completing plan activities tracks preparation progress only; official readiness scores update only through verified Step 13 evidence.",
    },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

const CareerPreferenceSchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      unique: true,
    },
    preferred_roles: { type: [String], default: [] },
    preferred_technologies: { type: [String], default: [] },
    career_interests: { type: [String], default: [] },
    preferred_industries: { type: [String], default: [] },
    preferred_locations: { type: [String], default: [] },
    internship_interest: { type: Boolean, default: true },
    placement_interest: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const CareerAssistantUsageSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    topic: { type: String, enum: CAREER_TOPICS, default: "GENERAL" },
    provider: { type: String, default: "fallback" },
    fallback_used: { type: Boolean, default: false },
    action_type: { type: String, default: "CHAT" },
  },
  { timestamps: true },
);

export const tbl_career_conversation =
  mongoose.models.tbl_career_conversation ||
  mongoose.model("tbl_career_conversation", CareerConversationSchema);

export const tbl_career_message =
  mongoose.models.tbl_career_message ||
  mongoose.model("tbl_career_message", CareerMessageSchema);

export const tbl_career_prep_plan =
  mongoose.models.tbl_career_prep_plan ||
  mongoose.model("tbl_career_prep_plan", CareerPrepPlanSchema);

export const tbl_career_preference =
  mongoose.models.tbl_career_preference ||
  mongoose.model("tbl_career_preference", CareerPreferenceSchema);

export const tbl_career_assistant_usage =
  mongoose.models.tbl_career_assistant_usage ||
  mongoose.model("tbl_career_assistant_usage", CareerAssistantUsageSchema);

export default tbl_career_conversation;
