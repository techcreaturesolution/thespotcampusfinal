import mongoose from "mongoose";
import { STATUS } from "../../utils/constants.js";

const ApplicationSchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
    },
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
    eligibility_status: {
      type: String,
      enum: ["ELIGIBLE", "OVERRIDDEN", "UNCHECKED"],
      default: "ELIGIBLE",
    },
    eligibility_rule_version: {
      type: Number,
      default: null,
    },
    eligibility_evaluated_at: {
      type: Date,
      default: null,
    },
    eligibility_evaluation_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    company_reason: {
      type: String,
    },
    student_reason: {
      type: String,
    },
    application_current_status: {
      type: String,
      default: STATUS.DEACTIVE,
    },
    application_status: {
      type: String,
      default: STATUS.DEACTIVE,
    },
    student_decision: {
      type: String,
      default: STATUS.DEACTIVE,
    },
    // Multi-round tracking
    current_round: {
      type: Number,
      default: 0,
    },
    total_rounds: {
      type: Number,
      default: 0,
    },
    round_status: {
      type: String,
      enum: [
        "not_started",
        "in_progress",
        "all_cleared",
        "eliminated",
        "withdrawn",
      ],
      default: "not_started",
    },
    final_result: {
      type: String,
      enum: ["pending", "selected", "rejected", "on_hold", "withdrawn"],
      default: "pending",
    },
    // S6-04: Canonical application status & optimistic concurrency version
    canonical_status: {
      type: String,
      enum: [
        "APPLIED",
        "UNDER_REVIEW",
        "SHORTLISTED",
        "INTERVIEW",
        "SELECTED",
        "REJECTED",
        "WITHDRAWN",
        "ON_HOLD",
      ],
      default: "APPLIED",
    },
    status_version: {
      type: Number,
      default: 0,
    },
    // S6-05: Withdrawal metadata (application record is never physically deleted)
    withdrawn_at: {
      type: Date,
      default: null,
    },
    withdrawal_reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    withdrawn_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    // S3-08 / S6-02: Selected resume reference & immutable snapshot at submission time
    resume_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    resume_source_type: {
      type: String,
      enum: ["RESUME_VERSION", "DOCUMENT", "LEGACY_CV", null],
      default: null,
    },
    submitted_resume_snapshot: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    // S3-09: Deadline active at the instant of submission for historical audit integrity
    deadline_at_submission: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

ApplicationSchema.index(
  { student_id: 1, job_id: 1 },
  { unique: true, partialFilterExpression: { student_id: { $exists: true }, job_id: { $exists: true } } }
);
ApplicationSchema.index({ job_id: 1, createdAt: -1 });
ApplicationSchema.index({ institute_id: 1, student_id: 1, createdAt: -1 });
ApplicationSchema.index({ placement_drive_id: 1, job_id: 1 });
ApplicationSchema.index({ student_id: 1, resume_id: 1 });
ApplicationSchema.index({ canonical_status: 1, job_id: 1 });

export default mongoose.model("tbl_application", ApplicationSchema);
