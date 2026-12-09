import mongoose from "mongoose";

const AlumniProfileSchema = new mongoose.Schema(
  {
    user_id: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true, index: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", default: null },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", required: true, index: true },
    full_name: { type: String, required: true, trim: true },
    department: { type: String, default: "" },
    branch: { type: String, default: "" },
    degree: { type: String, default: "" },
    graduation_year: { type: Number, default: null, index: true },
    passing_batch: { type: String, default: "" },
    professional_email: { type: String, default: "" },
    current_location: { type: String, default: "" },
    bio: { type: String, default: "", maxlength: 2000 },
    linkedin_url: { type: String, default: "" },
    portfolio_url: { type: String, default: "" },
    visibility: { type: String, enum: ["PUBLIC", "INSTITUTE_ONLY", "PRIVATE"], default: "INSTITUTE_ONLY" },
    hide_contact_details: { type: Boolean, default: true },
    verification_status: {
      type: String,
      enum: ["PENDING_VERIFICATION", "VERIFIED", "REJECTED", "REQUIRES_INFO", "SUSPENDED"],
      default: "PENDING_VERIFICATION",
      index: true,
    },
    verification_history: { type: [mongoose.Schema.Types.Mixed], default: [] },
    is_mentor: { type: Boolean, default: false, index: true },
    mentor_expertise: { type: [String], default: [] },
    mentor_capacity: { type: Number, default: 3, min: 1 },
    career_history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);

const AlumniConnectionSchema = new mongoose.Schema(
  {
    requester_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    recipient_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    status: { type: String, enum: ["PENDING", "ACCEPTED", "REJECTED", "BLOCKED"], default: "PENDING" },
  },
  { timestamps: true },
);

const AlumniMentorshipSchema = new mongoose.Schema(
  {
    mentor_alumni_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_alumni_profile", required: true, index: true },
    mentee_student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    topic: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["REQUESTED", "PENDING_REVIEW", "APPROVED", "ASSIGNED", "ACTIVE", "COMPLETED", "DECLINED", "CANCELLED"],
      default: "REQUESTED",
    },
    feedback: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

const AlumniReferralSchema = new mongoose.Schema(
  {
    alumni_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_alumni_profile", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    company_name: { type: String, required: true, trim: true },
    job_title: { type: String, required: true, trim: true },
    job_description: { type: String, default: "" },
    application_deadline: { type: Date, default: null },
    status: { type: String, enum: ["PENDING_TPO_REVIEW", "APPROVED", "REJECTED"], default: "PENDING_TPO_REVIEW" },
  },
  { timestamps: true },
);

export const tbl_alumni_profile =
  mongoose.models.tbl_alumni_profile || mongoose.model("tbl_alumni_profile", AlumniProfileSchema);
export const tbl_alumni_connection =
  mongoose.models.tbl_alumni_connection || mongoose.model("tbl_alumni_connection", AlumniConnectionSchema);
export const tbl_alumni_mentorship =
  mongoose.models.tbl_alumni_mentorship || mongoose.model("tbl_alumni_mentorship", AlumniMentorshipSchema);
export const tbl_alumni_referral =
  mongoose.models.tbl_alumni_referral || mongoose.model("tbl_alumni_referral", AlumniReferralSchema);

export default tbl_alumni_profile;
