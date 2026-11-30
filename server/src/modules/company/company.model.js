import mongoose from "mongoose";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_SIZES,
  COMPANY_TYPES,
  COMPANY_VERIFICATION_STATUS,
  STATUS,
} from "../../utils/constants.js";

export const normalizeCompanyName = (value) => {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, " ").toLowerCase();
};

export const extractCompanyDomain = (websiteOrEmail) => {
  if (typeof websiteOrEmail !== "string") return "";
  const trimmed = websiteOrEmail.trim();
  if (!trimmed) return "";
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    return parsed.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
};

export const normalizeRegistrationNumber = (value) => {
  if (typeof value !== "string") return "";
  return value.trim().replace(/\s+/g, "").toUpperCase();
};

const CompanySchema = new mongoose.Schema(
  {
    company_name: {
      type: String,
      trim: true,
      maxlength: 160,
    },
    normalized_name: {
      type: String,
      trim: true,
      maxlength: 160,
    },
    display_name: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "",
    },
    short_name: {
      type: String,
      trim: true,
      maxlength: 40,
      default: "",
    },
    company_type: {
      type: String,
      enum: COMPANY_TYPES,
      default: "Private",
    },
    industry: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    sector: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    description: {
      type: String,
      trim: true,
      maxlength: 3000,
      default: "",
    },
    company_email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 160,
    },
    official_domain: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 160,
      default: "",
    },
    normalized_domain: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 160,
    },
    company_address: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    company_contact: {
      type: String,
      trim: true,
      maxlength: 30,
    },
    alternate_contact: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    company_website: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    registration_number: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },
    normalized_registration_number: {
      type: String,
      trim: true,
      maxlength: 80,
    },
    company_size: {
      type: String,
      enum: ["", ...COMPANY_SIZES],
      default: "",
    },
    founded_year: {
      type: Number,
      min: 1800,
      max: 2100,
      default: null,
    },
    headquarters: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "",
    },
    country: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },
    state: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },
    city: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },
    postal_code: {
      type: String,
      trim: true,
      maxlength: 20,
      default: "",
    },
    company_logo: {
      type: String,
      default: "",
    },
    company_logoPublicID: {
      type: String,
      default: "",
    },
    company_verified: {
      type: String,
      enum: ["Pending", "Approved", "Rejected", "0", "1"],
      default: COMPANY_VERIFICATION_STATUS.PENDING,
    },
    company_status: {
      type: String,
      default: STATUS.ACTIVE,
    },
    lifecycle_status: {
      type: String,
      enum: Object.values(COMPANY_MASTER_STATUS),
      default: COMPANY_MASTER_STATUS.ACTIVE,
    },
    lifecycle_version: {
      type: Number,
      min: 1,
      default: 1,
    },
    lifecycle_reason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    lifecycle_updated_at: {
      type: Date,
      default: Date.now,
    },
    lifecycle_updated_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    lifecycle_updated_by_role: {
      type: String,
      trim: true,
      default: "",
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    institute_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
      },
    ],
    company_password: {
      type: String,
    },
    role: {
      type: String,
      default: "Company",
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
    restored_at: {
      type: Date,
      default: null,
    },
    restored_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    restored_reason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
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

CompanySchema.pre("save", function syncNormalizedIdentity(next) {
  if (this.company_name) {
    this.normalized_name = normalizeCompanyName(this.company_name);
    if (!this.display_name) this.display_name = this.company_name.trim();
  }
  const domainSource = this.official_domain || this.company_website;
  const extracted = extractCompanyDomain(domainSource);
  if (extracted) {
    this.normalized_domain = extracted;
    if (!this.official_domain) this.official_domain = extracted;
  }
  if (this.registration_number) {
    this.normalized_registration_number = normalizeRegistrationNumber(this.registration_number);
  }
  if (!this.lifecycle_status) {
    this.lifecycle_status =
      this.company_status === STATUS.DEACTIVE || this.company_status === "Inactive"
        ? COMPANY_MASTER_STATUS.INACTIVE
        : COMPANY_MASTER_STATUS.ACTIVE;
  }
  if (this.is_deleted && this.lifecycle_status === COMPANY_MASTER_STATUS.ACTIVE) {
    this.lifecycle_status = COMPANY_MASTER_STATUS.ARCHIVED;
  }
  next();
});

CompanySchema.index(
  { normalized_name: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_deleted: false,
      normalized_name: { $type: "string" },
    },
  },
);

CompanySchema.index(
  { normalized_registration_number: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_deleted: false,
      normalized_registration_number: { $type: "string" },
    },
  },
);

CompanySchema.index(
  { normalized_domain: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_deleted: false,
      normalized_domain: { $type: "string" },
    },
  },
);

CompanySchema.index({ lifecycle_status: 1, company_verified: 1, createdAt: -1 });
CompanySchema.index({ is_deleted: 1, lifecycle_status: 1, company_verified: 1, createdAt: -1 });
CompanySchema.index({ company_verified: 1, lifecycle_status: 1, company_name: 1, _id: 1 });
CompanySchema.index({ institute_id: 1, lifecycle_status: 1, updatedAt: -1 });
CompanySchema.index({ lifecycle_status: 1, updatedAt: -1 });
CompanySchema.index({ industry: 1, company_type: 1, lifecycle_status: 1 });
CompanySchema.index({ country: 1, state: 1, city: 1 });

CompanySchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.company_password;
  return obj;
};

export default mongoose.models.tbl_company || mongoose.model("tbl_company", CompanySchema);
