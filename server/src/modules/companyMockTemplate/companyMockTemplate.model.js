import mongoose from "mongoose";

export const COMPANY_MOCK_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  ARCHIVED: "ARCHIVED",
});

export const QUESTION_SELECTION_MODE = Object.freeze({
  FIXED: "FIXED",
  RANDOM: "RANDOM",
  RULE_BASED: "RULE_BASED",
});

const CompanyMockTemplateSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      required: true,
      index: true,
    },
    company_name: { type: String, required: true, trim: true },
    company_logo: { type: String, default: "" },
    template_name: { type: String, required: true, trim: true, maxlength: 200 },
    template_code: { type: String, required: true, trim: true, uppercase: true, maxlength: 80 },
    description: { type: String, default: "" },
    instructions: { type: String, default: "" },
    recruitment_category: { type: String, default: "ONLINE_ASSESSMENT", trim: true },
    job_role: { type: String, default: "", trim: true },
    job_domain: { type: String, default: "", trim: true },
    difficulty_level: {
      type: String,
      enum: ["easy", "medium", "hard", "mixed"],
      default: "mixed",
    },
    total_questions: { type: Number, required: true, min: 1 },
    total_marks: { type: Number, required: true, min: 1 },
    total_duration_minutes: { type: Number, required: true, min: 1 },
    passing_percentage: { type: Number, default: 40, min: 0, max: 100 },
    negative_marking: { type: Boolean, default: false },
    negative_mark_value: { type: Number, default: 0.25, min: 0 },
    max_attempts: { type: Number, default: 3, min: 1 },
    shuffle_questions: { type: Boolean, default: true },
    shuffle_options: { type: Boolean, default: false },
    show_results_immediately: { type: Boolean, default: true },
    associated_drive_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_placement_drive" }],
    status: {
      type: String,
      enum: Object.values(COMPANY_MOCK_STATUS),
      default: COMPANY_MOCK_STATUS.DRAFT,
      index: true,
    },
    current_version: { type: Number, default: 1, min: 1 },
    generated_mock_test_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_mocktest",
      default: null,
    },
    published_at: { type: Date, default: null },
    archived_at: { type: Date, default: null },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

CompanyMockTemplateSchema.index(
  { institute_id: 1, template_code: 1 },
  { unique: true },
);
CompanyMockTemplateSchema.index({ company_id: 1, status: 1, is_deleted: 1 });

export const tbl_company_mock_template =
  mongoose.models.tbl_company_mock_template ||
  mongoose.model("tbl_company_mock_template", CompanyMockTemplateSchema);

const CompanyMockSectionSchema = new mongoose.Schema(
  {
    template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_mock_template",
      required: true,
      index: true,
    },
    version_number: { type: Number, default: 1, min: 1 },
    section_name: { type: String, required: true, trim: true },
    section_sequence: { type: Number, default: 1, min: 1 },
    question_count: { type: Number, required: true, min: 1 },
    marks_per_question: { type: Number, default: 1, min: 0 },
    negative_marks: { type: Number, default: 0, min: 0 },
    section_duration_minutes: { type: Number, default: 15, min: 1 },
    is_mandatory: { type: Boolean, default: true },
    difficulty_distribution: {
      easy: { type: Number, default: 0, min: 0 },
      medium: { type: Number, default: 0, min: 0 },
      hard: { type: Number, default: 0, min: 0 },
    },
  },
  { timestamps: true },
);

CompanyMockSectionSchema.index({ template_id: 1, version_number: 1, section_sequence: 1 });

export const tbl_company_mock_section =
  mongoose.models.tbl_company_mock_section ||
  mongoose.model("tbl_company_mock_section", CompanyMockSectionSchema);

const CompanyMockQuestionRuleSchema = new mongoose.Schema(
  {
    template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_mock_template",
      required: true,
      index: true,
    },
    section_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_mock_section",
      default: null,
    },
    version_number: { type: Number, default: 1, min: 1 },
    selection_mode: {
      type: String,
      enum: Object.values(QUESTION_SELECTION_MODE),
      default: QUESTION_SELECTION_MODE.RANDOM,
    },
    fixed_question_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_prep_question" }],
    subject_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_prep_subject" }],
    topics: [{ type: String, trim: true }],
    difficulties: [{ type: String, enum: ["easy", "medium", "hard"] }],
    question_types: [{ type: String, trim: true }],
    question_count: { type: Number, required: true, min: 1 },
    avoid_duplicates: { type: Boolean, default: true },
  },
  { timestamps: true },
);

export const tbl_company_mock_question_rule =
  mongoose.models.tbl_company_mock_question_rule ||
  mongoose.model("tbl_company_mock_question_rule", CompanyMockQuestionRuleSchema);

const CompanyMockTemplateVersionSchema = new mongoose.Schema(
  {
    template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_mock_template",
      required: true,
      index: true,
    },
    version_number: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: Object.values(COMPANY_MOCK_STATUS),
      default: COMPANY_MOCK_STATUS.DRAFT,
    },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    generated_mock_test_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_mocktest",
      default: null,
    },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    published_at: { type: Date, default: null },
  },
  { timestamps: true },
);

CompanyMockTemplateVersionSchema.index(
  { template_id: 1, version_number: 1 },
  { unique: true },
);

export const tbl_company_mock_template_version =
  mongoose.models.tbl_company_mock_template_version ||
  mongoose.model("tbl_company_mock_template_version", CompanyMockTemplateVersionSchema);

const CompanyMockAttemptMappingSchema = new mongoose.Schema(
  {
    template_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company_mock_template",
      required: true,
      index: true,
    },
    version_number: { type: Number, required: true, min: 1 },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    mock_test_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_mocktest",
      required: true,
    },
    attempt_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_testattempt",
      required: true,
      unique: true,
    },
    schedule_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_practice_schedule",
      default: null,
    },
    frozen_config: { type: mongoose.Schema.Types.Mixed, default: {} },
    section_breakdown: { type: Array, default: [] },
  },
  { timestamps: true },
);

CompanyMockAttemptMappingSchema.index({ student_id: 1, template_id: 1, version_number: 1 });
CompanyMockAttemptMappingSchema.index({ company_id: 1, student_id: 1 });

export const tbl_company_mock_attempt_mapping =
  mongoose.models.tbl_company_mock_attempt_mapping ||
  mongoose.model("tbl_company_mock_attempt_mapping", CompanyMockAttemptMappingSchema);

export default tbl_company_mock_template;
