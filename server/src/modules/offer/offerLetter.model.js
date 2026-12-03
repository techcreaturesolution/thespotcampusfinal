import mongoose from "mongoose";
import { OFFER_LETTER_STATUS } from "../../utils/constants.js";

const OfferLetterTemplateSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    version: { type: Number, default: 1, min: 1 },
    is_active: { type: Boolean, default: true },
    html_template: { type: String, required: true },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

OfferLetterTemplateSchema.index({ institute_id: 1, is_active: 1, version: -1 });

export const tbl_offer_letter_template = mongoose.model(
  "tbl_offer_letter_template",
  OfferLetterTemplateSchema,
);

const OfferLetterSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
    },
    offer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_offer",
      required: true,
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
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
    },
    letter_number: { type: String, required: true, trim: true },
    template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_offer_letter_template",
      default: null,
    },
    template_version: { type: Number, default: 1, min: 1 },
    version: { type: Number, default: 1, min: 1 },
    is_current: { type: Boolean, default: true },
    status: {
      type: String,
      enum: Object.values(OFFER_LETTER_STATUS),
      default: OFFER_LETTER_STATUS.GENERATED,
    },
    regeneration_reason: { type: String, default: "", trim: true, maxlength: 1000 },
    rendered_html: { type: String, required: true },
    offer_snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    package_snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    // Document & storage metadata (private storage_key; never public URL)
    file_name: { type: String, required: true, trim: true },
    mime_type: { type: String, default: "application/pdf", trim: true },
    storage_key: { type: String, required: true, trim: true },
    file_size: { type: Number, default: 0, min: 0 },
    checksum_sha256: { type: String, required: true, trim: true },
    generated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    issued_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    generated_at: { type: Date, default: Date.now },
    approved_at: { type: Date, default: null },
    issued_at: { type: Date, default: null },
    viewed_at: { type: Date, default: null },
    responded_at: { type: Date, default: null },
    expiry_date: { type: Date, default: null },
    idempotency_key: { type: String, default: undefined },
  },
  { timestamps: true },
);

OfferLetterSchema.index({ institute_id: 1, letter_number: 1 }, { unique: true });
OfferLetterSchema.index({ offer_id: 1, version: -1 }, { unique: true });
OfferLetterSchema.index({ offer_id: 1, is_current: 1 });
OfferLetterSchema.index({ student_id: 1, status: 1 });
OfferLetterSchema.index({ idempotency_key: 1 }, { unique: true, sparse: true });

export default mongoose.model("tbl_offer_letter", OfferLetterSchema);
