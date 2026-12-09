import mongoose from "mongoose";

const EamRolePermissionSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    role_name: { type: String, required: true, trim: true, index: true },
    permissions: { type: [String], default: [] },
    updated_by: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

const EamAccessPolicySchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    version: { type: Number, default: 1 },
    mfa_required_roles: { type: [String], default: ["SuperAdmin", "Admin"] },
    session_timeout_minutes: { type: Number, default: 480, min: 15 },
    idle_timeout_minutes: { type: Number, default: 60, min: 5 },
    invitation_expiry_hours: { type: Number, default: 72, min: 1 },
    updated_by: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

const EamDelegationSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    grantor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    grantee_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    scopes: { type: [String], required: true },
    reason: { type: String, required: true },
    starts_at: { type: Date, default: Date.now },
    expires_at: { type: Date, required: true, index: true },
    status: { type: String, enum: ["ACTIVE", "EXPIRED", "REVOKED"], default: "ACTIVE", index: true },
    revoked_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

const EamAccessReviewSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    target_user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    reviewer_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    decision: { type: String, enum: ["APPROVED", "MODIFIED", "REVOKED"], required: true },
    reason: { type: String, default: "" },
  },
  { timestamps: true },
);

const EamAuditLogSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    actor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    target_id: { type: String, default: "" },
    outcome: { type: String, enum: ["SUCCESS", "DENIED"], default: "SUCCESS" },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

export const tbl_eam_role_permission =
  mongoose.models.tbl_eam_role_permission || mongoose.model("tbl_eam_role_permission", EamRolePermissionSchema);
export const tbl_eam_access_policy =
  mongoose.models.tbl_eam_access_policy || mongoose.model("tbl_eam_access_policy", EamAccessPolicySchema);
export const tbl_eam_delegation =
  mongoose.models.tbl_eam_delegation || mongoose.model("tbl_eam_delegation", EamDelegationSchema);
export const tbl_eam_access_review =
  mongoose.models.tbl_eam_access_review || mongoose.model("tbl_eam_access_review", EamAccessReviewSchema);
export const tbl_eam_audit_log =
  mongoose.models.tbl_eam_audit_log || mongoose.model("tbl_eam_audit_log", EamAuditLogSchema);
