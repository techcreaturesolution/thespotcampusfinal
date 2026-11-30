import mongoose from "mongoose";
import {
  COMPANY_ACTIVITY_CATEGORIES,
  COMPANY_ACTIVITY_VISIBILITY,
} from "../../utils/constants.js";

const AuditLogSchema = new mongoose.Schema(
  {
    actor_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    actor_role: {
      type: String,
      required: true,
    },
    target_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    target_model: {
      type: String,
      required: true,
    },
    target_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      default: null,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    college_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    university_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_university",
      default: null,
    },
    action: {
      type: String,
      required: true,
      trim: true,
    },
    event_category: {
      type: String,
      enum: [...Object.values(COMPANY_ACTIVITY_CATEGORIES), "SECURITY_AUDIT", "OTHER"],
      default: "OTHER",
    },
    related_entity_type: {
      type: String,
      trim: true,
      default: "",
    },
    related_entity_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    visibility: {
      type: String,
      enum: Object.values(COMPANY_ACTIVITY_VISIBILITY),
      default: COMPANY_ACTIVITY_VISIBILITY.ADMIN_AUDIT_ONLY,
    },
    event_timestamp: {
      type: Date,
      default: Date.now,
    },
    event_key: {
      type: String,
      default: null,
    },
    changed_fields: {
      type: [String],
      default: [],
    },
    previous_values: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    new_values: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    ip_address: {
      type: String,
      default: "",
    },
    user_agent: {
      type: String,
      default: "",
    },
  },
  { timestamps: true },
);

const rejectHistoryMutation = function rejectMutation(next) {
  next(new Error("Audit and activity history records are immutable"));
};

AuditLogSchema.pre(
  ["updateOne", "updateMany", "findOneAndUpdate", "deleteOne", "deleteMany", "findOneAndDelete"],
  rejectHistoryMutation,
);

AuditLogSchema.index({ target_user_id: 1, createdAt: -1 });
AuditLogSchema.index({ college_id: 1, createdAt: -1 });
AuditLogSchema.index({ action: 1, createdAt: -1 });
AuditLogSchema.index({ company_id: 1, visibility: 1, event_timestamp: -1, createdAt: -1, _id: -1 });
AuditLogSchema.index({ company_id: 1, event_category: 1, event_timestamp: -1, _id: -1 });
AuditLogSchema.index({ company_id: 1, actor_id: 1, event_timestamp: -1, _id: -1 });
AuditLogSchema.index({ company_id: 1, related_entity_id: 1, event_timestamp: -1, _id: -1 });
AuditLogSchema.index({ institute_id: 1, company_id: 1, event_timestamp: -1, _id: -1 });
AuditLogSchema.index(
  { company_id: 1, event_key: 1 },
  {
    unique: true,
    partialFilterExpression: { event_key: { $type: "string" } },
  },
);

export default mongoose.models.tbl_audit_log ||
  mongoose.model("tbl_audit_log", AuditLogSchema);
