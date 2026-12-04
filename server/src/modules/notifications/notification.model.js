import mongoose from "mongoose";

export const DRIVE_NOTIFICATION_EVENTS = Object.freeze([
  "DRIVE_PUBLISHED",
  "DRIVE_UPDATED",
  "DRIVE_RESCHEDULED",
  "DRIVE_CANCELLED",
  "DRIVE_INVITATION_SENT",
  "DRIVE_INVITATION_ACCEPTED",
  "DRIVE_INVITATION_DECLINED",
  "DRIVE_REGISTRATION_CONFIRMED",
  "DRIVE_REGISTRATION_WITHDRAWN",
  "DRIVE_ATTENDANCE_MARKED",
  "DRIVE_ATTENDANCE_CORRECTED",
  "DRIVE_STAGE_UPDATED",
  "DRIVE_CANDIDATE_SELECTED",
  "DRIVE_CANDIDATE_REJECTED",
  "DRIVE_CALENDAR_SYNCED",
  "DRIVE_CALENDAR_RESCHEDULED",
  "DRIVE_CALENDAR_CANCELLED",
  "DRIVE_REMINDER",
  "APPLICATION_SUBMITTED",
  "APPLICATION_NEW_RECEIVED",
  "APPLICATION_STATUS_CHANGED",
  "APPLICATION_SHORTLISTED",
  "APPLICATION_REJECTED",
  "APPLICATION_SELECTED",
  "APPLICATION_STAGE_CHANGED",
  "APPLICATION_WITHDRAWN",
  "TEST_SCHEDULED",
  "TEST_REMINDER",
  "TEST_STARTING",
  "TEST_RESCHEDULED",
  "TEST_CANCELLED",
  "TEST_UPDATED",
]);

const NotificationSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    recipient_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    recipient_role: {
      type: String,
      enum: ["Student", "Admin", "College", "TPO", "Recruiter", "Company"],
      required: true,
    },
    drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
      index: true,
    },
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      default: null,
      index: true,
    },
    event_type: {
      type: String,
      enum: DRIVE_NOTIFICATION_EVENTS,
      required: true,
    },
    idempotency_key: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    message: { type: String, required: true, trim: true, maxlength: 1000 },
    deep_link: { type: String, trim: true, maxlength: 300, default: "/placement-drives" },
    channel: {
      type: String,
      enum: ["IN_APP", "EMAIL"],
      default: "IN_APP",
    },
    delivery_status: {
      type: String,
      enum: ["PENDING", "SENT", "FAILED", "CANCELLED"],
      default: "SENT",
    },
    scheduled_for: { type: Date, default: null },
    is_mandatory: { type: Boolean, default: false },
    is_read: { type: Boolean, default: false },
    read_at: { type: Date, default: null },
    retry_count: { type: Number, default: 0, min: 0 },
    failure_reason: { type: String, trim: true, maxlength: 500, default: "" },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

NotificationSchema.index({ institute_id: 1, recipient_id: 1, is_read: 1, createdAt: -1 });
NotificationSchema.index(
  { institute_id: 1, idempotency_key: 1 },
  { unique: true },
);

const NotificationPreferenceSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    user_role: {
      type: String,
      trim: true,
      default: "Student",
    },
    in_app_enabled: { type: Boolean, default: true },
    email_enabled: { type: Boolean, default: true },
    reminders_enabled: { type: Boolean, default: true },
  },
  { timestamps: true },
);

NotificationPreferenceSchema.index({ institute_id: 1, user_id: 1 }, { unique: true });

export const Notification =
  mongoose.models.Notification || mongoose.model("Notification", NotificationSchema);
export const NotificationPreference =
  mongoose.models.NotificationPreference ||
  mongoose.model("NotificationPreference", NotificationPreferenceSchema);

export default Notification;
