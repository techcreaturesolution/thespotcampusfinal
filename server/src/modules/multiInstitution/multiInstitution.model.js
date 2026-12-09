import mongoose from "mongoose";

const MultiInstitutionCampaignSchema = new mongoose.Schema(
  {
    company_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_company", required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    recruitment_category: { type: String, default: "FULL_TIME" },
    academic_year: { type: String, default: "2026-27" },
    job_ids: { type: [mongoose.Schema.Types.ObjectId], default: [] },
    application_open_at: { type: Date, default: null },
    application_close_at: { type: Date, default: null },
    status: {
      type: String,
      enum: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PUBLISHED", "ACTIVE", "COMPLETED", "CANCELLED", "ARCHIVED"],
      default: "DRAFT",
      index: true,
    },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);

const CampaignInstitutionParticipationSchema = new mongoose.Schema(
  {
    campaign_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_multi_institution_campaign",
      required: true,
      index: true,
    },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", required: true, index: true },
    status: {
      type: String,
      enum: ["INVITED", "PENDING_REVIEW", "APPROVED", "REJECTED", "CHANGES_REQUESTED", "ACTIVE", "WITHDRAWN", "COMPLETED"],
      default: "INVITED",
      index: true,
    },
    eligible_programs: { type: [String], default: [] },
    eligible_branches: { type: [String], default: [] },
    eligible_batches: { type: [String], default: [] },
    drive_schedule: { type: mongoose.Schema.Types.Mixed, default: null },
    tpo_contact_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    remarks: { type: String, default: "" },
    reviewed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    reviewed_at: { type: Date, default: null },
  },
  { timestamps: true },
);

const CampaignAuditLogSchema = new mongoose.Schema(
  {
    campaign_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    actor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

export const tbl_multi_institution_campaign =
  mongoose.models.tbl_multi_institution_campaign ||
  mongoose.model("tbl_multi_institution_campaign", MultiInstitutionCampaignSchema);

export const tbl_campaign_institution_participation =
  mongoose.models.tbl_campaign_institution_participation ||
  mongoose.model("tbl_campaign_institution_participation", CampaignInstitutionParticipationSchema);

export const tbl_campaign_audit_log =
  mongoose.models.tbl_campaign_audit_log ||
  mongoose.model("tbl_campaign_audit_log", CampaignAuditLogSchema);
