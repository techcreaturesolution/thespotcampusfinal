import mongoose from "mongoose";
import {
  SCORING_AGGREGATION_MODE,
  SCORING_CONFIG_STATUS,
  SCORING_SCALE_TYPE,
} from "../../utils/constants.js";

const ScoringConfigSchema = new mongoose.Schema(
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
    scale_type: {
      type: String,
      enum: Object.values(SCORING_SCALE_TYPE),
      default: SCORING_SCALE_TYPE.NUMERIC,
    },
    scale_min: { type: Number, default: 0 },
    scale_max: { type: Number, default: 10 },
    rating_map: {
      type: Map,
      of: Number,
      default: { Poor: 1, "Below Average": 2, Average: 3, Good: 4, Excellent: 5 },
    },
    passing_threshold: { type: Number, default: 60, min: 0, max: 100 },
    discrepancy_threshold: { type: Number, default: 25, min: 1, max: 100 },
    aggregation_mode: {
      type: String,
      enum: Object.values(SCORING_AGGREGATION_MODE),
      default: SCORING_AGGREGATION_MODE.AVERAGE,
    },
    minimum_required_evaluators: { type: Number, default: 1, min: 1 },
    isolate_evaluator_scores: { type: Boolean, default: true },
    criteria: [
      {
        name: { type: String, required: true, trim: true, maxlength: 120 },
        description: { type: String, default: "", trim: true },
        criterion_type: { type: String, default: "TECHNICAL", trim: true },
        min_score: { type: Number, default: 0 },
        max_score: { type: Number, default: 10 },
        min_passing_pct: { type: Number, default: 0, min: 0, max: 100 },
        weight: { type: Number, required: true, min: 0, max: 100 },
        is_required: { type: Boolean, default: true },
        order: { type: Number, default: 1, min: 1 },
        instructions: { type: String, default: "", trim: true },
      },
    ],
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

ScoringConfigSchema.index({ institute_id: 1, exam_id: 1, status: 1, version: -1 });

export default mongoose.model("tbl_scoring_config", ScoringConfigSchema);
