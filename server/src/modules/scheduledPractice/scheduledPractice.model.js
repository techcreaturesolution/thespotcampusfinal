import mongoose from "mongoose";

export const PRACTICE_SCHEDULE_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  SCHEDULED: "SCHEDULED",
  PUBLISHED: "PUBLISHED",
  ONGOING: "ONGOING",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
});

export const PRACTICE_RECURRENCE_TYPE = Object.freeze({
  NONE: "NONE",
  DAILY: "DAILY",
  WEEKLY: "WEEKLY",
  WEEKDAYS: "WEEKDAYS",
  CUSTOM_DATES: "CUSTOM_DATES",
});

export const PRACTICE_REGISTRATION_STATUS = Object.freeze({
  REGISTERED: "REGISTERED",
  CANCELLED: "CANCELLED",
  ATTENDED: "ATTENDED",
  COMPLETED: "COMPLETED",
  MISSED: "MISSED",
});

const PracticeTestScheduleSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 3000, default: "" },
    instructions: { type: String, trim: true, maxlength: 4000, default: "" },
    mock_test_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_mocktest",
      default: null,
    },
    test_series_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_test_series",
      default: null,
    },
    test_item_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    subject_name: { type: String, trim: true, default: "" },
    topic: { type: String, trim: true, default: "" },
    target_department_ids: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_branch" }],
      default: [],
    },
    target_course_ids: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_degree" }],
      default: [],
    },
    target_batches: { type: [String], default: [] },
    target_student_ids: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_student" }],
      default: [],
    },
    timezone: { type: String, trim: true, default: "Asia/Kolkata" },
    start_at: { type: Date, required: true, index: true },
    end_at: { type: Date, required: true },
    duration_minutes: { type: Number, required: true, min: 1 },
    max_attempts: { type: Number, default: 1, min: 1 },
    allow_late_entry: { type: Boolean, default: false },
    late_entry_grace_minutes: { type: Number, default: 0, min: 0 },
    result_visibility: {
      type: String,
      enum: ["IMMEDIATE", "AFTER_END", "MANUAL"],
      default: "IMMEDIATE",
    },
    registration_required: { type: Boolean, default: false },
    registration_capacity: { type: Number, min: 1, default: null },
    registration_deadline: { type: Date, default: null },
    auto_enroll_eligible: { type: Boolean, default: false },
    recurrence: {
      type: {
        type: String,
        enum: Object.values(PRACTICE_RECURRENCE_TYPE),
        default: PRACTICE_RECURRENCE_TYPE.NONE,
      },
      weekdays: { type: [Number], default: [] }, // 0=Sun..6=Sat
      custom_dates: { type: [Date], default: [] },
      recurrence_end_date: { type: Date, default: null },
    },
    reminder_intervals_minutes: { type: [Number], default: [1440, 60, 15] },
    status: {
      type: String,
      enum: Object.values(PRACTICE_SCHEDULE_STATUS),
      default: PRACTICE_SCHEDULE_STATUS.DRAFT,
      index: true,
    },
    cancellation_reason: { type: String, trim: true, default: "" },
    published_at: { type: Date, default: null },
    cancelled_at: { type: Date, default: null },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    created_by_role: { type: String, trim: true, default: "" },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

PracticeTestScheduleSchema.index({ institute_id: 1, status: 1, start_at: 1 });

export const tbl_practice_schedule =
  mongoose.models.tbl_practice_schedule ||
  mongoose.model("tbl_practice_schedule", PracticeTestScheduleSchema);

const PracticeTestSessionSchema = new mongoose.Schema(
  {
    schedule_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_practice_schedule",
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    session_number: { type: Number, required: true, min: 1 },
    start_at: { type: Date, required: true, index: true },
    end_at: { type: Date, required: true },
    status: {
      type: String,
      enum: ["SCHEDULED", "ONGOING", "COMPLETED", "CANCELLED"],
      default: "SCHEDULED",
    },
  },
  { timestamps: true },
);

PracticeTestSessionSchema.index({ schedule_id: 1, start_at: 1 }, { unique: true });

export const tbl_practice_session =
  mongoose.models.tbl_practice_session ||
  mongoose.model("tbl_practice_session", PracticeTestSessionSchema);

const PracticeTestRegistrationSchema = new mongoose.Schema(
  {
    schedule_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_practice_schedule",
      required: true,
      index: true,
    },
    session_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_practice_session",
      default: null,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    source: {
      type: String,
      enum: ["SELF", "ADMIN", "TPO", "BULK", "AUTO"],
      default: "SELF",
    },
    status: {
      type: String,
      enum: Object.values(PRACTICE_REGISTRATION_STATUS),
      default: PRACTICE_REGISTRATION_STATUS.REGISTERED,
    },
    registered_at: { type: Date, default: Date.now },
    cancelled_at: { type: Date, default: null },
  },
  { timestamps: true },
);

PracticeTestRegistrationSchema.index(
  { schedule_id: 1, student_id: 1 },
  { unique: true },
);

export const tbl_practice_registration =
  mongoose.models.tbl_practice_registration ||
  mongoose.model("tbl_practice_registration", PracticeTestRegistrationSchema);

const PracticeTestReminderSchema = new mongoose.Schema(
  {
    schedule_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_practice_schedule",
      required: true,
    },
    session_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_practice_session",
      default: null,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    interval_minutes: { type: Number, required: true },
    sent_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

PracticeTestReminderSchema.index(
  { schedule_id: 1, session_id: 1, student_id: 1, interval_minutes: 1 },
  { unique: true },
);

export const tbl_practice_reminder =
  mongoose.models.tbl_practice_reminder ||
  mongoose.model("tbl_practice_reminder", PracticeTestReminderSchema);

export default tbl_practice_schedule;
