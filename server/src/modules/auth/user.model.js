import mongoose from "mongoose";
import {
  LEGACY_TO_CANONICAL_ROLE,
  normalizeRole,
} from "../../rbac/roleRegistry.js";

export const normalizeUserEmail = (email) => {
  if (typeof email !== "string") return "";
  return email.trim().toLowerCase();
};

/**
 * Canonical platform user identity for individual accounts (e.g. Company Recruiters).
 * Intentionally excludes company_id, recruiter_role, and company permissions so
 * company associations remain decoupled and historical audit attribution persists
 * even after company membership removal.
 */
const PlatformUserSchema = new mongoose.Schema(
  {
    full_name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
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
      unique: true,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 25,
      default: "",
    },
    password: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: Object.keys(LEGACY_TO_CANONICAL_ROLE),
      default: "Recruiter",
    },
    canonical_role: {
      type: String,
      default: null,
    },
    legacy_role: {
      type: String,
      default: null,
    },
    permissions: {
      type: [String],
      default: [],
    },
    university_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_university",
      default: null,
    },
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    department_ids: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: "tbl_branch",
      default: [],
    },
    assigned_batches: {
      type: [String],
      default: [],
    },
    assigned_student_ids: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: "tbl_student",
      default: [],
    },
    assigned_exam_ids: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: "tbl_exam",
      default: [],
    },
    assigned_interview_ids: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: "tbl_interview",
      default: [],
    },
    migration_meta: {
      migrated_from_role: { type: String, default: null },
      migrated_at: { type: Date, default: null },
      migration_id: { type: String, default: null },
    },
    profile_image: {
      type: String,
      default: "",
    },
    profile_imagePublicID: {
      type: String,
      default: "",
    },
    designation: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },
    bio: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    linkedin_url: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    profile_setup_completed: {
      type: Boolean,
      default: false,
    },
    is_active: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ["Active", "Inactive", "Suspended"],
      default: "Active",
    },
    email_verified: {
      type: Boolean,
      default: false,
    },
    last_login_at: {
      type: Date,
      default: null,
    },
    created_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    provisioning_mode: {
      type: String,
      enum: ["DIRECT_PASSWORD", "INVITATION", "LEGACY_MIGRATION"],
      default: "DIRECT_PASSWORD",
    },
    invite_token_hash: {
      type: String,
      default: null,
      select: false,
    },
    invite_expires_at: {
      type: Date,
      default: null,
    },
    invite_used_at: {
      type: Date,
      default: null,
    },
    invite_sent_at: {
      type: Date,
      default: null,
    },
    status_reason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    status_updated_at: {
      type: Date,
      default: null,
    },
    status_updated_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { timestamps: true },
);

PlatformUserSchema.pre("validate", function normalizeFields(next) {
  if (this.email) {
    const norm = normalizeUserEmail(this.email);
    this.email = norm;
    this.normalized_email = norm;
  }
  if (this.role) {
    const canonical = normalizeRole(this.role);
    if (canonical) {
      this.canonical_role = canonical;
      if (!this.legacy_role && canonical !== this.role) {
        this.legacy_role = this.role;
      }
    }
  }
  next();
});

PlatformUserSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  return obj;
};

export default mongoose.models.tbl_user || mongoose.model("tbl_user", PlatformUserSchema);
