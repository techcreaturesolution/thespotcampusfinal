import mongoose from "mongoose";
import {
  DECISION_OUTCOME,
  DECISION_SOURCE,
  DECISION_STATUS,
} from "../../utils/constants.js";

const StageDecisionSchema = new mongoose.Schema(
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
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      required: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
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
    interview_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_interview",
      default: null,
    },
    decision_config_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_decision_config",
      default: null,
    },
    decision_config_version: {
      type: Number,
      default: 1,
      min: 1,
    },
    recommended_decision: {
      type: String,
      enum: Object.values(DECISION_OUTCOME),
      default: DECISION_OUTCOME.PENDING,
    },
    decision: {
      type: String,
      enum: Object.values(DECISION_OUTCOME),
      default: DECISION_OUTCOME.PENDING,
    },
    decision_source: {
      type: String,
      enum: Object.values(DECISION_SOURCE),
      default: DECISION_SOURCE.AUTOMATIC,
    },
    status: {
      type: String,
      enum: Object.values(DECISION_STATUS),
      default: DECISION_STATUS.PENDING,
    },
    scoring_result_ref: {
      aggregated_score: { type: Number, default: null },
      evaluator_count: { type: Number, default: 0 },
      discrepancy_detected: { type: Boolean, default: false },
      scorecard_ids: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    },
    explanation: {
      type: [
        {
          code: { type: String, required: true },
          label: { type: String, required: true },
          passed: { type: Boolean, required: true },
          actual: { type: mongoose.Schema.Types.Mixed, default: null },
          expected: { type: mongoose.Schema.Types.Mixed, default: null },
        },
      ],
      default: [],
    },
    input_snapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    decision_reason: { type: String, default: "", trim: true, maxlength: 2000 },
    overridden: { type: Boolean, default: false },
    override_reason: { type: String, default: "", trim: true, maxlength: 2000 },
    reopen_reason: { type: String, default: "", trim: true, maxlength: 2000 },
    published_to_student: { type: Boolean, default: false },
    decided_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    finalized_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    decided_at: { type: Date, default: null },
    approved_at: { type: Date, default: null },
    finalized_at: { type: Date, default: null },
    decision_version: { type: Number, default: 1, min: 1 },
    idempotency_key: { type: String, default: undefined },
    decision_history: [
      {
        action: { type: String, required: true },
        previous_decision: { type: String, default: null },
        new_decision: { type: String, default: null },
        previous_status: { type: String, default: null },
        new_status: { type: String, default: null },
        actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        actor_role: { type: String, default: "" },
        source: { type: String, default: DECISION_SOURCE.AUTOMATIC },
        reason: { type: String, default: "" },
        config_version: { type: Number, default: 1 },
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

StageDecisionSchema.index({ institute_id: 1, application_id: 1, exam_id: 1 }, { unique: true });
StageDecisionSchema.index({ institute_id: 1, exam_id: 1, status: 1, decision: 1 });
StageDecisionSchema.index({ placement_drive_id: 1, stage_id: 1, decision: 1 });
StageDecisionSchema.index({ student_id: 1, published_to_student: 1 });
StageDecisionSchema.index({ idempotency_key: 1 }, { unique: true, sparse: true });

export default mongoose.model("tbl_stage_decision", StageDecisionSchema);
