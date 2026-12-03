import mongoose from "mongoose";
import {
  OFFER_APPROVAL_STATUS,
  OFFER_RESPONSE_STATUS,
  OFFER_STATUS,
  PACKAGE_COMPONENT_CLASS,
  PACKAGE_FREQUENCY,
} from "../../utils/constants.js";

const OfferCounterSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
    },
    year: { type: Number, required: true },
    seq: { type: Number, default: 0 },
  },
  { timestamps: true },
);

OfferCounterSchema.index({ institute_id: 1, year: 1 }, { unique: true });

export const tbl_offer_counter = mongoose.model("tbl_offer_counter", OfferCounterSchema);

const OfferSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      required: true,
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      required: true,
    },
    internship_id: {
      type: mongoose.Schema.Types.ObjectId,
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
      required: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    advancement_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_candidate_advancement",
      default: null,
    },
    decision_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_stage_decision",
      default: null,
    },
    offer_number: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: Object.values(OFFER_STATUS),
      default: OFFER_STATUS.DRAFT,
    },
    // Employment & Compensation terms
    job_title: { type: String, required: true, trim: true, maxlength: 200 },
    employment_type: { type: String, default: "FULL_TIME", trim: true },
    department: { type: String, default: "", trim: true },
    location: { type: String, default: "", trim: true },
    work_mode: { type: String, default: "ONSITE", trim: true },
    joining_location: { type: String, default: "", trim: true },
    joining_date: { type: Date, default: null },
    reporting_manager: { type: String, default: "", trim: true },
    ctc: { type: Number, default: 0, min: 0 },
    fixed_compensation: { type: Number, default: 0, min: 0 },
    variable_compensation: { type: Number, default: 0, min: 0 },
    stipend: { type: Number, default: 0, min: 0 },
    bonus: { type: Number, default: 0, min: 0 },
    compensation_frequency: { type: String, default: "ANNUAL", trim: true },
    currency: { type: String, default: "INR", trim: true, uppercase: true },
    terms_notes: { type: String, default: "", trim: true, maxlength: 4000 },
    // S8-02: Structured Package Breakdown
    package_breakdown: {
      currency: { type: String, default: "INR", trim: true, uppercase: true },
      pay_period: { type: String, enum: ["MONTHLY", "ANNUAL"], default: "ANNUAL" },
      fixed_ctc: { type: Number, default: 0, min: 0 },
      variable_ctc: { type: Number, default: 0, min: 0 },
      joining_bonus: { type: Number, default: 0, min: 0 },
      retention_bonus: { type: Number, default: 0, min: 0 },
      other_components: { type: Number, default: 0, min: 0 },
      total_ctc: { type: Number, default: 0, min: 0 },
      non_ctc_benefits: { type: Number, default: 0, min: 0 },
      components: [
        {
          name: { type: String, required: true, trim: true, maxlength: 120 },
          component_type: {
            type: String,
            enum: Object.values(PACKAGE_COMPONENT_CLASS),
            default: PACKAGE_COMPONENT_CLASS.FIXED,
          },
          amount: { type: Number, required: true, min: 0 },
          frequency: {
            type: String,
            enum: Object.values(PACKAGE_FREQUENCY),
            default: PACKAGE_FREQUENCY.ANNUAL,
          },
          annualized_amount: { type: Number, required: true, min: 0 },
          is_fixed: { type: Boolean, default: true },
          is_guaranteed: { type: Boolean, default: true },
          included_in_ctc: { type: Boolean, default: true },
          description: { type: String, default: "", trim: true, maxlength: 500 },
          order: { type: Number, default: 1, min: 1 },
        },
      ],
    },
    package_configured: { type: Boolean, default: false },
    package_updated_at: { type: Date, default: null },
    // Immutable snapshot captured at offer creation/draft update
    offer_snapshot: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    // Approval preparation (for S8-02+)
    approval_status: {
      type: String,
      enum: Object.values(OFFER_APPROVAL_STATUS),
      default: OFFER_APPROVAL_STATUS.PENDING,
    },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approved_at: { type: Date, default: null },
    approval_comment: { type: String, default: "", trim: true },
    // S8-04: Authoritative Offer Response
    response_status: {
      type: String,
      enum: Object.values(OFFER_RESPONSE_STATUS),
      default: OFFER_RESPONSE_STATUS.PENDING,
    },
    response_deadline: { type: Date, default: null },
    responded_at: { type: Date, default: null },
    responded_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    response_reason: { type: String, default: "", trim: true, maxlength: 1000 },
    response_source: { type: String, default: "", trim: true },
    response_idempotency_key: { type: String, default: undefined },
    response_history: [
      {
        action: { type: String, required: true },
        previous_status: { type: String, default: null },
        new_status: { type: String, default: null },
        previous_response: { type: String, default: null },
        new_response: { type: String, default: null },
        reason: { type: String, default: "" },
        actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        actor_role: { type: String, default: "" },
        source: { type: String, default: "" },
        timestamp: { type: Date, default: Date.now },
      },
    ],
    // Ownership & concurrency
    dream_policy_evaluation: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    selected_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    offer_version: { type: Number, default: 1, min: 1 },
    idempotency_key: { type: String, default: undefined },
  },
  { timestamps: true },
);

OfferSchema.index({ institute_id: 1, offer_number: 1 }, { unique: true });
OfferSchema.index(
  { institute_id: 1, application_id: 1, job_id: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: [
          OFFER_STATUS.DRAFT,
          OFFER_STATUS.CREATED,
          OFFER_STATUS.PENDING_APPROVAL,
          OFFER_STATUS.APPROVED,
          OFFER_STATUS.SENT,
          OFFER_STATUS.ACCEPTED,
        ],
      },
    },
  },
);
OfferSchema.index({ institute_id: 1, status: 1, createdAt: -1 });
OfferSchema.index({ company_id: 1, status: 1 });
OfferSchema.index({ student_id: 1, status: 1 });
OfferSchema.index({ placement_drive_id: 1, status: 1 });
OfferSchema.index({ student_id: 1, response_status: 1, createdAt: -1 });
OfferSchema.index(
  { institute_id: 1, student_id: 1 },
  {
    unique: true,
    partialFilterExpression: { status: OFFER_STATUS.ACCEPTED },
  }
);
OfferSchema.index({ idempotency_key: 1 }, { unique: true, sparse: true });
OfferSchema.index({ response_idempotency_key: 1 }, { unique: true, sparse: true });

export default mongoose.model("tbl_offer", OfferSchema);
