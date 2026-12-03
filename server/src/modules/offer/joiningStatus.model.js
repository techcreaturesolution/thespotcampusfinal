import mongoose from "mongoose";
import {
  JOINING_HISTORY_EVENTS,
  JOINING_MODE,
  JOINING_STATUS,
} from "../../utils/constants.js";

const JoiningStatusSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    offer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_offer",
      required: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      required: true,
      index: true,
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      required: true,
    },
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
    },
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(JOINING_STATUS),
      default: JOINING_STATUS.NOT_STARTED,
      index: true,
    },
    expected_joining_date: {
      type: Date,
      default: null,
      index: true,
    },
    original_expected_joining_date: {
      type: Date,
      default: null,
    },
    joining_date: {
      type: Date,
      default: null,
      index: true,
    },
    joining_location: {
      type: String,
      trim: true,
      default: "",
    },
    joining_mode: {
      type: String,
      enum: Object.values(JOINING_MODE),
      default: JOINING_MODE.ONSITE,
    },
    verified: {
      type: Boolean,
      default: false,
      index: true,
    },
    verified_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    verified_at: {
      type: Date,
      default: null,
    },
    student_reported_joined: {
      type: Boolean,
      default: false,
    },
    student_reported_at: {
      type: Date,
      default: null,
    },
    student_report_note: {
      type: String,
      trim: true,
      default: "",
    },
    remarks: {
      type: String,
      trim: true,
      default: "",
    },
    non_joining_reason: {
      type: String,
      trim: true,
      default: "",
    },
    deferment_reason: {
      type: String,
      trim: true,
      default: "",
    },
    effective_date: {
      type: Date,
      default: null,
    },
    version: {
      type: Number,
      default: 1,
    },
    last_idempotency_key: {
      type: String,
      trim: true,
      default: undefined,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    updated_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { timestamps: true },
);

JoiningStatusSchema.index({ offer_id: 1 }, { unique: true });
JoiningStatusSchema.index({ institute_id: 1, status: 1, verified: 1 });
JoiningStatusSchema.index({ institute_id: 1, student_id: 1, status: 1 });
JoiningStatusSchema.index({ institute_id: 1, company_id: 1, status: 1 });
JoiningStatusSchema.index({ last_idempotency_key: 1 }, { unique: true, sparse: true });

const JoiningStatusHistorySchema = new mongoose.Schema(
  {
    joining_status_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_joining_status",
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    offer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_offer",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    event_type: {
      type: String,
      enum: Object.values(JOINING_HISTORY_EVENTS),
      required: true,
    },
    previous_status: {
      type: String,
      default: "",
    },
    new_status: {
      type: String,
      default: "",
    },
    reason: {
      type: String,
      trim: true,
      default: "",
    },
    actor_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    actor_role: {
      type: String,
      required: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true },
);

JoiningStatusHistorySchema.index({ offer_id: 1, timestamp: 1 });

export const tbl_joining_status_history = mongoose.model(
  "tbl_joining_status_history",
  JoiningStatusHistorySchema,
);

export default mongoose.model("tbl_joining_status", JoiningStatusSchema);
