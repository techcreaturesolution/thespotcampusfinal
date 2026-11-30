import mongoose from "mongoose";
import { REMINDER_DELIVERY_STATUS } from "../../utils/constants.js";

export const buildNotificationIdempotencyKey = (
  reminderId,
  channel,
  scheduleVersion = 1
) => `${String(reminderId)}:${String(channel)}:v${Number(scheduleVersion) || 1}`;

const ReminderNotificationSchema = new mongoose.Schema(
  {
    reminder_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_reminder",
      required: true,
      index: true,
    },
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
    recipient_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    recipient_role: {
      type: String,
      trim: true,
      default: "",
    },
    channel: {
      type: String,
      enum: ["EMAIL", "IN_APP"],
      required: true,
    },
    schedule_version: {
      type: Number,
      min: 1,
      required: true,
      default: 1,
    },
    scheduled_for: {
      type: Date,
      required: true,
      index: true,
    },
    idempotency_key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    message: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },
    status: {
      type: String,
      enum: Object.values(REMINDER_DELIVERY_STATUS),
      default: REMINDER_DELIVERY_STATUS.SCHEDULED,
      index: true,
    },
    attempt_count: {
      type: Number,
      min: 0,
      default: 0,
    },
    max_attempts: {
      type: Number,
      min: 1,
      max: 10,
      default: 3,
    },
    next_retry_at: {
      type: Date,
      default: null,
      index: true,
    },
    locked_at: {
      type: Date,
      default: null,
    },
    locked_by: {
      type: String,
      trim: true,
      default: null,
    },
    sent_at: {
      type: Date,
      default: null,
    },
    read_at: {
      type: Date,
      default: null,
    },
    last_error: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

ReminderNotificationSchema.index({ status: 1, next_retry_at: 1, locked_at: 1 });
ReminderNotificationSchema.index({
  recipient_user_id: 1,
  channel: 1,
  read_at: 1,
  createdAt: -1,
});
ReminderNotificationSchema.index({ reminder_id: 1, schedule_version: 1 });

export const ReminderNotification = mongoose.model(
  "tbl_reminder_notification",
  ReminderNotificationSchema,
  "tbl_reminder_notification"
);

export default ReminderNotification;
