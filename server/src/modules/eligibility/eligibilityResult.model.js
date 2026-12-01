import mongoose from "mongoose";

export const ELIGIBILITY_RESULT_STATUS = Object.freeze({
  ELIGIBLE: "ELIGIBLE",
  INELIGIBLE: "INELIGIBLE",
  INCOMPLETE_PROFILE: "INCOMPLETE_PROFILE",
  STALE: "STALE",
  ERROR: "ERROR",
});

const ConditionOutcomeSchema = new mongoose.Schema(
  {
    ruleId: { type: String, required: true, trim: true },
    condition: { type: String, required: true, trim: true },
    operator: { type: String, required: true, trim: true },
    result: {
      type: String,
      enum: ["PASS", "FAIL", "MISSING_DATA"],
      required: true,
    },
    reason: { type: String, default: "" },
  },
  { _id: false },
);

const RejectionReasonSchema = new mongoose.Schema(
  {
    condition_type: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true },
    message: { type: String, required: true },
    actual_value: { type: mongoose.Schema.Types.Mixed, default: null },
    required_value: { type: mongoose.Schema.Types.Mixed, default: null },
    required_values: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    missing_values: { type: [mongoose.Schema.Types.Mixed], default: undefined },
    missing_skills: { type: [String], default: undefined },
    missing_certifications: { type: [String], default: undefined },
  },
  { _id: false },
);

const DecisionSnapshotSchema = new mongoose.Schema(
  {
    eligible: { type: Boolean, required: true },
    status: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const OverrideHistoryEntrySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      enum: ["CREATED", "UPDATED", "REVERTED"],
      required: true,
    },
    eligible: { type: Boolean, default: null },
    status: { type: String, default: null },
    reason: { type: String, default: "" },
    actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    actor_role: { type: String, default: null },
    timestamp: { type: Date, required: true, default: Date.now },
    previous_effective_eligible: { type: Boolean, default: null },
    new_effective_eligible: { type: Boolean, default: null },
    automatic_eligible_snapshot: { type: Boolean, default: null },
    rules_version_snapshot: { type: Number, default: 1 },
  },
  { _id: false },
);

const OverrideStateSchema = new mongoose.Schema(
  {
    active: { type: Boolean, default: false },
    eligible: { type: Boolean, default: null },
    status: { type: String, enum: ["ELIGIBLE", "INELIGIBLE", null], default: null },
    reason: { type: String, default: "" },
    overridden_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    overridden_by_role: { type: String, default: null },
    overridden_at: { type: Date, default: null },
    reverted_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    reverted_at: { type: Date, default: null },
    revert_reason: { type: String, default: "" },
    automatic_result_at_override: { type: DecisionSnapshotSchema, default: null },
    rules_version_at_override: { type: Number, default: null },
    version: { type: Number, default: 0 },
  },
  { _id: false },
);

const EligibilityResultSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    opportunity_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      required: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(ELIGIBILITY_RESULT_STATUS),
      required: true,
    },
    eligible: {
      type: Boolean,
      required: true,
    },
    evaluated_at: {
      type: Date,
      required: true,
      default: Date.now,
    },
    rules_version: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
    rules_hash: {
      type: String,
      required: true,
      trim: true,
    },
    is_stale: {
      type: Boolean,
      default: false,
    },
    conditions: {
      type: [ConditionOutcomeSchema],
      default: [],
    },
    failure_reasons: {
      type: [String],
      default: [],
    },
    rejection_reasons: {
      type: [RejectionReasonSchema],
      default: [],
    },
    automatic_result: {
      type: DecisionSnapshotSchema,
      default: null,
    },
    automatic_rejection_reasons: {
      type: [RejectionReasonSchema],
      default: [],
    },
    override: {
      type: OverrideStateSchema,
      default: () => ({ active: false, version: 0 }),
    },
    override_history: {
      type: [OverrideHistoryEntrySchema],
      default: [],
    },
    effective_result: {
      type: DecisionSnapshotSchema,
      default: null,
    },
    group_tree: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    engine_version: {
      type: String,
      default: "1.0.0",
    },
  },
  { timestamps: true },
);

// Guarantees one current persisted eligibility result per (institute_id, opportunity_id, student_id)
EligibilityResultSchema.index(
  { institute_id: 1, opportunity_id: 1, student_id: 1 },
  { unique: true },
);
EligibilityResultSchema.index({ institute_id: 1, opportunity_id: 1, status: 1 });
EligibilityResultSchema.index({ institute_id: 1, opportunity_id: 1, eligible: 1 });
EligibilityResultSchema.index({ institute_id: 1, opportunity_id: 1, "override.active": 1 });
EligibilityResultSchema.index({ institute_id: 1, student_id: 1 });

export default mongoose.models.EligibilityResult ||
  mongoose.model("EligibilityResult", EligibilityResultSchema);
