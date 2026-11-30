import mongoose from "mongoose";
import {
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_ROLES,
  RECRUITER_STATUS,
} from "../../utils/constants.js";

const VALID_PERMISSIONS = new Set(Object.values(RECRUITER_PERMISSIONS));

const CompanyRecruiterSchema = new mongoose.Schema(
  {
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      required: true,
      index: true,
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    user_model: {
      type: String,
      enum: ["tbl_user", "tbl_company"],
      default: "tbl_user",
      required: true,
    },
    contact_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_contact",
      default: null,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    recruiter_role: {
      type: String,
      enum: RECRUITER_ROLES,
      default: "RECRUITER",
      required: true,
    },
    permissions: {
      type: [String],
      default: undefined,
      validate: {
        validator: (arr) => !Array.isArray(arr) || arr.every((p) => VALID_PERMISSIONS.has(p)),
        message: "Invalid recruiter permission value",
      },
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
    status: {
      type: String,
      enum: Object.values(RECRUITER_STATUS),
      default: RECRUITER_STATUS.ACTIVE,
      required: true,
    },
    is_primary: {
      type: Boolean,
      default: false,
    },
    invitation_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_recruiter_invitation",
      default: null,
    },
    joined_at: {
      type: Date,
      default: Date.now,
    },
    activated_at: {
      type: Date,
      default: Date.now,
    },
    deactivated_at: {
      type: Date,
      default: null,
    },
    suspended_at: {
      type: Date,
      default: null,
    },
    removed_at: {
      type: Date,
      default: null,
    },
    is_deleted: {
      type: Boolean,
      default: false,
    },
    created_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    updated_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    removed_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { timestamps: true },
);

CompanyRecruiterSchema.pre("validate", function syncDefaults(next) {
  if (!Array.isArray(this.permissions) || this.permissions.length === 0) {
    this.permissions = [...(RECRUITER_ROLE_DEFAULT_PERMISSIONS[this.recruiter_role] || [])];
  } else {
    this.permissions = [...new Set(this.permissions.filter((p) => VALID_PERMISSIONS.has(p)))];
  }
  if (this.status === RECRUITER_STATUS.REMOVED) {
    this.is_primary = false;
    this.is_deleted = true;
    if (!this.removed_at) this.removed_at = new Date();
  } else if (this.status !== RECRUITER_STATUS.ACTIVE) {
    this.is_primary = false;
  }
  next();
});

// Prevent duplicate non-removed associations between the same company & canonical user
CompanyRecruiterSchema.index(
  { company_id: 1, user_id: 1 },
  {
    unique: true,
    partialFilterExpression: { is_deleted: false },
  },
);

// Enforce at most one active primary recruiter per company at database level
CompanyRecruiterSchema.index(
  { company_id: 1, is_primary: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_deleted: false,
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: true,
    },
  },
);

CompanyRecruiterSchema.index({ company_id: 1, status: 1, is_primary: 1 });
CompanyRecruiterSchema.index({ company_id: 1, status: 1, is_deleted: 1, createdAt: -1 });
CompanyRecruiterSchema.index({ company_id: 1, recruiter_role: 1, status: 1 });
CompanyRecruiterSchema.index({ user_id: 1, status: 1, is_deleted: 1 });
CompanyRecruiterSchema.index({ contact_id: 1 });

export default mongoose.models.tbl_company_recruiter ||
  mongoose.model("tbl_company_recruiter", CompanyRecruiterSchema);
