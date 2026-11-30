import mongoose from "mongoose";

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
      enum: ["Recruiter"],
      default: "Recruiter",
    },
    profile_image: {
      type: String,
      default: "",
    },
    profile_imagePublicID: {
      type: String,
      default: "",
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
  },
  { timestamps: true },
);

PlatformUserSchema.pre("validate", function normalizeFields(next) {
  if (this.email) {
    const norm = normalizeUserEmail(this.email);
    this.email = norm;
    this.normalized_email = norm;
  }
  next();
});

PlatformUserSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  return obj;
};

export default mongoose.models.tbl_user || mongoose.model("tbl_user", PlatformUserSchema);
