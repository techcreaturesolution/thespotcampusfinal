import mongoose from "mongoose";

const DmsCategorySchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", required: true, index: true },
    name: { type: String, required: true, trim: true },
    group: {
      type: String,
      enum: ["STUDENT", "PLACEMENT", "TRAINING", "ALUMNI_MENTORSHIP", "INSTITUTIONAL"],
      required: true,
    },
    requires_reverification_on_replace: { type: Boolean, default: true },
    is_active: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const DmsVersionSchema = new mongoose.Schema(
  {
    document_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_document", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    version_number: { type: Number, required: true, min: 1 },
    storage_key: { type: String, required: true },
    checksum: { type: String, default: "" },
    change_description: { type: String, default: "" },
    uploaded_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    is_current: { type: Boolean, default: true },
  },
  { timestamps: true },
);

const DmsVerificationSchema = new mongoose.Schema(
  {
    document_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_document", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    status: {
      type: String,
      enum: ["DRAFT", "SUBMITTED", "UNDER_REVIEW", "VERIFIED", "REJECTED", "CORRECTION_REQUESTED", "EXPIRED", "ARCHIVED"],
      default: "SUBMITTED",
      index: true,
    },
    verifier_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    remarks: { type: String, default: "" },
    verified_at: { type: Date, default: null },
    expiry_date: { type: Date, default: null, index: true },
    history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);

const DmsAccessGrantSchema = new mongoose.Schema(
  {
    document_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_document", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    granted_to_user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    granted_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    purpose: { type: String, default: "" },
    permissions: { type: [String], default: ["VIEW", "DOWNLOAD"] },
    expires_at: { type: Date, default: null },
    revoked_at: { type: Date, default: null },
    is_active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

const DmsAuditLogSchema = new mongoose.Schema(
  {
    document_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_document", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    actor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

export const tbl_dms_category =
  mongoose.models.tbl_dms_category || mongoose.model("tbl_dms_category", DmsCategorySchema);
export const tbl_dms_version =
  mongoose.models.tbl_dms_version || mongoose.model("tbl_dms_version", DmsVersionSchema);
export const tbl_dms_verification =
  mongoose.models.tbl_dms_verification || mongoose.model("tbl_dms_verification", DmsVerificationSchema);
export const tbl_dms_access_grant =
  mongoose.models.tbl_dms_access_grant || mongoose.model("tbl_dms_access_grant", DmsAccessGrantSchema);
export const tbl_dms_audit_log =
  mongoose.models.tbl_dms_audit_log || mongoose.model("tbl_dms_audit_log", DmsAuditLogSchema);
