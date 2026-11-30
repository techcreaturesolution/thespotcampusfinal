import mongoose from "mongoose";
import {
  COMPANY_CONTACT_COMMUNICATION_METHODS,
  COMPANY_CONTACT_STATUS,
  COMPANY_CONTACT_TYPES,
} from "../../utils/constants.js";

export const normalizeContactEmail = (email) => {
  if (typeof email !== "string") return "";
  return email.trim().toLowerCase();
};

export const normalizeContactPhone = (phone) => {
  if (typeof phone !== "string") return "";
  const trimmed = phone.trim();
  if (!trimmed) return "";
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "";
  return hasPlus ? `+${digits}` : digits;
};

export const normalizeContactName = (firstName = "", middleName = "", lastName = "") =>
  [firstName, middleName, lastName]
    .map((p) => (typeof p === "string" ? p.trim() : ""))
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .toLowerCase();

const CompanyContactSchema = new mongoose.Schema(
  {
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    first_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    middle_name: {
      type: String,
      trim: true,
      maxlength: 60,
      default: "",
    },
    last_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    display_name: {
      type: String,
      trim: true,
      maxlength: 180,
      default: "",
    },
    normalized_name: {
      type: String,
      trim: true,
      maxlength: 180,
    },
    job_title: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    designation: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    department: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    contact_type: {
      type: String,
      enum: COMPANY_CONTACT_TYPES,
      default: "Recruiter",
      required: true,
    },
    is_primary: {
      type: Boolean,
      default: false,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 160,
    },
    normalized_email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 160,
    },
    alternate_email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 160,
      default: "",
    },
    phone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 25,
    },
    normalized_phone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 25,
    },
    alternate_phone: {
      type: String,
      trim: true,
      maxlength: 25,
      default: "",
    },
    extension: {
      type: String,
      trim: true,
      maxlength: 15,
      default: "",
    },
    preferred_communication_method: {
      type: String,
      enum: COMPANY_CONTACT_COMMUNICATION_METHODS,
      default: "Email",
    },
    status: {
      type: String,
      enum: Object.values(COMPANY_CONTACT_STATUS),
      default: COMPANY_CONTACT_STATUS.ACTIVE,
      required: true,
    },
    is_deleted: {
      type: Boolean,
      default: false,
    },
    archived_at: {
      type: Date,
      default: null,
    },
    archived_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    created_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    updated_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { timestamps: true },
);

CompanyContactSchema.pre("validate", function syncNormalizedFields(next) {
  if (!this.display_name) {
    this.display_name = [this.first_name, this.middle_name, this.last_name]
      .map((s) => (typeof s === "string" ? s.trim() : ""))
      .filter(Boolean)
      .join(" ");
  }
  this.normalized_name = normalizeContactName(this.first_name, this.middle_name, this.last_name);
  if (this.email) this.normalized_email = normalizeContactEmail(this.email);
  if (this.phone) this.normalized_phone = normalizeContactPhone(this.phone);
  if (this.status === COMPANY_CONTACT_STATUS.ARCHIVED) {
    this.is_primary = false;
  }
  next();
});

// Enforces at most one active primary contact per company at database level
CompanyContactSchema.index(
  { company_id: 1, is_primary: 1 },
  {
    unique: true,
    partialFilterExpression: { is_deleted: false, is_primary: true },
  },
);

// Per-company uniqueness on email & phone (allows same person across different companies)
CompanyContactSchema.index(
  { company_id: 1, normalized_email: 1 },
  {
    unique: true,
    partialFilterExpression: { is_deleted: false },
  },
);

CompanyContactSchema.index(
  { company_id: 1, normalized_phone: 1 },
  {
    unique: true,
    partialFilterExpression: { is_deleted: false },
  },
);

CompanyContactSchema.index({ company_id: 1, status: 1, is_deleted: 1, createdAt: -1 });
CompanyContactSchema.index({ company_id: 1, contact_type: 1, status: 1 });
CompanyContactSchema.index({ company_id: 1, normalized_name: 1 });

export default mongoose.models.tbl_company_contact ||
  mongoose.model("tbl_company_contact", CompanyContactSchema);
