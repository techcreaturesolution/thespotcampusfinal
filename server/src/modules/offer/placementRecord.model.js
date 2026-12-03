import mongoose from "mongoose";
import {
  DREAM_COMPANY_CLASSIFICATION,
  PLACEMENT_HISTORY_EVENTS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_TYPE,
  PLACEMENT_VERIFICATION_STATUS,
} from "../../utils/constants.js";

const PlacementRecordSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      required: true,
    },
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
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
    offer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_offer",
      required: true,
      index: true,
    },
    joining_status_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_joining_status",
      default: null,
    },
    placement_status: {
      type: String,
      enum: Object.values(PLACEMENT_RECORD_STATUS),
      default: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
      index: true,
    },
    placement_type: {
      type: String,
      enum: Object.values(PLACEMENT_TYPE),
      default: PLACEMENT_TYPE.FULL_TIME,
    },
    employment_type: {
      type: String,
      trim: true,
      default: "FULL_TIME",
    },
    student_name_snapshot: { type: String, trim: true, default: "" },
    student_email_snapshot: { type: String, trim: true, default: "" },
    department_snapshot: { type: String, trim: true, default: "" },
    course_snapshot: { type: String, trim: true, default: "" },
    batch_snapshot: { type: String, trim: true, default: "" },
    company_name_snapshot: { type: String, trim: true, default: "" },
    company_code_snapshot: { type: String, trim: true, default: "" },
    job_title_snapshot: { type: String, trim: true, default: "" },
    employment_type_snapshot: { type: String, trim: true, default: "" },
    location_snapshot: { type: String, trim: true, default: "" },
    package_snapshot: {
      total_ctc: { type: Number, default: 0 },
      fixed_ctc: { type: Number, default: 0 },
      variable_ctc: { type: Number, default: 0 },
      joining_bonus: { type: Number, default: 0 },
      stipend: { type: Number, default: 0 },
      currency: { type: String, default: "INR" },
      pay_period: { type: String, default: "ANNUAL" },
    },
    currency_snapshot: { type: String, trim: true, default: "INR" },
    offer_accepted_at: { type: Date, default: null },
    joining_date: { type: Date, default: null },
    placement_date: { type: Date, default: Date.now },
    dream_company_type: {
      type: String,
      enum: Object.values(DREAM_COMPANY_CLASSIFICATION),
      default: DREAM_COMPANY_CLASSIFICATION.NORMAL,
      index: true,
    },
    policy_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_dream_company_policy",
      default: null,
    },
    policy_version: { type: Number, default: null },
    verification_status: {
      type: String,
      enum: Object.values(PLACEMENT_VERIFICATION_STATUS),
      default: PLACEMENT_VERIFICATION_STATUS.PENDING,
      index: true,
    },
    verified: { type: Boolean, default: false, index: true },
    verified_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    verified_at: { type: Date, default: null },
    verification_remarks: { type: String, trim: true, default: "" },
    verification_reason: { type: String, trim: true, default: "" },
    verification_source: { type: String, trim: true, default: "" },
    verification_version: { type: Number, default: 1 },
    confirmed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    confirmed_at: { type: Date, default: null },
    revoked_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    revoked_at: { type: Date, default: null },
    revocation_reason: { type: String, trim: true, default: "" },
    remarks: { type: String, trim: true, default: "" },
    version: { type: Number, default: 1 },
    last_idempotency_key: { type: String, trim: true, default: undefined },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

PlacementRecordSchema.index(
  { institute_id: 1, student_id: 1, offer_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      placement_status: {
        $in: [
          PLACEMENT_RECORD_STATUS.DRAFT,
          PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
          PLACEMENT_RECORD_STATUS.CONFIRMED,
        ],
      },
    },
  },
);
PlacementRecordSchema.index({ institute_id: 1, placement_status: 1, dream_company_type: 1 });
PlacementRecordSchema.index({ institute_id: 1, verification_status: 1, placement_status: 1 });
PlacementRecordSchema.index({ institute_id: 1, company_id: 1, placement_status: 1 });
PlacementRecordSchema.index({ institute_id: 1, placement_date: -1 });
PlacementRecordSchema.index({ last_idempotency_key: 1 }, { unique: true, sparse: true });

const PlacementRecordHistorySchema = new mongoose.Schema(
  {
    placement_record_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_placement_record",
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    offer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_offer",
      required: true,
    },
    event_type: {
      type: String,
      enum: Object.values(PLACEMENT_HISTORY_EVENTS),
      required: true,
    },
    previous_status: { type: String, default: "" },
    new_status: { type: String, default: "" },
    reason: { type: String, trim: true, default: "" },
    actor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    actor_role: { type: String, required: true },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
    timestamp: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

PlacementRecordHistorySchema.index({ placement_record_id: 1, timestamp: 1 });

export const tbl_placement_record_history = mongoose.model(
  "tbl_placement_record_history",
  PlacementRecordHistorySchema,
);

export default mongoose.model("tbl_placement_record", PlacementRecordSchema);
