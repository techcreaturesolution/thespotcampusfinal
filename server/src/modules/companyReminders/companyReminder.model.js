import mongoose from "mongoose";
import {
  REMINDER_DELIVERY_STATUS,
  REMINDER_NOTIFICATION_CHANNELS,
  REMINDER_STATUS,
  REMINDER_TARGET_TYPES,
} from "../../utils/constants.js";

/**
 * Validates whether a string is a recognized IANA timezone identifier using
 * Node's built-in Intl runtime so arbitrary invalid timezone offsets are rejected.
 */
export const isValidIanaTimeZone = (timezone) => {
  if (typeof timezone !== "string" || !timezone.trim()) return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: timezone.trim() });
    return true;
  } catch {
    return false;
  }
};

/**
 * Computes whether a reminder is dynamically overdue without mutating DB state.
 */
export const isReminderOverdue = (reminder, now = new Date()) => {
  if (!reminder || reminder.status !== REMINDER_STATUS.PENDING) return false;
  if (!reminder.due_at) return false;
  const dueTime = new Date(reminder.due_at).getTime();
  if (Number.isNaN(dueTime)) return false;
  return dueTime < now.getTime();
};

const RescheduleHistoryEntrySchema = new mongoose.Schema(
  {
    previous_due_at: { type: Date, required: true },
    new_due_at: { type: Date, required: true },
    previous_timezone: { type: String, trim: true, default: "UTC" },
    new_timezone: { type: String, trim: true, default: "UTC" },
    reason: { type: String, trim: true, maxlength: 500, default: "" },
    changed_by_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    changed_by_role: { type: String, trim: true, default: "" },
    changed_at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const CompanyReminderSchema = new mongoose.Schema(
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
      index: true,
    },
    target_entity_type: {
      type: String,
      enum: Object.values(REMINDER_TARGET_TYPES),
      default: REMINDER_TARGET_TYPES.COMPANY,
      required: true,
    },
    target_entity_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    assigned_to_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    assigned_to_model: {
      type: String,
      enum: ["tbl_user", "tbl_company", "Admin", "CompanyRecruiter", "College", "TPO", "University"],
      default: "tbl_user",
    },
    created_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    created_by_role: {
      type: String,
      trim: true,
      default: "",
    },
    updated_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    due_at: {
      type: Date,
      required: true,
      index: true,
    },
    timezone: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
      default: "UTC",
      validate: {
        validator: isValidIanaTimeZone,
        message: "Invalid IANA timezone",
      },
    },
    notify_before_minutes: {
      type: Number,
      min: 0,
      max: 10080,
      default: 30,
    },
    notification_channels: {
      type: String,
      enum: Object.values(REMINDER_NOTIFICATION_CHANNELS),
      default: REMINDER_NOTIFICATION_CHANNELS.BOTH,
    },
    mute_notifications: {
      type: Boolean,
      default: false,
    },
    next_notification_at: {
      type: Date,
      default: null,
      index: true,
    },
    notification_delivery_status: {
      type: String,
      enum: Object.values(REMINDER_DELIVERY_STATUS),
      default: REMINDER_DELIVERY_STATUS.SCHEDULED,
    },
    schedule_version: {
      type: Number,
      min: 1,
      default: 1,
    },
    status: {
      type: String,
      enum: Object.values(REMINDER_STATUS),
      default: REMINDER_STATUS.PENDING,
      index: true,
    },
    reschedule_history: {
      type: [RescheduleHistoryEntrySchema],
      default: [],
    },
    completed_at: {
      type: Date,
      default: null,
    },
    completed_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    cancelled_at: {
      type: Date,
      default: null,
    },
    cancelled_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    cancellation_reason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    is_deleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

CompanyReminderSchema.index({ company_id: 1, status: 1, due_at: 1 });
CompanyReminderSchema.index({ institute_id: 1, company_id: 1, due_at: 1 });
CompanyReminderSchema.index({ institute_id: 1, assigned_to_id: 1, due_at: 1 });
CompanyReminderSchema.index({ assigned_to_id: 1, status: 1, due_at: 1 });
CompanyReminderSchema.index({ status: 1, next_notification_at: 1 });

export const CompanyReminder = mongoose.model(
  "tbl_company_reminder",
  CompanyReminderSchema,
  "tbl_company_reminder"
);

export default CompanyReminder;
