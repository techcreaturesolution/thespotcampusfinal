import mongoose from "mongoose";
import {
  HIRING_HISTORY_METRICS_SOURCE,
  HIRING_HISTORY_OUTCOMES,
  HIRING_HISTORY_SOURCES,
} from "../../utils/constants.js";

/**
 * Validates funnel count monotonicity & non-negativity.
 * Note: shortlisted/interviewed/selected are checked logically when all stages are used;
 * direct short-circuit selections keep core invariants (joined <= offered <= selected, non-negative ints).
 */
export const validateHiringMetricsConsistency = (metrics = {}) => {
  const fields = [
    "openings_count",
    "applications_count",
    "shortlisted_count",
    "interviewed_count",
    "selected_count",
    "offered_count",
    "joined_count",
  ];

  const normalized = {};
  for (const field of fields) {
    const val = Number(metrics[field] ?? 0);
    if (!Number.isInteger(val) || val < 0) {
      return {
        valid: false,
        reason: `${field} must be a non-negative integer`,
      };
    }
    normalized[field] = val;
  }

  if (normalized.joined_count > normalized.offered_count) {
    return {
      valid: false,
      reason: "joined_count cannot exceed offered_count",
    };
  }
  if (normalized.offered_count > normalized.selected_count) {
    return {
      valid: false,
      reason: "offered_count cannot exceed selected_count",
    };
  }
  if (
    normalized.applications_count > 0 &&
    normalized.selected_count > normalized.applications_count
  ) {
    return {
      valid: false,
      reason: "selected_count cannot exceed applications_count",
    };
  }
  if (
    normalized.applications_count > 0 &&
    normalized.shortlisted_count > normalized.applications_count
  ) {
    return {
      valid: false,
      reason: "shortlisted_count cannot exceed applications_count",
    };
  }
  if (
    normalized.interviewed_count > 0 &&
    normalized.applications_count > 0 &&
    normalized.interviewed_count > normalized.applications_count
  ) {
    return {
      valid: false,
      reason: "interviewed_count cannot exceed applications_count",
    };
  }

  return { valid: true, normalized };
};

const CorrectionEntrySchema = new mongoose.Schema(
  {
    revision: { type: Number, required: true },
    previous_values: { type: mongoose.Schema.Types.Mixed, default: {} },
    new_values: { type: mongoose.Schema.Types.Mixed, default: {} },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    corrected_by_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    corrected_by_role: { type: String, trim: true, default: "" },
    corrected_at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const CompanyHiringHistorySchema = new mongoose.Schema(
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
    source_type: {
      type: String,
      enum: Object.values(HIRING_HISTORY_SOURCES),
      default: HIRING_HISTORY_SOURCES.JOB_POST,
      required: true,
    },
    source_job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      default: null,
    },
    source_event_key: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },
    hiring_cycle: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },
    hiring_year: {
      type: Number,
      required: true,
      min: 1990,
      max: 2100,
      index: true,
    },
    hiring_date: {
      type: Date,
      required: true,
      index: true,
    },
    outcome: {
      type: String,
      enum: Object.values(HIRING_HISTORY_OUTCOMES),
      required: true,
      default: HIRING_HISTORY_OUTCOMES.COMPLETED,
    },

    // Snapshotted historical company & job facts (preserved even if current records change)
    company_name_snapshot: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    company_type_snapshot: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },
    role_title_snapshot: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },
    job_type_snapshot: {
      type: String,
      trim: true,
      maxlength: 60,
      default: "",
    },
    work_mode_snapshot: {
      type: String,
      trim: true,
      maxlength: 60,
      default: "",
    },
    location_snapshot: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "",
    },

    // Historical Recruiter attribution (isolated from future S2-04 primary recruiter changes)
    historical_recruiter_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_recruiter",
      default: null,
    },
    historical_recruiter_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    historical_recruiter_name_snapshot: {
      type: String,
      trim: true,
      maxlength: 140,
      default: "",
    },
    historical_recruiter_role_snapshot: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },
    historical_recruiter_is_primary: {
      type: Boolean,
      default: false,
    },

    // Historical Contact attribution (preserved even if contact deactivated/archived later)
    historical_contact_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_contact",
      default: null,
    },
    historical_contact_name_snapshot: {
      type: String,
      trim: true,
      maxlength: 140,
      default: "",
    },
    historical_contact_designation_snapshot: {
      type: String,
      trim: true,
      maxlength: 120,
      default: "",
    },

    // Aggregate historical funnel metrics (zero individual candidate PII)
    openings_count: { type: Number, min: 0, default: 0 },
    applications_count: { type: Number, min: 0, default: 0 },
    shortlisted_count: { type: Number, min: 0, default: 0 },
    interviewed_count: { type: Number, min: 0, default: 0 },
    selected_count: { type: Number, min: 0, default: 0 },
    offered_count: { type: Number, min: 0, default: 0 },
    joined_count: { type: Number, min: 0, default: 0 },
    metrics_source: {
      type: String,
      enum: Object.values(HIRING_HISTORY_METRICS_SOURCE),
      default: HIRING_HISTORY_METRICS_SOURCE.DERIVED_FROM_RECRUITMENT,
    },

    notes: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: "",
    },

    // Immutability & correction audit metadata
    is_finalized: {
      type: Boolean,
      default: true,
    },
    finalized_at: {
      type: Date,
      default: Date.now,
    },
    finalized_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    finalized_by_role: {
      type: String,
      trim: true,
      default: "",
    },
    revision: {
      type: Number,
      min: 1,
      default: 1,
    },
    correction_history: {
      type: [CorrectionEntrySchema],
      default: [],
    },
    is_archived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archived_reason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    archived_by_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    archived_at: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  },
);

CompanyHiringHistorySchema.index(
  { company_id: 1, institute_id: 1, source_event_key: 1 },
  { unique: true },
);
CompanyHiringHistorySchema.index({ company_id: 1, hiring_date: -1, _id: -1 });
CompanyHiringHistorySchema.index({ institute_id: 1, company_id: 1, hiring_date: -1, _id: -1 });
CompanyHiringHistorySchema.index({ company_id: 1, outcome: 1, hiring_date: -1 });
CompanyHiringHistorySchema.index({ company_id: 1, hiring_year: -1, hiring_date: -1 });
CompanyHiringHistorySchema.index({ company_id: 1, historical_recruiter_user_id: 1, hiring_date: -1 });

// Protect finalized hiring history against arbitrary direct mutations/deletions
const rejectUncontrolledMutation = function (next) {
  const opts = typeof this.getOptions === "function" ? this.getOptions() : {};
  if (opts?.allowControlledCorrection === true) {
    return next();
  }
  const err = new Error("Hiring history records are immutable; use audited correction workflow.");
  err.code = "IMMUTABLE_HIRING_HISTORY";
  err.statusCode = 403;
  return next(err);
};

CompanyHiringHistorySchema.pre("updateOne", rejectUncontrolledMutation);
CompanyHiringHistorySchema.pre("updateMany", rejectUncontrolledMutation);
CompanyHiringHistorySchema.pre("findOneAndUpdate", rejectUncontrolledMutation);
CompanyHiringHistorySchema.pre("deleteOne", rejectUncontrolledMutation);
CompanyHiringHistorySchema.pre("deleteMany", rejectUncontrolledMutation);
CompanyHiringHistorySchema.pre("findOneAndDelete", rejectUncontrolledMutation);

export const CompanyHiringHistory = mongoose.model(
  "tbl_company_hiring_history",
  CompanyHiringHistorySchema,
  "tbl_company_hiring_history",
);

export default CompanyHiringHistory;
