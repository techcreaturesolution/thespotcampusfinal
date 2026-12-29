import mongoose from "mongoose";

export const CAREER_EVENT_CATEGORIES = Object.freeze([
  "CAMPUS_PLACEMENT_DRIVE",
  "CAREER_FAIR",
  "RECRUITMENT_EVENT",
  "INDUSTRY_INTERACTION",
  "GUEST_LECTURE",
  "CAREER_GUIDANCE_SESSION",
  "TECHNICAL_WORKSHOP",
  "RESUME_BUILDING_WORKSHOP",
  "MOCK_INTERVIEW_EVENT",
  "ALUMNI_INTERACTION",
  "NETWORKING_EVENT",
  "HACKATHON",
  "COMPETITION",
]);

const CareerEventSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", maxlength: 4000 },
    category: { type: String, default: "CAREER_FAIR" },
    status: {
      type: String,
      enum: ["DRAFT", "PUBLISHED", "CANCELLED", "ARCHIVED"],
      default: "DRAFT",
      index: true,
    },
    event_date: { type: Date, required: true, index: true },
    start_time: { type: String, default: "10:00" },
    end_time: { type: String, default: "13:00" },
    registration_open_at: { type: Date, default: null },
    registration_close_at: { type: Date, default: null },
    venue: { type: String, default: "" },
    online_meeting_url: { type: String, default: "" },
    capacity: { type: Number, default: 100, min: 1 },
    waitlist_enabled: { type: Boolean, default: true },
    visibility: { type: String, enum: ["INSTITUTE", "DEPARTMENT", "BATCH"], default: "INSTITUTE" },
    eligibility: {
      departments: { type: [String], default: [] },
      branches: { type: [String], default: [] },
      academic_years: { type: [String], default: [] },
      batches: { type: [String], default: [] },
      min_cgpa: { type: Number, default: 0 },
      max_backlogs: { type: Number, default: 99 },
    },
    organizers: { type: [mongoose.Schema.Types.Mixed], default: [] },
    companies: { type: [mongoose.Schema.Types.Mixed], default: [] },
    approval_history: { type: [mongoose.Schema.Types.Mixed], default: [] },
    organizer_feedback: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

const CareerEventRegistrationSchema = new mongoose.Schema(
  {
    event_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_career_event",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["REGISTERED", "WAITLISTED", "CANCELLED", "ATTENDED", "ABSENT"],
      default: "REGISTERED",
      index: true,
    },
    registered_at: { type: Date, default: Date.now },
    cancelled_at: { type: Date, default: null },
    attendance_marked_at: { type: Date, default: null },
    attendance_marked_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    student_feedback: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

export const tbl_career_event =
  mongoose.models.tbl_career_event ||
  mongoose.model("tbl_career_event", CareerEventSchema);

export const tbl_career_event_registration =
  mongoose.models.tbl_career_event_registration ||
  mongoose.model("tbl_career_event_registration", CareerEventRegistrationSchema);

export default tbl_career_event;
