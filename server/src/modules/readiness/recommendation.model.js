import mongoose from "mongoose";

export const RECOMMENDATION_CATEGORIES = Object.freeze([
  "APTITUDE",
  "CODING",
  "TECHNICAL",
  "INTERVIEW",
  "TRAINING",
  "ACADEMIC",
]);

export const RECOMMENDATION_PRIORITIES = Object.freeze([
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
]);

export const RECOMMENDATION_STATUSES = Object.freeze([
  "GENERATED",
  "PENDING",
  "ACCEPTED",
  "ASSIGNED",
  "IN_PROGRESS",
  "COMPLETED",
  "VERIFIED",
  "REJECTED",
  "EXPIRED",
  "CANCELLED",
]);

export const VERIFICATION_STATUSES = Object.freeze([
  "UNVERIFIED",
  "IMPROVED",
  "NO_CHANGE",
  "DECLINED",
]);

const ImprovementRecommendationSchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    dedup_key: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    category: { type: String, enum: RECOMMENDATION_CATEGORIES, required: true, index: true },
    related_component: { type: String, default: "", trim: true },
    related_skill: { type: String, default: "", trim: true },
    reason: { type: String, default: "", trim: true },
    source_evidence_ref: { type: String, default: "", trim: true },
    priority: { type: String, enum: RECOMMENDATION_PRIORITIES, default: "MEDIUM", index: true },
    recommended_action: { type: String, default: "", trim: true },
    resource_type: { type: String, default: "TRAINING_PROGRAM" },
    resource_id: { type: String, default: null },
    resource_title: { type: String, default: "" },
    initial_score: { type: Number, default: null },
    target_score: { type: Number, default: 75 },
    latest_score: { type: Number, default: null },
    improvement_amount: { type: Number, default: 0 },
    status: { type: String, enum: RECOMMENDATION_STATUSES, default: "GENERATED", index: true },
    verification_status: { type: String, enum: VERIFICATION_STATUSES, default: "UNVERIFIED" },
    assigned_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    coordinator_notes: { type: String, default: "", trim: true },
    due_date: { type: Date, default: null },
    completed_at: { type: Date, default: null },
    verified_at: { type: Date, default: null },
    is_deleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

ImprovementRecommendationSchema.index(
  { student_id: 1, dedup_key: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_deleted: false,
      status: { $in: ["GENERATED", "PENDING", "ACCEPTED", "ASSIGNED", "IN_PROGRESS"] },
    },
  },
);
ImprovementRecommendationSchema.index({ institute_id: 1, priority: 1, status: 1 });

export const tbl_improvement_recommendation =
  mongoose.models.tbl_improvement_recommendation ||
  mongoose.model("tbl_improvement_recommendation", ImprovementRecommendationSchema);

export default tbl_improvement_recommendation;
