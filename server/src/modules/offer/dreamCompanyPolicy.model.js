import mongoose from "mongoose";
import {
  DREAM_COMPANY_CLASSIFICATION,
  DREAM_POLICY_JOB_SCOPE,
  DREAM_POLICY_STATUS,
  OFFER_STATUS,
} from "../../utils/constants.js";

const DreamCompanyPolicySchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    policy_name: {
      type: String,
      trim: true,
      required: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    enabled: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: Object.values(DREAM_POLICY_STATUS),
      default: DREAM_POLICY_STATUS.DRAFT,
      index: true,
    },
    version: {
      type: Number,
      default: 1,
    },
    effective_from: {
      type: Date,
      default: null,
    },
    effective_to: {
      type: Date,
      default: null,
    },
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
    },
    job_scope: {
      type: String,
      enum: Object.values(DREAM_POLICY_JOB_SCOPE),
      default: DREAM_POLICY_JOB_SCOPE.FULL_TIME_ONLY,
    },
    rules: {
      max_dream_offers_accepted: { type: Number, default: 1, min: 1 },
      max_super_dream_offers_accepted: { type: Number, default: 1, min: 1 },
      allow_dream_after_normal_accept: { type: Boolean, default: true },
      allow_super_dream_after_normal_accept: { type: Boolean, default: true },
      allow_super_dream_after_dream_accept: { type: Boolean, default: true },
      block_lower_priority_after_dream_accept: { type: Boolean, default: true },
      block_lower_tier_after_super_dream_accept: { type: Boolean, default: true },
      block_new_offers_after_dream_joined: { type: Boolean, default: true },
      block_new_offers_after_super_dream_joined: { type: Boolean, default: true },
      package_threshold_enabled: { type: Boolean, default: false },
      package_threshold_ctc: { type: Number, default: 0, min: 0 },
      super_dream_package_threshold_enabled: { type: Boolean, default: false },
      super_dream_package_threshold_ctc: { type: Number, default: 0, min: 0 },
      supersede_action: {
        type: String,
        enum: [OFFER_STATUS.WITHDRAWN, OFFER_STATUS.CANCELLED],
        default: OFFER_STATUS.WITHDRAWN,
      },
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

DreamCompanyPolicySchema.index({ institute_id: 1, status: 1, placement_drive_id: 1 });

const DreamCompanyEntrySchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    policy_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_dream_company_policy",
      required: true,
      index: true,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      required: true,
      index: true,
    },
    classification: {
      type: String,
      enum: Object.values(DREAM_COMPANY_CLASSIFICATION),
      default: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
    },
    priority: {
      type: Number,
      default: 1,
      min: 1, // 1 = highest priority
    },
    effective_from: {
      type: Date,
      default: null,
    },
    effective_to: {
      type: Date,
      default: null,
    },
    active: {
      type: Boolean,
      default: true,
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

DreamCompanyEntrySchema.index(
  { institute_id: 1, policy_id: 1, company_id: 1 },
  { unique: true },
);

const DreamPolicyEvaluationSchema = new mongoose.Schema(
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
    offer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_offer",
      default: null,
      index: true,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      default: null,
    },
    policy_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_dream_company_policy",
      default: null,
    },
    policy_version: {
      type: Number,
      default: null,
    },
    checkpoint: {
      type: String,
      enum: ["OFFER_CREATION", "OFFER_ACCEPTANCE", "MANUAL_EVALUATE", "OVERRIDE"],
      default: "OFFER_ACCEPTANCE",
    },
    company_type: {
      type: String,
      enum: Object.values(DREAM_COMPANY_CLASSIFICATION),
      default: DREAM_COMPANY_CLASSIFICATION.NORMAL,
    },
    allowed: {
      type: Boolean,
      required: true,
    },
    reason: {
      type: String,
      default: null,
    },
    conflicting_offer_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "tbl_offer",
      },
    ],
    override_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    override_reason: {
      type: String,
      default: "",
    },
    override_timestamp: {
      type: Date,
      default: null,
    },
    original_policy_result: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    approved_result: {
      type: Boolean,
      default: null,
    },
    evaluation_timestamp: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true },
);

DreamPolicyEvaluationSchema.index({ institute_id: 1, student_id: 1, evaluation_timestamp: -1 });

export const tbl_dream_company_entry = mongoose.model(
  "tbl_dream_company_entry",
  DreamCompanyEntrySchema,
);

export const tbl_dream_policy_evaluation = mongoose.model(
  "tbl_dream_policy_evaluation",
  DreamPolicyEvaluationSchema,
);

export default mongoose.model("tbl_dream_company_policy", DreamCompanyPolicySchema);
