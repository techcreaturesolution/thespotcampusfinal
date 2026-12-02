import mongoose from "mongoose";
import {
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const RoundHistoryEventSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      required: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      default: null,
    },
    stage_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    exam_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_exam",
      default: null,
    },
    round_number: {
      type: Number,
      default: null,
    },
    round_type: {
      type: String,
      default: "CUSTOM",
      trim: true,
      uppercase: true,
    },
    event_type: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    event_status: {
      type: String,
      default: "COMPLETED",
      trim: true,
      uppercase: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    summary: {
      type: String,
      default: "",
      trim: true,
      maxlength: 1000,
    },
    event_timestamp: {
      type: Date,
      default: Date.now,
      required: true,
    },
    sequence: {
      type: Number,
      default: 0,
    },
    actor_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    actor_role: {
      type: String,
      default: "",
    },
    actor_type: {
      type: String,
      enum: ["USER", "SYSTEM"],
      default: "SYSTEM",
    },
    event_source: {
      type: String,
      enum: Object.values(ROUND_HISTORY_EVENT_SOURCE),
      default: ROUND_HISTORY_EVENT_SOURCE.SYSTEM,
    },
    source_entity: {
      type: String,
      default: "",
      trim: true,
    },
    source_entity_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    event_key: {
      type: String,
      default: undefined,
    },
    visibility: {
      type: String,
      enum: Object.values(ROUND_HISTORY_VISIBILITY),
      default: ROUND_HISTORY_VISIBILITY.TPO_VISIBLE,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    is_backfilled: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

RoundHistoryEventSchema.index({
  institute_id: 1,
  application_id: 1,
  event_timestamp: 1,
  sequence: 1,
});
RoundHistoryEventSchema.index({
  institute_id: 1,
  stage_id: 1,
  event_type: 1,
  event_timestamp: -1,
});
RoundHistoryEventSchema.index({ event_key: 1 }, { unique: true, sparse: true });

export default mongoose.model("tbl_round_history_event", RoundHistoryEventSchema);
