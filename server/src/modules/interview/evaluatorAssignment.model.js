import mongoose from "mongoose";
import {
  EVALUATOR_ASSIGNMENT_SCOPE,
  EVALUATOR_ASSIGNMENT_STATUS,
} from "../../utils/constants.js";

const EvaluatorAssignmentSchema = new mongoose.Schema(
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
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      default: null,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      default: null,
    },
    session_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_interview",
      default: null,
    },
    group_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    evaluator_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_user",
      required: true,
    },
    evaluator_role: {
      type: String,
      default: "Recruiter",
    },
    is_primary: {
      type: Boolean,
      default: false,
    },
    assignment_scope: {
      type: String,
      enum: Object.values(EVALUATOR_ASSIGNMENT_SCOPE),
      default: EVALUATOR_ASSIGNMENT_SCOPE.CANDIDATE,
    },
    assignment_status: {
      type: String,
      enum: Object.values(EVALUATOR_ASSIGNMENT_STATUS),
      default: EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
    },
    target_key: {
      type: String,
      required: true,
      trim: true,
    },
    scheduled_at: {
      type: Date,
      default: null,
    },
    duration_minutes: {
      type: Number,
      default: 45,
      min: 1,
    },
    assigned_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    assigned_at: {
      type: Date,
      default: Date.now,
    },
    accepted_at: {
      type: Date,
      default: null,
    },
    declined_at: {
      type: Date,
      default: null,
    },
    decline_reason: {
      type: String,
      default: "",
      trim: true,
    },
    completed_at: {
      type: Date,
      default: null,
    },
    reassigned_from_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_evaluator_assignment",
      default: null,
    },
    reassigned_to_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_evaluator_assignment",
      default: null,
    },
    manual_override: {
      type: Boolean,
      default: false,
    },
    override_reason: {
      type: String,
      default: "",
      trim: true,
    },
  },
  { timestamps: true },
);

EvaluatorAssignmentSchema.index({ institute_id: 1, exam_id: 1, assignment_status: 1 });
EvaluatorAssignmentSchema.index({ evaluator_id: 1, assignment_status: 1, scheduled_at: 1 });
EvaluatorAssignmentSchema.index({ application_id: 1, stage_id: 1 });
EvaluatorAssignmentSchema.index({ session_id: 1, evaluator_id: 1 });
EvaluatorAssignmentSchema.index(
  { exam_id: 1, target_key: 1, evaluator_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      assignment_status: { $in: ["ASSIGNED", "ACCEPTED", "REASSIGNMENT_REQUESTED"] },
    },
  },
);

export default mongoose.model("tbl_evaluator_assignment", EvaluatorAssignmentSchema);
