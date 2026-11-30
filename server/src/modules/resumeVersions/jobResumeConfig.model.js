/**
 * S3-08 — Job-Specific Resume Configuration
 * Normalized relationship between Candidate, Opportunity (Job/Internship),
 * and their chosen Resume Version or Resume Document.
 */

import mongoose from "mongoose";

export const RESUME_CONFIG_SOURCE_TYPES = Object.freeze({
  RESUME_VERSION: "RESUME_VERSION",
  DOCUMENT: "DOCUMENT",
});

export const RESUME_CONFIG_STATUS = Object.freeze({
  ACTIVE: "ACTIVE",
  INVALIDATED: "INVALIDATED",
});

const JobResumeConfigSchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    source_type: {
      type: String,
      enum: Object.values(RESUME_CONFIG_SOURCE_TYPES),
      required: true,
    },
    resume_version_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_resume_version",
      default: null,
    },
    document_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_document",
      default: null,
    },
    config_status: {
      type: String,
      enum: Object.values(RESUME_CONFIG_STATUS),
      default: RESUME_CONFIG_STATUS.ACTIVE,
    },
    invalidation_reason: {
      type: String,
      default: "",
      trim: true,
    },
    version: {
      type: Number,
      default: 1,
    },
  },
  { timestamps: true },
);

JobResumeConfigSchema.index({ student_id: 1, job_id: 1 }, { unique: true });

export default mongoose.model("tbl_job_resume_config", JobResumeConfigSchema);
