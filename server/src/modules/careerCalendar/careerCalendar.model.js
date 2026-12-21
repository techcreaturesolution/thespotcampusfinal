import mongoose from "mongoose";

export const CALENDAR_CATEGORIES = Object.freeze([
  "DEADLINE",
  "DRIVE",
  "TEST",
  "CODING",
  "INTERVIEW",
  "TRAINING",
  "EVENT",
  "REMINDER",
]);

export const CALENDAR_STATUSES = Object.freeze([
  "SCHEDULED",
  "RESCHEDULED",
  "CANCELLED",
  "COMPLETED",
]);

const CareerCalendarEventSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    created_by_role: {
      type: String,
      default: "",
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    category: {
      type: String,
      enum: CALENDAR_CATEGORIES,
      default: "REMINDER",
      index: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: "",
    },
    start_at: {
      type: Date,
      required: true,
      index: true,
    },
    end_at: {
      type: Date,
      default: null,
    },
    venue: {
      type: String,
      trim: true,
      maxlength: 250,
      default: "",
    },
    meeting_url: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    reminder_minutes: {
      type: Number,
      min: 0,
      max: 10080,
      default: 30,
    },
    status: {
      type: String,
      enum: CALENDAR_STATUSES,
      default: "SCHEDULED",
      index: true,
    },
    status_reason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    is_deleted: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

CareerCalendarEventSchema.index({ institute_id: 1, start_at: 1, status: 1 });

export default mongoose.models.tbl_career_calendar_event ||
  mongoose.model("tbl_career_calendar_event", CareerCalendarEventSchema);
