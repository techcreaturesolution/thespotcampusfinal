import mongoose from "mongoose";

const MentorProfileSchema = new mongoose.Schema(
  {
    alumni_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_alumni_profile", required: true, unique: true, index: true },
    user_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", required: true, index: true },
    designation: { type: String, default: "", trim: true },
    current_company: { type: String, default: "", trim: true },
    industry: { type: String, default: "", trim: true, index: true },
    experience_years: { type: Number, default: 0, min: 0 },
    technical_skills: { type: [String], default: [] },
    areas_of_expertise: { type: [String], default: [] },
    guidance_topics: { type: [String], default: [] },
    preferred_departments: { type: [String], default: [] },
    preferred_graduation_years: { type: [Number], default: [] },
    languages: { type: [String], default: ["English"] },
    preferred_mode: { type: String, enum: ["ONLINE", "OFFLINE", "HYBRID"], default: "ONLINE" },
    weekly_availability: { type: [mongoose.Schema.Types.Mixed], default: [] },
    max_active_mentees: { type: Number, default: 3, min: 1, max: 20 },
    active_mentees_count: { type: Number, default: 0, min: 0 },
    introduction: { type: String, default: "", maxlength: 2000 },
    visibility: { type: String, enum: ["INSTITUTE_ONLY", "PUBLIC", "PRIVATE"], default: "INSTITUTE_ONLY" },
    status: {
      type: String,
      enum: ["PENDING_APPROVAL", "ACTIVE", "INACTIVE", "SUSPENDED"],
      default: "PENDING_APPROVAL",
      index: true,
    },
    status_history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);

const MentorshipAssignmentSchema = new mongoose.Schema(
  {
    mentor_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mentor_profile", required: true, index: true },
    alumni_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_alumni_profile", required: true, index: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    request_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_alumni_mentorship", default: null },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    assigned_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    assigned_at: { type: Date, default: Date.now },
    duration_weeks: { type: Number, default: 12, min: 1 },
    status: { type: String, enum: ["ACTIVE", "COMPLETED", "TERMINATED", "REASSIGNED"], default: "ACTIVE", index: true },
    assignment_history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);

const MentorshipGoalSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mentorship_assignment", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    category: {
      type: String,
      enum: [
        "CAREER_PLANNING",
        "RESUME_IMPROVEMENT",
        "INTERVIEW_PREP",
        "TECHNICAL_SKILLS",
        "COMMUNICATION",
        "INDUSTRY_KNOWLEDGE",
        "NETWORKING",
        "HIGHER_EDUCATION",
        "ENTREPRENEURSHIP",
        "JOB_SEARCH",
      ],
      default: "CAREER_PLANNING",
    },
    target_date: { type: Date, default: null },
    priority: { type: String, enum: ["LOW", "MEDIUM", "HIGH"], default: "MEDIUM" },
    owner_role: { type: String, enum: ["STUDENT", "MENTOR", "BOTH"], default: "STUDENT" },
    status: {
      type: String,
      enum: ["NOT_STARTED", "IN_PROGRESS", "UNDER_REVIEW", "COMPLETED", "ON_HOLD", "CANCELLED"],
      default: "NOT_STARTED",
    },
    milestones: { type: [mongoose.Schema.Types.Mixed], default: [] },
    completion_remarks: { type: String, default: "" },
    review_history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);

const MentorshipSessionSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mentorship_assignment", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    scheduled_at: { type: Date, required: true, index: true },
    duration_minutes: { type: Number, default: 45, min: 15 },
    timezone: { type: String, default: "Asia/Kolkata" },
    mode: { type: String, enum: ["ONLINE", "OFFLINE"], default: "ONLINE" },
    meeting_link_or_location: { type: String, default: "" },
    agenda: { type: String, default: "" },
    status: { type: String, enum: ["SCHEDULED", "RESCHEDULED", "COMPLETED", "CANCELLED"], default: "SCHEDULED" },
    topics_discussed: { type: [String], default: [] },
    guidance_provided: { type: String, default: "" },
    action_items: { type: [mongoose.Schema.Types.Mixed], default: [] },
    follow_up_date: { type: Date, default: null },
    student_progress_notes: { type: String, default: "" },
    confidential_mentor_notes: { type: String, default: "" },
    share_mentor_notes: { type: Boolean, default: false },
    edit_history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true },
);

const MentorshipFeedbackSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mentorship_assignment", required: true, index: true },
    session_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mentorship_session", default: null },
    institute_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    author_user_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    author_role: { type: String, enum: ["STUDENT", "MENTOR", "COORDINATOR"], required: true },
    ratings: { type: mongoose.Schema.Types.Mixed, default: {} },
    comments: { type: String, default: "", maxlength: 2000 },
    is_confidential: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const tbl_mentor_profile =
  mongoose.models.tbl_mentor_profile || mongoose.model("tbl_mentor_profile", MentorProfileSchema);
export const tbl_mentorship_assignment =
  mongoose.models.tbl_mentorship_assignment || mongoose.model("tbl_mentorship_assignment", MentorshipAssignmentSchema);
export const tbl_mentorship_goal =
  mongoose.models.tbl_mentorship_goal || mongoose.model("tbl_mentorship_goal", MentorshipGoalSchema);
export const tbl_mentorship_session =
  mongoose.models.tbl_mentorship_session || mongoose.model("tbl_mentorship_session", MentorshipSessionSchema);
export const tbl_mentorship_feedback =
  mongoose.models.tbl_mentorship_feedback || mongoose.model("tbl_mentorship_feedback", MentorshipFeedbackSchema);

export default tbl_mentor_profile;
