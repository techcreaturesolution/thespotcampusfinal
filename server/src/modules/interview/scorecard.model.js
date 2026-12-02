import mongoose from "mongoose";
import { SCORECARD_STATUS, SCORING_OUTCOME } from "../../utils/constants.js";

const ScorecardSchema = new mongoose.Schema(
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
    evaluator_weight: { type: Number, default: 1, min: 0.1 },
    scoring_config_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_scoring_config",
      required: true,
    },
    scoring_config_version: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: Object.values(SCORECARD_STATUS),
      default: SCORECARD_STATUS.IN_PROGRESS,
    },
    criterion_scores: [
      {
        criterion_id: { type: String, required: true },
        criterion_name_snapshot: { type: String, required: true },
        score: { type: Number, required: true },
        raw_rating: { type: String, default: "" },
        minimum_score: { type: Number, default: 0 },
        maximum_score: { type: Number, required: true },
        weight: { type: Number, required: true },
        weighted_score: { type: Number, required: true },
        comment: { type: String, default: "", trim: true },
      },
    ],
    calculated_score: { type: Number, default: 0 },
    passing_result: {
      type: String,
      enum: Object.values(SCORING_OUTCOME),
      default: SCORING_OUTCOME.NOT_EVALUATED,
    },
    recommendation: {
      type: String,
      enum: [
        "STRONGLY_RECOMMEND",
        "RECOMMEND",
        "NEUTRAL",
        "DO_NOT_RECOMMEND",
        "STRONGLY_DO_NOT_RECOMMEND",
        "",
      ],
      default: "",
    },
    idempotency_key: { type: String, default: undefined },
    scorecard_version: { type: Number, default: 1, min: 1 },
    submitted_at: { type: Date, default: null },
    finalized_at: { type: Date, default: null },
    reopened_at: { type: Date, default: null },
    reopen_reason: { type: String, default: "", trim: true },
    score_history: [
      {
        previous_score: { type: Number, default: null },
        updated_score: { type: Number, default: null },
        actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        action: { type: String, required: true },
        reason: { type: String, default: "" },
        config_version: { type: Number, default: 1 },
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

ScorecardSchema.index({ institute_id: 1, exam_id: 1, status: 1 });
ScorecardSchema.index({ application_id: 1, stage_id: 1 });
ScorecardSchema.index({ evaluator_id: 1, status: 1 });
ScorecardSchema.index({ idempotency_key: 1 }, { unique: true, sparse: true });
ScorecardSchema.index({ session_id: 1, evaluator_id: 1 }, { unique: true });

export default mongoose.model("tbl_scorecard", ScorecardSchema);
