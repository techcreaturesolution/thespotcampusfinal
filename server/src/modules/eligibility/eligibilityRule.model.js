import mongoose from "mongoose";
import {
  ELIGIBILITY_CRITICALITY,
  ELIGIBILITY_GROUP_LOGIC,
  ELIGIBILITY_OPERATORS,
} from "./eligibilityRule.constants.js";

const RuleSchema = new mongoose.Schema(
  {
    rule_id: { type: String, required: true, trim: true },
    rule_type: { type: String, required: true, trim: true, uppercase: true },
    operator: {
      type: String,
      required: true,
      enum: Object.values(ELIGIBILITY_OPERATORS),
    },
    value: { type: mongoose.Schema.Types.Mixed, required: true },
    required: { type: Boolean, default: true },
    criticality: {
      type: String,
      enum: Object.values(ELIGIBILITY_CRITICALITY),
      default: ELIGIBILITY_CRITICALITY.BLOCKING,
    },
    enabled: { type: Boolean, default: true },
    priority: { type: Number, default: 0 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { _id: false },
);

const RuleGroupSchema = new mongoose.Schema(
  {
    group_id: { type: String, required: true, default: "root" },
    logic: {
      type: String,
      enum: Object.values(ELIGIBILITY_GROUP_LOGIC),
      default: ELIGIBILITY_GROUP_LOGIC.AND,
    },
    rules: { type: [RuleSchema], default: [] },
    groups: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { _id: false },
);

const EligibilityRuleSetSchema = new mongoose.Schema(
  {
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      required: true,
      unique: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      default: null,
    },
    active: { type: Boolean, default: true },
    ruleSetVersion: { type: Number, default: 1, min: 1 },
    rootGroup: {
      type: RuleGroupSchema,
      default: () => ({
        group_id: "root",
        logic: ELIGIBILITY_GROUP_LOGIC.AND,
        rules: [],
        groups: [],
      }),
    },
    createdBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

EligibilityRuleSetSchema.index({ institute_id: 1, active: 1 });
EligibilityRuleSetSchema.index({ company_id: 1, active: 1 });

export default mongoose.model("tbl_eligibility_rule_set", EligibilityRuleSetSchema);
