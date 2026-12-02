import mongoose from "mongoose";
import { DECISION_MODE, SCORING_CONFIG_STATUS } from "../../utils/constants.js";

const DecisionConfigSchema = new mongoose.Schema(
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
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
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
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    status: {
      type: String,
      enum: Object.values(SCORING_CONFIG_STATUS),
      default: SCORING_CONFIG_STATUS.DRAFT,
    },
    decision_mode: {
      type: String,
      enum: Object.values(DECISION_MODE),
      default: DECISION_MODE.AUTOMATIC,
    },
    passing_score: { type: Number, default: 60, min: 0, max: 100 },
    review_band_min: { type: Number, default: null, min: 0, max: 100 },
    max_failed_criteria_allowed: { type: Number, default: 0, min: 0 },
    require_attendance: { type: Boolean, default: true },
    allowed_attendance_statuses: {
      type: [String],
      default: ["PRESENT", "LATE", "EXCUSED"],
    },
    fail_on_absent: { type: Boolean, default: true },
    review_on_no_show: { type: Boolean, default: true },
    require_feedback_completion: { type: Boolean, default: false },
    require_finalized_scorecards: { type: Boolean, default: false },
    minimum_evaluators: { type: Number, default: 1, min: 1 },
    minimum_recommendations: { type: Number, default: 0, min: 0 },
    criterion_rules: [
      {
        criterion_name: { type: String, required: true, trim: true },
        min_pct: { type: Number, required: true, min: 0, max: 100 },
        required: { type: Boolean, default: true },
      },
    ],
    rule_tree: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    next_stage_on_pass: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    auto_progress_on_finalize: { type: Boolean, default: true },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

DecisionConfigSchema.index({ institute_id: 1, exam_id: 1, status: 1, version: -1 });

export default mongoose.model("tbl_decision_config", DecisionConfigSchema);
