import mongoose from "mongoose";
import {
  PLACEMENT_DRIVE_MODES,
  PLACEMENT_DRIVE_STATUS,
  PLACEMENT_DRIVE_TYPES,
} from "../../utils/constants.js";

const DriveLocationSchema = new mongoose.Schema(
  {
    venue: { type: String, trim: true, maxlength: 200, default: "" },
    address: { type: String, trim: true, maxlength: 500, default: "" },
    city: { type: String, trim: true, maxlength: 100, default: "" },
    state: { type: String, trim: true, maxlength: 100, default: "" },
  },
  { _id: false },
);

const DriveRegistrationSchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    status: {
      type: String,
      enum: [
        "REGISTERED",
        "INVITED",
        "JOINED",
        "PARTICIPATED",
        "ABSENT",
        "COMPLETED",
        "SHORTLISTED",
        "SELECTED",
        "REJECTED",
        "WITHDRAWN",
      ],
      default: "REGISTERED",
    },
    invited_at: { type: Date, default: null },
    invited_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    invitation_status: {
      type: String,
      enum: ["", "PENDING", "SENT", "VIEWED", "ACCEPTED", "DECLINED", "EXPIRED", "REVOKED"],
      default: "",
    },
    invitation_responded_at: { type: Date, default: null },
    invitation_expires_at: { type: Date, default: null },
    invitation_resent_at: { type: Date, default: null },
    invitation_revoked_at: { type: Date, default: null },
    invitation_revoke_reason: { type: String, trim: true, maxlength: 500, default: "" },
    registered_at: { type: Date, default: null },
    withdrawn_at: { type: Date, default: null },
    withdrawal_reason: { type: String, trim: true, maxlength: 500, default: "" },
    joined_at: { type: Date, default: null },
    attendance_status: {
      type: String,
      enum: ["", "PRESENT", "ABSENT", "LATE", "EXCUSED", "PARTICIPATED"],
      default: "",
    },
    attendance_marked_at: { type: Date, default: null },
    attendance_marked_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    attendance_notes: { type: String, trim: true, maxlength: 500, default: "" },
    attendance_correction_reason: { type: String, trim: true, maxlength: 500, default: "" },
    attendance_updated_at: { type: Date, default: null },
    current_stage: { type: String, trim: true, maxlength: 100, default: "" },
    current_stage_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    stage_outcome: {
      type: String,
      enum: ["PENDING", "PASSED", "FAILED", "REJECTED", "SELECTED", "WITHDRAWN", "SKIPPED"],
      default: "PENDING",
    },
    stage_history: {
      type: [
        new mongoose.Schema(
          {
            stage_id: { type: mongoose.Schema.Types.ObjectId, default: null },
            stage_name: { type: String, trim: true, maxlength: 100, default: "" },
            stage_key: { type: String, trim: true, maxlength: 100, default: "" },
            previous_stage: { type: String, trim: true, maxlength: 100, default: "" },
            outcome: { type: String, trim: true, maxlength: 40, default: "PENDING" },
            actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
            actor_role: { type: String, trim: true, maxlength: 40, default: "" },
            reason: { type: String, trim: true, maxlength: 500, default: "" },
            timestamp: { type: Date, default: Date.now },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
    outcome: {
      type: String,
      enum: ["PENDING", "SELECTED", "REJECTED", "WITHDRAWN"],
      default: "PENDING",
    },
    applied_job_ids: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_jobpost" }],
      default: [],
    },
  },
  { _id: false },
);

const RecruitmentStageSchema = new mongoose.Schema(
  {
    stage_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: () => new mongoose.Types.ObjectId(),
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    key: { type: String, trim: true, uppercase: true, maxlength: 100, default: "" },
    order: { type: Number, required: true, min: 1 },
    type: {
      type: String,
      enum: [
        "REGISTRATION",
        "SCREENING",
        "ASSESSMENT",
        "APTITUDE",
        "MCQ",
        "CODING",
        "TECHNICAL_INTERVIEW",
        "HR_INTERVIEW",
        "GROUP_DISCUSSION",
        "DOCUMENT_VERIFICATION",
        "FINAL_SELECTION",
        "OFFER",
        "JOINING",
        "CUSTOM",
      ],
      default: "CUSTOM",
    },
    active: { type: Boolean, default: true },
    required: { type: Boolean, default: false },
    requires_attendance: { type: Boolean, default: false },
    is_eliminatory: { type: Boolean, default: true },
    interview_mode: {
      type: String,
      enum: ["video_conference", "in_person", "phone", "none"],
      default: "none",
    },
    duration_minutes: { type: Number, default: 60, min: 1 },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    status: {
      type: String,
      enum: ["draft", "pending", "active", "completed", "cancelled", "archived"],
      default: "active",
    },
    is_archived: { type: Boolean, default: false },
    scheduled_start_at: { type: Date, default: null },
    scheduled_end_at: { type: Date, default: null },
    aptitude_exam_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_exam", default: null },
    passing_score: { type: Number, default: 0, min: 0 },
    max_score: { type: Number, default: 100, min: 0 },
    negative_marking: { type: Boolean, default: false },
    max_attempts: { type: Number, default: 1, min: 1 },
    result_visibility: {
      type: String,
      enum: ["hidden", "immediate", "after_close", "published_only"],
      default: "published_only",
    },
  },
  { _id: false },
);

const CalendarEventSchema = new mongoose.Schema(
  {
    event_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: () => new mongoose.Types.ObjectId(),
    },
    event_key: { type: String, required: true, trim: true, uppercase: true, maxlength: 120 },
    event_type: {
      type: String,
      enum: [
        "PLACEMENT_DRIVE",
        "REGISTRATION_DEADLINE",
        "RECRUITMENT_STAGE",
        "ASSESSMENT",
        "INTERVIEW",
        "ATTENDANCE_SESSION",
      ],
      default: "PLACEMENT_DRIVE",
    },
    stage_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    start_at: { type: Date, required: true },
    end_at: { type: Date, required: true },
    timezone: { type: String, trim: true, default: "Asia/Kolkata" },
    location_text: { type: String, trim: true, maxlength: 500, default: "" },
    status: {
      type: String,
      enum: ["SCHEDULED", "UPDATED", "CANCELLED", "COMPLETED"],
      default: "SCHEDULED",
    },
    ics_uid: { type: String, trim: true, maxlength: 200, default: "" },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { _id: false },
);

const PlacementDriveSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 160,
    },
    drive_code: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 40,
      default: null,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 3000,
      default: "",
    },
    drive_type: {
      type: String,
      enum: Object.values(PLACEMENT_DRIVE_TYPES),
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(PLACEMENT_DRIVE_STATUS),
      required: true,
      default: PLACEMENT_DRIVE_STATUS.DRAFT,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      required: true,
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      default: null,
    },
    // Extensible array for S5-06 (Company & Job Linking)
    job_ids: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_jobpost" }],
      default: [],
    },
    recruiter_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_recruiter",
      default: null,
    },
    start_date: {
      type: Date,
      required: true,
    },
    end_date: {
      type: Date,
      required: true,
    },
    start_time: {
      type: String,
      required: true,
      trim: true,
    },
    end_time: {
      type: String,
      required: true,
      trim: true,
    },
    timezone: {
      type: String,
      required: true,
      trim: true,
      default: "Asia/Kolkata",
    },
    mode: {
      type: String,
      enum: Object.values(PLACEMENT_DRIVE_MODES),
      required: true,
    },
    location: {
      type: DriveLocationSchema,
      default: () => ({}),
    },
    meeting_link: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    virtual_platform: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    assessment_link: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    joining_instructions: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    registration_deadline: {
      type: Date,
      default: null,
    },
    registrations: {
      type: [DriveRegistrationSchema],
      default: [],
    },
    recruitment_stages: {
      type: [RecruitmentStageSchema],
      default: [],
    },
    stages_version: {
      type: Number,
      default: 1,
      min: 1,
    },
    calendar_events: {
      type: [CalendarEventSchema],
      default: [],
    },
    published_at: {
      type: Date,
      default: null,
    },
    published_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    maximum_candidates: {
      type: Number,
      min: 1,
      max: 50000,
      default: null,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    created_by_role: {
      type: String,
      required: true,
      trim: true,
    },
    updated_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    is_deleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

PlacementDriveSchema.index({ institute_id: 1, status: 1, start_date: -1 });
PlacementDriveSchema.index({ institute_id: 1, company_id: 1, status: 1 });
PlacementDriveSchema.index({ institute_id: 1, drive_type: 1, start_date: -1 });
PlacementDriveSchema.index({
  institute_id: 1,
  "registrations.student_id": 1,
  "registrations.status": 1,
});
PlacementDriveSchema.index({
  institute_id: 1,
  "registrations.student_id": 1,
  "registrations.attendance_status": 1,
});
PlacementDriveSchema.index({
  institute_id: 1,
  "calendar_events.start_at": 1,
  "calendar_events.status": 1,
});
PlacementDriveSchema.index(
  { institute_id: 1, drive_code: 1 },
  {
    unique: true,
    partialFilterExpression: {
      is_deleted: false,
      drive_code: { $type: "string" },
    },
  },
);

export default mongoose.models.PlacementDrive ||
  mongoose.model("PlacementDrive", PlacementDriveSchema);
