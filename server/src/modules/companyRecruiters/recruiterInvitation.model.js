import mongoose from "mongoose";
import {
  RECRUITER_INVITATION_STATUS,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_ROLES,
} from "../../utils/constants.js";

const VALID_PERMISSIONS = new Set(Object.values(RECRUITER_PERMISSIONS));

const RecruiterInvitationSchema = new mongoose.Schema(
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
    contact_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_contact",
      default: null,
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
    invitee_name: {
      type: String,
      trim: true,
      maxlength: 140,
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
    token_hash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    status: {
      type: String,
      enum: Object.values(RECRUITER_INVITATION_STATUS),
      default: RECRUITER_INVITATION_STATUS.PENDING,
      required: true,
    },
    expires_at: {
      type: Date,
      required: true,
    },
    resend_count: {
      type: Number,
      default: 0,
    },
    last_sent_at: {
      type: Date,
      default: Date.now,
    },
    invited_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    accepted_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    accepted_at: {
      type: Date,
      default: null,
    },
    revoked_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    revoked_at: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

RecruiterInvitationSchema.pre("validate", function normalizeFields(next) {
  if (this.email) {
    const norm = this.email.trim().toLowerCase();
    this.email = norm;
    this.normalized_email = norm;
  }
  if (!Array.isArray(this.permissions) || this.permissions.length === 0) {
    this.permissions = [...(RECRUITER_ROLE_DEFAULT_PERMISSIONS[this.recruiter_role] || [])];
  } else {
    this.permissions = [...new Set(this.permissions.filter((p) => VALID_PERMISSIONS.has(p)))];
  }
  next();
});

// Prevent multiple active pending invitations for the same company + email
RecruiterInvitationSchema.index(
  { company_id: 1, normalized_email: 1 },
  {
    unique: true,
    partialFilterExpression: { status: RECRUITER_INVITATION_STATUS.PENDING },
  },
);

RecruiterInvitationSchema.index({ company_id: 1, status: 1, createdAt: -1 });
RecruiterInvitationSchema.index({ normalized_email: 1, status: 1 });

export default mongoose.models.tbl_recruiter_invitation ||
  mongoose.model("tbl_recruiter_invitation", RecruiterInvitationSchema);
