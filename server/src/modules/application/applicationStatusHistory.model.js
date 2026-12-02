import mongoose from "mongoose";

export const APPLICATION_HISTORY_ROLES = [
  "STUDENT",
  "RECRUITER",
  "COMPANY",
  "COLLEGE",
  "TPO",
  "ADMIN",
  "SYSTEM",
];

export const APPLICATION_HISTORY_SOURCES = [
  "APPLICATION_SUBMISSION",
  "STUDENT_WITHDRAWAL",
  "SHORTLISTING",
  "BULK_STATUS_UPDATE",
  "WEB",
  "API",
  "SYSTEM",
  "DATA_BACKFILL",
];

const ApplicationStatusHistorySchema = new mongoose.Schema(
  {
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      required: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    previous_status: {
      type: String,
      default: null,
    },
    new_status: {
      type: String,
      required: true,
    },
    changed_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    changed_by_role: {
      type: String,
      enum: APPLICATION_HISTORY_ROLES,
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    comment: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    source: {
      type: String,
      enum: APPLICATION_HISTORY_SOURCES,
      default: "API",
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    changed_at: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  { timestamps: false },
);

ApplicationStatusHistorySchema.index({ application_id: 1, changed_at: 1, _id: 1 });
ApplicationStatusHistorySchema.index({ institute_id: 1, application_id: 1 });

// Append-only immutability protection
function rejectHistoryMutation() {
  throw new Error("ApplicationStatusHistory records are append-only and immutable");
}

ApplicationStatusHistorySchema.pre("updateOne", rejectHistoryMutation);
ApplicationStatusHistorySchema.pre("updateMany", rejectHistoryMutation);
ApplicationStatusHistorySchema.pre("findOneAndUpdate", rejectHistoryMutation);
ApplicationStatusHistorySchema.pre("deleteOne", rejectHistoryMutation);
ApplicationStatusHistorySchema.pre("deleteMany", rejectHistoryMutation);
ApplicationStatusHistorySchema.pre("findOneAndDelete", rejectHistoryMutation);

export default mongoose.model("ApplicationStatusHistory", ApplicationStatusHistorySchema);
