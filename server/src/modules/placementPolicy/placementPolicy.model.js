import mongoose from "mongoose";

const PlacementPolicySchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", required: true, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    academic_year: { type: String, required: true, trim: true, index: true },
    applicability_scope: {
      type: String,
      enum: ["INSTITUTION", "PROGRAM", "BRANCH", "BATCH", "DRIVE_SPECIFIC"],
      default: "INSTITUTION",
      index: true,
    },
    program: { type: String, default: "" },
    branch: { type: String, default: "" },
    batch: { type: String, default: "" },
    semester: { type: Number, default: null },
    drive_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    effective_from: { type: Date, required: true },
    effective_to: { type: Date, default: null },
    status: {
      type: String,
      enum: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PUBLISHED", "EXPIRED", "ARCHIVED", "DEACTIVATED"],
      default: "DRAFT",
      index: true,
    },
    current_version: { type: Number, default: 1 },
    eligibility_rules: {
      type: mongoose.Schema.Types.Mixed,
      default: {
        combinator: "AND",
        min_cgpa: null,
        max_active_backlogs: null,
        max_historical_backlogs: null,
        min_attendance: null,
        required_skills: [],
        missing_evidence_policy: "PENDING_VERIFICATION",
      },
    },
    restrictions: {
      type: mongoose.Schema.Types.Mixed,
      default: {
        allow_multiple_companies: true,
        max_applications_per_student: null,
        max_offers_allowed: null,
        dream_company_rules: null,
        cooling_period_days: 0,
      },
    },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    published_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approval_remarks: { type: String, default: "" },
    rejection_reason: { type: String, default: "" },
    deactivation_reason: { type: String, default: "" },
  },
  { timestamps: true },
);

const PlacementPolicyVersionSchema = new mongoose.Schema(
  {
    policy_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_placement_policy", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    version_number: { type: Number, required: true },
    change_summary: { type: String, default: "" },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    published_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    effective_from: { type: Date, required: true },
  },
  { timestamps: true },
);

const PlacementEligibilityEvaluationSchema = new mongoose.Schema(
  {
    policy_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_placement_policy", required: true, index: true },
    policy_version: { type: Number, required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    drive_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    status: { type: String, enum: ["ELIGIBLE", "INELIGIBLE", "PENDING_VERIFICATION"], required: true, index: true },
    criteria_results: { type: [mongoose.Schema.Types.Mixed], default: [] },
    missing_evidence: { type: [String], default: [] },
    evaluated_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

const PlacementPolicyAuditLogSchema = new mongoose.Schema(
  {
    policy_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_placement_policy", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    actor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

export const tbl_placement_policy =
  mongoose.models.tbl_placement_policy || mongoose.model("tbl_placement_policy", PlacementPolicySchema);
export const tbl_placement_policy_version =
  mongoose.models.tbl_placement_policy_version ||
  mongoose.model("tbl_placement_policy_version", PlacementPolicyVersionSchema);
export const tbl_placement_eligibility_evaluation =
  mongoose.models.tbl_placement_eligibility_evaluation ||
  mongoose.model("tbl_placement_eligibility_evaluation", PlacementEligibilityEvaluationSchema);
export const tbl_placement_policy_audit_log =
  mongoose.models.tbl_placement_policy_audit_log ||
  mongoose.model("tbl_placement_policy_audit_log", PlacementPolicyAuditLogSchema);

export default tbl_placement_policy;
