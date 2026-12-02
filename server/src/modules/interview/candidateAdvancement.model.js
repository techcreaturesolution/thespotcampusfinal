import mongoose from "mongoose";
import { ADVANCEMENT_MODE, ADVANCEMENT_STATUS } from "../../utils/constants.js";

const CandidateAdvancementSchema = new mongoose.Schema(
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
    from_stage_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    from_round_number: {
      type: Number,
      default: 1,
    },
    to_stage_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    to_round_number: {
      type: Number,
      default: null,
    },
    is_terminal_selection: {
      type: Boolean,
      default: false,
    },
    decision_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_stage_decision",
      default: null,
    },
    decision_outcome: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: Object.values(ADVANCEMENT_STATUS),
      default: ADVANCEMENT_STATUS.PENDING,
    },
    advancement_mode: {
      type: String,
      enum: Object.values(ADVANCEMENT_MODE),
      default: ADVANCEMENT_MODE.AUTOMATIC,
    },
    eligibility_recheck_passed: {
      type: Boolean,
      default: true,
    },
    eligibility_block_reason: {
      type: String,
      default: "",
      trim: true,
    },
    next_stage_type: {
      type: String,
      default: "",
      trim: true,
    },
    next_stage_initialized: {
      type: Boolean,
      default: false,
    },
    scheduling_required: {
      type: Boolean,
      default: false,
    },
    next_interview_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_interview",
      default: null,
    },
    reason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 2000,
    },
    reopen_reason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 2000,
    },
    initiated_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    approved_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    advanced_at: {
      type: Date,
      default: null,
    },
    advancement_version: {
      type: Number,
      default: 1,
      min: 1,
    },
    idempotency_key: {
      type: String,
      default: undefined,
    },
    transition_history: [
      {
        action: { type: String, required: true },
        from_stage_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        to_stage_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        from_status: { type: String, default: null },
        to_status: { type: String, default: null },
        decision_outcome: { type: String, default: "" },
        mode: { type: String, default: ADVANCEMENT_MODE.AUTOMATIC },
        actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        actor_role: { type: String, default: "" },
        reason: { type: String, default: "" },
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

CandidateAdvancementSchema.index({ application_id: 1, from_stage_id: 1 }, { unique: true });
CandidateAdvancementSchema.index({ institute_id: 1, from_stage_id: 1, status: 1 });
CandidateAdvancementSchema.index({ placement_drive_id: 1, status: 1 });
CandidateAdvancementSchema.index({ idempotency_key: 1 }, { unique: true, sparse: true });

export default mongoose.model("tbl_candidate_advancement", CandidateAdvancementSchema);
