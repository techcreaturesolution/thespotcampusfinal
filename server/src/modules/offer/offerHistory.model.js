import mongoose from "mongoose";
import {
  OFFER_HISTORY_CATEGORIES,
  ROUND_HISTORY_VISIBILITY,
} from "../../utils/constants.js";

const OfferHistoryEventSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      required: true,
      index: true,
    },
    offer_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_offer",
      required: true,
      index: true,
    },
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      default: null,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      default: null,
      index: true,
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      default: null,
    },
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
    },
    event_type: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      index: true,
    },
    event_category: {
      type: String,
      enum: Object.values(OFFER_HISTORY_CATEGORIES),
      default: OFFER_HISTORY_CATEGORIES.OFFER,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    previous_status: { type: String, default: "" },
    new_status: { type: String, default: "" },
    actor_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    actor_role: {
      type: String,
      trim: true,
      default: "SYSTEM",
    },
    event_at: {
      type: Date,
      default: Date.now,
      index: true,
    },
    sequence_number: {
      type: Number,
      default: 1,
    },
    visibility: {
      type: String,
      enum: Object.values(ROUND_HISTORY_VISIBILITY),
      default: ROUND_HISTORY_VISIBILITY.CANDIDATE,
    },
    snapshot: {
      offer_number: { type: String, default: "" },
      company_name: { type: String, default: "" },
      job_title: { type: String, default: "" },
      ctc: { type: Number, default: null },
      policy_version: { type: Number, default: null },
    },
    idempotency_key: {
      type: String,
      trim: true,
      default: undefined,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true },
);

OfferHistoryEventSchema.index({ offer_id: 1, event_at: 1, sequence_number: 1 });
OfferHistoryEventSchema.index({ institute_id: 1, event_category: 1, event_at: -1 });
OfferHistoryEventSchema.index({ idempotency_key: 1 }, { unique: true, sparse: true });

export default mongoose.model("tbl_offer_history_event", OfferHistoryEventSchema);
