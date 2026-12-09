import mongoose from "mongoose";

const EnterpriseApiClientSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    company_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_company", default: null, index: true },
    environment: { type: String, enum: ["DEVELOPMENT", "STAGING", "PRODUCTION"], default: "DEVELOPMENT" },
    status: { type: String, enum: ["PENDING", "ACTIVE", "SUSPENDED", "REVOKED"], default: "PENDING", index: true },
    scopes: { type: [String], default: [] },
    rate_limit_per_minute: { type: Number, default: 60, min: 1 },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

const EnterpriseApiCredentialSchema = new mongoose.Schema(
  {
    client_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_enterprise_api_client", required: true, index: true },
    key_prefix: { type: String, required: true },
    secret_hash: { type: String, required: true, select: false },
    status: { type: String, enum: ["ACTIVE", "ROTATED", "REVOKED", "EXPIRED"], default: "ACTIVE", index: true },
    expires_at: { type: Date, default: null },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

const EnterpriseWebhookSchema = new mongoose.Schema(
  {
    client_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_enterprise_api_client", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    url: { type: String, required: true },
    events: { type: [String], default: [] },
    signing_secret_hash: { type: String, required: true, select: false },
    is_active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const EnterpriseApiAuditLogSchema = new mongoose.Schema(
  {
    client_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    actor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

export const tbl_enterprise_api_client =
  mongoose.models.tbl_enterprise_api_client ||
  mongoose.model("tbl_enterprise_api_client", EnterpriseApiClientSchema);
export const tbl_enterprise_api_credential =
  mongoose.models.tbl_enterprise_api_credential ||
  mongoose.model("tbl_enterprise_api_credential", EnterpriseApiCredentialSchema);
export const tbl_enterprise_webhook =
  mongoose.models.tbl_enterprise_webhook ||
  mongoose.model("tbl_enterprise_webhook", EnterpriseWebhookSchema);
export const tbl_enterprise_api_audit_log =
  mongoose.models.tbl_enterprise_api_audit_log ||
  mongoose.model("tbl_enterprise_api_audit_log", EnterpriseApiAuditLogSchema);
