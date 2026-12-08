import mongoose from "mongoose";

export const DEFAULT_RESUME_QUALITY_WEIGHTS = Object.freeze({
  structure_formatting: 15,
  content_completeness: 15,
  technical_skills_presentation: 15,
  project_descriptions: 20,
  experience_presentation: 15,
  professional_summary: 10,
  language_readiness: 10,
});

const UploadedResumeSchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    version_number: {
      type: Number,
      default: 1,
      min: 1,
    },
    original_filename: {
      type: String,
      required: true,
      trim: true,
      maxlength: 255,
    },
    storage_key: {
      type: String,
      required: true,
    },
    mime_type: {
      type: String,
      required: true,
    },
    file_size_bytes: {
      type: Number,
      required: true,
      min: 1,
    },
    checksum_sha256: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: ["UPLOADED", "PROCESSING", "EXTRACTED", "ANALYZING", "COMPLETED", "FAILED", "REPLACED"],
      default: "UPLOADED",
    },
    page_count: {
      type: Number,
      default: 1,
      min: 1,
    },
    extraction_confidence: {
      type: String,
      enum: ["HIGH", "MEDIUM", "LOW"],
      default: "MEDIUM",
    },
    extracted_text: {
      type: String,
      default: "",
    },
    extracted_sections: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    extraction_warnings: {
      type: [String],
      default: [],
    },
    is_active: {
      type: Boolean,
      default: true,
      index: true,
    },
    is_deleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true },
);

const ResumeAnalysisSchema = new mongoose.Schema(
  {
    resume_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_uploaded_resume",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    resume_version: {
      type: Number,
      required: true,
      min: 1,
    },
    idempotency_key: {
      type: String,
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ["PROCESSING", "COMPLETED", "FAILED"],
      default: "COMPLETED",
    },
    quality_score: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    quality_weights: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({ ...DEFAULT_RESUME_QUALITY_WEIGHTS }),
    },
    dimension_scores: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    section_analysis: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    skill_classification: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    ats_analysis: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    job_match: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    suggestions: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    ai_metadata: {
      provider: { type: String, default: "fallback" },
      model: { type: String, default: "rule-grounded" },
      fallback_used: { type: Boolean, default: false },
      latency_ms: { type: Number, default: 0 },
    },
    note: {
      type: String,
      default: "Resume Quality Score evaluates presentation only and never modifies official Step 13 employability scores.",
    },
  },
  { timestamps: true },
);

const ResumeRewriteSchema = new mongoose.Schema(
  {
    resume_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_uploaded_resume",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    section_name: {
      type: String,
      required: true,
      trim: true,
    },
    original_text: {
      type: String,
      required: true,
    },
    suggested_text: {
      type: String,
      required: true,
    },
    target_role: {
      type: String,
      default: "",
    },
    status: {
      type: String,
      enum: ["PENDING_REVIEW", "APPROVED", "REJECTED"],
      default: "PENDING_REVIEW",
    },
    approved_at: {
      type: Date,
      default: null,
    },
    ai_metadata: {
      provider: { type: String, default: "fallback" },
      model: { type: String, default: "rule-grounded" },
      fallback_used: { type: Boolean, default: false },
    },
  },
  { timestamps: true },
);

export const tbl_uploaded_resume =
  mongoose.models.tbl_uploaded_resume ||
  mongoose.model("tbl_uploaded_resume", UploadedResumeSchema);

export const tbl_resume_analysis =
  mongoose.models.tbl_resume_analysis ||
  mongoose.model("tbl_resume_analysis", ResumeAnalysisSchema);

export const tbl_resume_rewrite =
  mongoose.models.tbl_resume_rewrite ||
  mongoose.model("tbl_resume_rewrite", ResumeRewriteSchema);

export default tbl_uploaded_resume;
