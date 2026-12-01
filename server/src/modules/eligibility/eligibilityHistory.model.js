import mongoose from "mongoose";

export const ELIGIBILITY_HISTORY_EVENT_TYPES = Object.freeze({
  ELIGIBILITY_CALCULATED: "ELIGIBILITY_CALCULATED",
  ELIGIBILITY_RESULT_CHANGED: "ELIGIBILITY_RESULT_CHANGED",
  ELIGIBILITY_RECALCULATED: "ELIGIBILITY_RECALCULATED",
  REJECTION_REASONS_CHANGED: "REJECTION_REASONS_CHANGED",
  ELIGIBILITY_OVERRIDE_CREATED: "ELIGIBILITY_OVERRIDE_CREATED",
  ELIGIBILITY_OVERRIDE_UPDATED: "ELIGIBILITY_OVERRIDE_UPDATED",
  ELIGIBILITY_OVERRIDE_REVERTED: "ELIGIBILITY_OVERRIDE_REVERTED",
  EFFECTIVE_ELIGIBILITY_CHANGED: "EFFECTIVE_ELIGIBILITY_CHANGED",
});

export const ELIGIBILITY_CHANGE_SOURCE = Object.freeze({
  AUTOMATIC_CALCULATION: "AUTOMATIC_CALCULATION",
  STUDENT_DATA_CHANGE: "STUDENT_DATA_CHANGE",
  ELIGIBILITY_RULE_CHANGE: "ELIGIBILITY_RULE_CHANGE",
  MANUAL_OVERRIDE: "MANUAL_OVERRIDE",
  OVERRIDE_REVERT: "OVERRIDE_REVERT",
  SYSTEM_RECALCULATION: "SYSTEM_RECALCULATION",
});

const StateSnapshotSchema = new mongoose.Schema(
  {
    eligible: { type: Boolean, default: null },
    status: { type: String, default: null },
    automatic_eligible: { type: Boolean, default: null },
    automatic_status: { type: String, default: null },
    effective_eligible: { type: Boolean, default: null },
    effective_status: { type: String, default: null },
    override_active: { type: Boolean, default: false },
    rejection_reason_codes: { type: [String], default: [] },
    rejection_reasons: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { _id: false },
);

const EligibilityHistorySchema = new mongoose.Schema(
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
    event_type: {
      type: String,
      enum: Object.values(ELIGIBILITY_HISTORY_EVENT_TYPES),
      required: true,
    },
    change_source: {
      type: String,
      enum: Object.values(ELIGIBILITY_CHANGE_SOURCE),
      required: true,
      default: ELIGIBILITY_CHANGE_SOURCE.AUTOMATIC_CALCULATION,
    },
    previous_state: {
      type: StateSnapshotSchema,
      default: null,
    },
    new_state: {
      type: StateSnapshotSchema,
      required: true,
    },
    rules_version: {
      type: Number,
      default: 1,
      min: 1,
    },
    rules_hash: {
      type: String,
      default: "",
      trim: true,
    },
    reason: {
      type: String,
      default: "",
    },
    actor_type: {
      type: String,
      enum: ["SYSTEM", "HUMAN"],
      required: true,
      default: "SYSTEM",
    },
    actor_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    actor_role: {
      type: String,
      default: "System",
    },
    performed_at: {
      type: Date,
      required: true,
      default: Date.now,
    },
    event_key: {
      type: String,
      default: null,
      trim: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

const rejectHistoryMutation = function rejectMutation(next) {
  next(new Error("Eligibility history records are immutable"));
};

EligibilityHistorySchema.pre(
  ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete"],
  rejectHistoryMutation,
);

EligibilityHistorySchema.index({ institute_id: 1, opportunity_id: 1, student_id: 1, performed_at: -1, _id: -1 });
EligibilityHistorySchema.index({ institute_id: 1, opportunity_id: 1, event_type: 1, performed_at: -1, _id: -1 });
EligibilityHistorySchema.index({ institute_id: 1, student_id: 1, performed_at: -1, _id: -1 });
EligibilityHistorySchema.index(
  { institute_id: 1, event_key: 1 },
  {
    unique: true,
    partialFilterExpression: { event_key: { $type: "string" } },
  },
);

export default mongoose.models.EligibilityHistory ||
  mongoose.model("EligibilityHistory", EligibilityHistorySchema);
