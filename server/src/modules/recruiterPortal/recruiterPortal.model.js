import mongoose from "mongoose";

const RecruiterCompanyMembershipSchema = new mongoose.Schema(
  {
    user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    company_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_company", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", required: true, index: true },
    team_role: {
      type: String,
      enum: ["COMPANY_ADMIN", "RECRUITER", "INTERVIEWER", "HIRING_MANAGER", "READ_ONLY_VIEWER"],
      default: "RECRUITER",
    },
    permissions: {
      type: [String],
      default: ["VIEW_APPLICATIONS", "SUBMIT_FEEDBACK"],
    },
    status: {
      type: String,
      enum: ["ACTIVE", "SUSPENDED", "DEACTIVATED"],
      default: "ACTIVE",
      index: true,
    },
  },
  { timestamps: true },
);

const RecruiterActivityLogSchema = new mongoose.Schema(
  {
    company_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    actor_user_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    target_type: { type: String, default: "" },
    target_id: { type: String, default: "" },
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

export const tbl_recruiter_company_membership =
  mongoose.models.tbl_recruiter_company_membership ||
  mongoose.model("tbl_recruiter_company_membership", RecruiterCompanyMembershipSchema);

export const tbl_recruiter_activity_log =
  mongoose.models.tbl_recruiter_activity_log ||
  mongoose.model("tbl_recruiter_activity_log", RecruiterActivityLogSchema);
