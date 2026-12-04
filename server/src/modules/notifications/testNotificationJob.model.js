import mongoose from "mongoose";

export const TEST_NOTIFICATION_JOB_STATUS = Object.freeze({
  PENDING: "PENDING",
  PROCESSING: "PROCESSING",
  SENT: "SENT",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
});

export const TEST_NOTIFICATION_EVENT_TYPE = Object.freeze({
  TEST_SCHEDULED: "TEST_SCHEDULED",
  TEST_REMINDER: "TEST_REMINDER",
  TEST_STARTING: "TEST_STARTING",
  TEST_RESCHEDULED: "TEST_RESCHEDULED",
  TEST_CANCELLED: "TEST_CANCELLED",
  TEST_UPDATED: "TEST_UPDATED",
});

const TestNotificationJobSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    schedule_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_practice_schedule",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    schedule_version: { type: Number, default: 1, min: 1 },
    event_type: {
      type: String,
      enum: Object.values(TEST_NOTIFICATION_EVENT_TYPE),
      required: true,
    },
    interval_minutes: { type: Number, default: 0, min: 0 },
    channel: {
      type: String,
      enum: ["IN_APP", "EMAIL"],
      default: "IN_APP",
    },
    scheduled_for: { type: Date, required: true, index: true },
    status: {
      type: String,
      enum: Object.values(TEST_NOTIFICATION_JOB_STATUS),
      default: TEST_NOTIFICATION_JOB_STATUS.PENDING,
      index: true,
    },
    retry_count: { type: Number, default: 0, min: 0 },
    max_retries: { type: Number, default: 3, min: 0 },
    idempotency_key: { type: String, required: true, unique: true },
    processed_at: { type: Date, default: null },
    failure_reason: { type: String, default: "" },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

TestNotificationJobSchema.index({ status: 1, scheduled_for: 1 });
TestNotificationJobSchema.index({ schedule_id: 1, schedule_version: 1, status: 1 });

export const tbl_test_notification_job =
  mongoose.models.tbl_test_notification_job ||
  mongoose.model("tbl_test_notification_job", TestNotificationJobSchema);

export default tbl_test_notification_job;
