import mongoose from "mongoose";
import { FEEDBACK_STATUS, FEEDBACK_VISIBILITY } from "../../utils/constants.js";

const InterviewFeedbackSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
    },
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      default: null,
    },
    stage_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    exam_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_exam",
      required: true,
    },
    session_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_interview",
      required: true,
    },
    assignment_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_evaluator_assignment",
      default: null,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    evaluator_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_user",
      required: true,
    },
    is_consolidated: {
      type: Boolean,
      default: false,
    },
    source_feedback_ids: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    category_ratings: [
      {
        category: { type: String, required: true, trim: true, uppercase: true },
        rating: { type: Number, required: true, min: 0 },
        max_rating: { type: Number, default: 5, min: 1 },
        comment: { type: String, default: "", trim: true, maxlength: 500 },
      },
    ],
    // Candidate-visible qualitative fields
    strengths: { type: String, default: "", trim: true, maxlength: 2000 },
    improvement_areas: { type: String, default: "", trim: true, maxlength: 2000 },
    overall_comments: { type: String, default: "", trim: true, maxlength: 3000 },
    // Strictly internal/private fields (NEVER exposed to students)
    internal_notes: {
      observations: { type: String, default: "", trim: true, maxlength: 2000 },
      concerns: { type: String, default: "", trim: true, maxlength: 2000 },
      hiring_notes: { type: String, default: "", trim: true, maxlength: 2000 },
    },
    recommendation: {
      type: String,
      enum: ["STRONGLY_RECOMMEND", "RECOMMEND", "HOLD", "NOT_RECOMMEND", ""],
      default: "",
    },
    visibility: {
      type: String,
      enum: Object.values(FEEDBACK_VISIBILITY),
      default: FEEDBACK_VISIBILITY.INTERNAL_ONLY,
    },
    status: {
      type: String,
      enum: Object.values(FEEDBACK_STATUS),
      default: FEEDBACK_STATUS.DRAFT,
    },
    review_reason: { type: String, default: "", trim: true },
    deadline_at: { type: Date, default: null },
    submitted_at: { type: Date, default: null },
    approved_at: { type: Date, default: null },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    published_at: { type: Date, default: null },
    published_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    idempotency_key: { type: String, default: undefined },
    feedback_version: { type: Number, default: 1, min: 1 },
    version_history: [
      {
        version: { type: Number, required: true },
        updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
        updated_at: { type: Date, default: Date.now },
        status: { type: String, default: "" },
        reason: { type: String, default: "" },
      },
    ],
  },
  { timestamps: true },
);

InterviewFeedbackSchema.index({ institute_id: 1, exam_id: 1, status: 1 });
InterviewFeedbackSchema.index({ evaluator_id: 1, status: 1, deadline_at: 1 });
InterviewFeedbackSchema.index({ student_id: 1, status: 1, visibility: 1 });
InterviewFeedbackSchema.index({ idempotency_key: 1 }, { unique: true, sparse: true });
InterviewFeedbackSchema.index(
  { session_id: 1, evaluator_id: 1, is_consolidated: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $ne: "ARCHIVED" } },
  },
);

export default mongoose.model("tbl_interview_feedback", InterviewFeedbackSchema);
