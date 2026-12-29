import mongoose from "mongoose";
import { CANONICAL_ROLE_LIST, LEGACY_TO_CANONICAL_ROLE } from "../../rbac/roleRegistry.js";

const NOTIFICATION_RECIPIENT_ROLES = [
  ...new Set([...CANONICAL_ROLE_LIST, ...Object.keys(LEGACY_TO_CANONICAL_ROLE)]),
];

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
  "TRAINING_PROGRAM_PUBLISHED",
  "TRAINING_PROGRAM_CANCELLED",
  "TRAINING_BATCH_ASSIGNED",
  "TRAINING_TRAINER_ASSIGNED",
  "TRAINING_SESSION_SCHEDULED",
  "TRAINING_SESSION_RESCHEDULED",
  "TRAINING_SESSION_CANCELLED",
  "TRAINING_SESSION_REMINDER",
  "TRAINING_ATTENDANCE_ALERT",
  "TRAINING_ASSIGNMENT_PUBLISHED",
  "TRAINING_ASSIGNMENT_DEADLINE",
  "TRAINING_ASSESSMENT_SCHEDULED",
  "TRAINING_ASSESSMENT_RESULT",
  "TRAINING_PROGRESS_ALERT",
  "TRAINING_COMPLETED",
  "TRAINING_CERTIFICATE_ISSUED",
  "TRAINING_CERTIFICATE_REVOKED",
  "TRAINING_ANNOUNCEMENT",
  "CUSTOM_ANNOUNCEMENT",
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
      enum: NOTIFICATION_RECIPIENT_ROLES,
      required: true,
    },
    notification_category: {
      type: String,
      default: "PLACEMENT",
      index: true,
    },
    related_entity_type: { type: String, default: "" },
    related_entity_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    priority: {
      type: String,
      enum: ["LOW", "NORMAL", "HIGH", "CRITICAL"],
      default: "NORMAL",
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
      enum: ["IN_APP", "EMAIL", "SMS", "WHATSAPP", "PUSH"],
      default: "IN_APP",
    },
    delivery_status: {
      type: String,
      enum: ["PENDING", "PROCESSING", "SENT", "FAILED", "CANCELLED"],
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
NotificationSchema.index({ delivery_status: 1, scheduled_for: 1, notification_category: 1 });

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
    sms_enabled: { type: Boolean, default: false },
    whatsapp_enabled: { type: Boolean, default: false },
    push_enabled: { type: Boolean, default: true },
    phone_number: { type: String, trim: true, default: "" },
    push_tokens: [{ type: String, trim: true }],
    reminders_enabled: { type: Boolean, default: true },
    training_categories: {
      programs: { type: Boolean, default: true },
      sessions: { type: Boolean, default: true },
      attendance: { type: Boolean, default: true },
      assignments: { type: Boolean, default: true },
      assessments: { type: Boolean, default: true },
      progress: { type: Boolean, default: true },
      certificates: { type: Boolean, default: true },
    },
  },
  { timestamps: true },
);

NotificationPreferenceSchema.index({ institute_id: 1, user_id: 1 }, { unique: true });

const TrainingNotificationTemplateSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    category: { type: String, required: true, trim: true },
    title_template: { type: String, required: true, trim: true, maxlength: 200 },
    message_template: { type: String, required: true, trim: true, maxlength: 1000 },
    action_url_template: { type: String, default: "/student/training", trim: true },
    priority: { type: String, enum: ["LOW", "NORMAL", "HIGH", "CRITICAL"], default: "NORMAL" },
    is_active: { type: Boolean, default: true },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

export const tbl_training_notification_template =
  mongoose.models.tbl_training_notification_template ||
  mongoose.model("tbl_training_notification_template", TrainingNotificationTemplateSchema);

export const Notification =
  mongoose.models.Notification || mongoose.model("Notification", NotificationSchema);
export const NotificationPreference =
  mongoose.models.NotificationPreference ||
  mongoose.model("NotificationPreference", NotificationPreferenceSchema);

export default Notification;
