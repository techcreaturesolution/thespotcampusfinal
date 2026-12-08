import mongoose from "mongoose";

export const READINESS_CATEGORY_KEYS = Object.freeze([
  "APTITUDE",
  "TECHNICAL",
  "CODING",
  "COMMUNICATION",
  "TRAINING",
  "INTERVIEW",
  "ACADEMIC",
  "PLACEMENT_PREPARATION",
]);

export const MISSING_DATA_POLICIES = Object.freeze([
  "EXCLUDE_AND_REWEIGHT",
  "TREAT_AS_ZERO",
  "MINIMUM_EVIDENCE_REQUIRED",
]);

export const ATTEMPT_POLICIES = Object.freeze(["BEST", "LATEST", "AVERAGE"]);

export const COMPONENT_DATA_SOURCES = Object.freeze([
  "APTITUDE_EXAM",
  "PREP_MOCK_TEST",
  "CODING_PRACTICE",
  "TRAINING_ASSESSMENT",
  "TRAINING_ATTENDANCE",
  "TRAINING_COMPLETION",
  "ASSIGNMENT",
  "INTERVIEW_FEEDBACK",
  "ACADEMIC_PROFILE",
]);

export const COMPONENT_CALCULATION_METHODS = Object.freeze([
  "LATEST_ATTEMPT",
  "BEST_ATTEMPT",
  "AVERAGE_ATTEMPT",
  "WEIGHTED_AVERAGE",
  "COMPLETION_PERCENTAGE",
  "ATTENDANCE_PERCENTAGE",
  "ASSESSMENT_PERFORMANCE",
  "CONFIGURABLE_AGGREGATION",
]);

export const COMPATIBLE_CALCULATION_METHODS = Object.freeze({
  APTITUDE_EXAM: ["LATEST_ATTEMPT", "BEST_ATTEMPT", "AVERAGE_ATTEMPT", "WEIGHTED_AVERAGE", "ASSESSMENT_PERFORMANCE", "CONFIGURABLE_AGGREGATION"],
  PREP_MOCK_TEST: ["LATEST_ATTEMPT", "BEST_ATTEMPT", "AVERAGE_ATTEMPT", "WEIGHTED_AVERAGE", "ASSESSMENT_PERFORMANCE", "CONFIGURABLE_AGGREGATION"],
  CODING_PRACTICE: ["LATEST_ATTEMPT", "BEST_ATTEMPT", "AVERAGE_ATTEMPT", "WEIGHTED_AVERAGE", "ASSESSMENT_PERFORMANCE", "CONFIGURABLE_AGGREGATION"],
  TRAINING_ASSESSMENT: ["LATEST_ATTEMPT", "BEST_ATTEMPT", "AVERAGE_ATTEMPT", "WEIGHTED_AVERAGE", "ASSESSMENT_PERFORMANCE", "CONFIGURABLE_AGGREGATION"],
  TRAINING_ATTENDANCE: ["ATTENDANCE_PERCENTAGE", "AVERAGE_ATTEMPT", "LATEST_ATTEMPT", "CONFIGURABLE_AGGREGATION"],
  TRAINING_COMPLETION: ["COMPLETION_PERCENTAGE", "AVERAGE_ATTEMPT", "LATEST_ATTEMPT", "BEST_ATTEMPT", "CONFIGURABLE_AGGREGATION"],
  ASSIGNMENT: ["LATEST_ATTEMPT", "BEST_ATTEMPT", "AVERAGE_ATTEMPT", "WEIGHTED_AVERAGE", "COMPLETION_PERCENTAGE", "ASSESSMENT_PERFORMANCE", "CONFIGURABLE_AGGREGATION"],
  INTERVIEW_FEEDBACK: ["LATEST_ATTEMPT", "BEST_ATTEMPT", "AVERAGE_ATTEMPT", "WEIGHTED_AVERAGE", "ASSESSMENT_PERFORMANCE", "CONFIGURABLE_AGGREGATION"],
  ACADEMIC_PROFILE: ["LATEST_ATTEMPT", "AVERAGE_ATTEMPT", "BEST_ATTEMPT", "CONFIGURABLE_AGGREGATION"],
});

export const COMPONENT_NORMALIZATION_METHODS = Object.freeze([
  "PERCENTAGE",
  "SCALE_0_100",
  "CGPA_10_TO_100",
  "RATING_5_TO_100",
]);

export const DEFAULT_SCORE_COMPONENTS = Object.freeze([
  {
    name: "Aptitude Assessment",
    code: "APTITUDE_ASSESSMENT",
    description: "Core aptitude exam & mock test performance",
    category_key: "APTITUDE",
    data_source: "APTITUDE_EXAM",
    source_reference: {},
    weight: 60,
    min_score: 0,
    max_score: 100,
    calculation_method: "BEST_ATTEMPT",
    normalization_method: "PERCENTAGE",
    min_required_attempts: 1,
    attempt_selection_rule: "BEST",
    is_enabled: true,
    is_mandatory: true,
    display_order: 1,
  },
  {
    name: "Preparation Mock Tests",
    code: "PREP_MOCK_TESTS",
    description: "Practice & preparation mock tests",
    category_key: "APTITUDE",
    data_source: "PREP_MOCK_TEST",
    source_reference: {},
    weight: 40,
    min_score: 0,
    max_score: 100,
    calculation_method: "AVERAGE_ATTEMPT",
    normalization_method: "PERCENTAGE",
    min_required_attempts: 1,
    attempt_selection_rule: "AVERAGE",
    is_enabled: true,
    is_mandatory: false,
    display_order: 2,
  },
  {
    name: "Technical Knowledge",
    code: "TECHNICAL_KNOWLEDGE",
    description: "Technical interview & domain evaluation",
    category_key: "TECHNICAL",
    data_source: "INTERVIEW_FEEDBACK",
    source_reference: { metric: "technical" },
    weight: 100,
    min_score: 0,
    max_score: 100,
    calculation_method: "AVERAGE_ATTEMPT",
    normalization_method: "RATING_5_TO_100",
    min_required_attempts: 1,
    attempt_selection_rule: "AVERAGE",
    is_enabled: true,
    is_mandatory: false,
    display_order: 1,
  },
  {
    name: "Coding Practice & DSA",
    code: "CODING_PRACTICE_DSA",
    description: "Evaluated coding submissions & test-case pass rate",
    category_key: "CODING",
    data_source: "CODING_PRACTICE",
    source_reference: {},
    weight: 100,
    min_score: 0,
    max_score: 100,
    calculation_method: "BEST_ATTEMPT",
    normalization_method: "PERCENTAGE",
    min_required_attempts: 1,
    attempt_selection_rule: "BEST",
    is_enabled: true,
    is_mandatory: true,
    display_order: 1,
  },
  {
    name: "Communication Skills",
    code: "COMMUNICATION_SKILLS",
    description: "Communication rating from interview feedback",
    category_key: "COMMUNICATION",
    data_source: "INTERVIEW_FEEDBACK",
    source_reference: { metric: "communication" },
    weight: 100,
    min_score: 0,
    max_score: 100,
    calculation_method: "AVERAGE_ATTEMPT",
    normalization_method: "RATING_5_TO_100",
    min_required_attempts: 1,
    attempt_selection_rule: "AVERAGE",
    is_enabled: true,
    is_mandatory: false,
    display_order: 1,
  },
  {
    name: "Training Completion",
    code: "TRAINING_COMPLETION",
    description: "Overall training program completion progress",
    category_key: "TRAINING",
    data_source: "TRAINING_COMPLETION",
    source_reference: {},
    weight: 60,
    min_score: 0,
    max_score: 100,
    calculation_method: "COMPLETION_PERCENTAGE",
    normalization_method: "PERCENTAGE",
    min_required_attempts: 1,
    attempt_selection_rule: "LATEST",
    is_enabled: true,
    is_mandatory: true,
    display_order: 1,
  },
  {
    name: "Training Attendance",
    code: "TRAINING_ATTENDANCE",
    description: "Session attendance percentage across enrolled batches",
    category_key: "TRAINING",
    data_source: "TRAINING_ATTENDANCE",
    source_reference: {},
    weight: 40,
    min_score: 0,
    max_score: 100,
    calculation_method: "ATTENDANCE_PERCENTAGE",
    normalization_method: "PERCENTAGE",
    min_required_attempts: 1,
    attempt_selection_rule: "AVERAGE",
    is_enabled: true,
    is_mandatory: false,
    display_order: 2,
  },
  {
    name: "Mock Interview",
    code: "MOCK_INTERVIEW",
    description: "Overall mock & technical interview evaluation",
    category_key: "INTERVIEW",
    data_source: "INTERVIEW_FEEDBACK",
    source_reference: { metric: "overall" },
    weight: 100,
    min_score: 0,
    max_score: 100,
    calculation_method: "AVERAGE_ATTEMPT",
    normalization_method: "RATING_5_TO_100",
    min_required_attempts: 1,
    attempt_selection_rule: "AVERAGE",
    is_enabled: true,
    is_mandatory: false,
    display_order: 1,
  },
  {
    name: "Academic Performance",
    code: "ACADEMIC_PERFORMANCE",
    description: "Student CGPA / academic percentage",
    category_key: "ACADEMIC",
    data_source: "ACADEMIC_PROFILE",
    source_reference: {},
    weight: 100,
    min_score: 0,
    max_score: 100,
    calculation_method: "LATEST_ATTEMPT",
    normalization_method: "CGPA_10_TO_100",
    min_required_attempts: 1,
    attempt_selection_rule: "LATEST",
    is_enabled: true,
    is_mandatory: false,
    display_order: 1,
  },
  {
    name: "Assignment Performance",
    code: "ASSIGNMENT_PERFORMANCE",
    description: "Evaluated training & placement assignments",
    category_key: "PLACEMENT_PREPARATION",
    data_source: "ASSIGNMENT",
    source_reference: {},
    weight: 100,
    min_score: 0,
    max_score: 100,
    calculation_method: "AVERAGE_ATTEMPT",
    normalization_method: "PERCENTAGE",
    min_required_attempts: 1,
    attempt_selection_rule: "AVERAGE",
    is_enabled: true,
    is_mandatory: false,
    display_order: 1,
  },
]);

export const DEFAULT_READINESS_CATEGORIES = Object.freeze([
  {
    key: "APTITUDE",
    name: "Aptitude Readiness",
    description: "Aptitude tests and practice assessments",
    weight: 15,
    min_score: 0,
    max_score: 100,
    enabled: true,
    calculation_method: "NORMALIZED_PERCENTAGE",
    attempt_policy: "BEST",
    min_evidence_count: 1,
    missing_data_policy: "EXCLUDE_AND_REWEIGHT",
  },
  {
    key: "TECHNICAL",
    name: "Technical Readiness",
    description: "Technical assessments and technical interview evaluations",
    weight: 20,
    min_score: 0,
    max_score: 100,
    enabled: true,
    calculation_method: "NORMALIZED_PERCENTAGE",
    attempt_policy: "AVERAGE",
    min_evidence_count: 1,
    missing_data_policy: "EXCLUDE_AND_REWEIGHT",
  },
  {
    key: "CODING",
    name: "Coding Readiness",
    description: "Coding submissions, test-case results, and coding assessments",
    weight: 20,
    min_score: 0,
    max_score: 100,
    enabled: true,
    calculation_method: "NORMALIZED_PERCENTAGE",
    attempt_policy: "BEST",
    min_evidence_count: 1,
    missing_data_policy: "EXCLUDE_AND_REWEIGHT",
  },
  {
    key: "COMMUNICATION",
    name: "Communication Readiness",
    description: "Communication assessments and interview feedback",
    weight: 10,
    min_score: 0,
    max_score: 100,
    enabled: true,
    calculation_method: "NORMALIZED_PERCENTAGE",
    attempt_policy: "AVERAGE",
    min_evidence_count: 1,
    missing_data_policy: "EXCLUDE_AND_REWEIGHT",
  },
  {
    key: "TRAINING",
    name: "Training Readiness",
    description: "Training completion, attendance, and assessment results",
    weight: 10,
    min_score: 0,
    max_score: 100,
    enabled: true,
    calculation_method: "NORMALIZED_PERCENTAGE",
    attempt_policy: "LATEST",
    min_evidence_count: 1,
    missing_data_policy: "EXCLUDE_AND_REWEIGHT",
  },
  {
    key: "INTERVIEW",
    name: "Interview Readiness",
    description: "Mock interviews and interview evaluation records",
    weight: 10,
    min_score: 0,
    max_score: 100,
    enabled: true,
    calculation_method: "NORMALIZED_PERCENTAGE",
    attempt_policy: "AVERAGE",
    min_evidence_count: 1,
    missing_data_policy: "EXCLUDE_AND_REWEIGHT",
  },
  {
    key: "ACADEMIC",
    name: "Academic Readiness",
    description: "Academic performance and eligibility-related records",
    weight: 5,
    min_score: 0,
    max_score: 100,
    enabled: true,
    calculation_method: "NORMALIZED_PERCENTAGE",
    attempt_policy: "LATEST",
    min_evidence_count: 1,
    missing_data_policy: "EXCLUDE_AND_REWEIGHT",
  },
  {
    key: "PLACEMENT_PREPARATION",
    name: "Placement Preparation",
    description: "Mock placement tests, assignments, and recruitment preparation",
    weight: 10,
    min_score: 0,
    max_score: 100,
    enabled: true,
    calculation_method: "NORMALIZED_PERCENTAGE",
    attempt_policy: "AVERAGE",
    min_evidence_count: 1,
    missing_data_policy: "EXCLUDE_AND_REWEIGHT",
  },
]);

export const DEFAULT_READINESS_LEVELS = Object.freeze([
  { label: "Highly Ready", min_score: 85, max_score: 100 },
  { label: "Ready", min_score: 70, max_score: 84.99 },
  { label: "Developing", min_score: 50, max_score: 69.99 },
  { label: "Needs Improvement", min_score: 0, max_score: 49.99 },
]);

const ReadinessCategoryConfigSchema = new mongoose.Schema(
  {
    key: { type: String, enum: READINESS_CATEGORY_KEYS, required: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    weight: { type: Number, required: true, min: 0, max: 100 },
    min_score: { type: Number, default: 0, min: 0 },
    max_score: { type: Number, default: 100, max: 100 },
    enabled: { type: Boolean, default: true },
    calculation_method: { type: String, default: "NORMALIZED_PERCENTAGE" },
    attempt_policy: { type: String, enum: ATTEMPT_POLICIES, default: "AVERAGE" },
    min_evidence_count: { type: Number, default: 1, min: 0 },
    missing_data_policy: {
      type: String,
      enum: MISSING_DATA_POLICIES,
      default: "EXCLUDE_AND_REWEIGHT",
    },
  },
  { _id: false },
);

const ReadinessConfigSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    config_version: { type: Number, required: true, min: 1, default: 1 },
    is_active: { type: Boolean, default: true, index: true },
    effective_date: { type: Date, default: Date.now },
    min_overall_evidence_categories: { type: Number, default: 2, min: 1, max: 8 },
    min_coverage_percentage: { type: Number, default: 0, min: 0, max: 100 },
    categories: { type: [ReadinessCategoryConfigSchema], default: () => [...DEFAULT_READINESS_CATEGORIES] },
    levels: [
      {
        label: { type: String, required: true },
        min_score: { type: Number, required: true },
        max_score: { type: Number, required: true },
      },
    ],
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

ReadinessConfigSchema.index({ institute_id: 1, config_version: 1 }, { unique: true });

export const tbl_readiness_config =
  mongoose.models.tbl_readiness_config ||
  mongoose.model("tbl_readiness_config", ReadinessConfigSchema);

const StudentReadinessScoreSchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    config_version: { type: Number, default: 1 },
    component_config_version: { type: Number, default: 1 },
    overall_score: { type: Number, default: null, min: 0, max: 100 },
    readiness_level: { type: String, default: "Insufficient Data", index: true },
    calculation_status: {
      type: String,
      enum: ["CALCULATED", "INSUFFICIENT_DATA", "STALE", "FAILED"],
      default: "INSUFFICIENT_DATA",
      index: true,
    },
    evidence_coverage_percentage: { type: Number, default: 0, min: 0, max: 100 },
    applicable_weight_sum: { type: Number, default: 0 },
    category_breakdown: { type: Array, default: [] },
    component_breakdown: { type: Array, default: [] },
    missing_categories: { type: [String], default: [] },
    included_components: { type: [String], default: [] },
    excluded_components: { type: [String], default: [] },
    included_component_count: { type: Number, default: 0 },
    excluded_component_count: { type: Number, default: 0 },
    last_calculated_at: { type: Date, default: Date.now },
    last_error: { type: String, default: "" },
  },
  { timestamps: true },
);

StudentReadinessScoreSchema.index({ institute_id: 1, student_id: 1 }, { unique: true });

export const tbl_student_readiness_score =
  mongoose.models.tbl_student_readiness_score ||
  mongoose.model("tbl_student_readiness_score", StudentReadinessScoreSchema);

const StudentReadinessHistorySchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    config_version: { type: Number, default: 1 },
    component_config_version: { type: Number, default: 1 },
    overall_score: { type: Number, default: null },
    readiness_level: { type: String, default: "Insufficient Data" },
    calculation_status: { type: String, default: "CALCULATED" },
    evidence_coverage_percentage: { type: Number, default: 0 },
    category_breakdown: { type: Array, default: [] },
    component_breakdown: { type: Array, default: [] },
    included_components: { type: [String], default: [] },
    excluded_components: { type: [String], default: [] },
    previous_score: { type: Number, default: null },
    score_delta: { type: Number, default: 0 },
    percentage_change: { type: Number, default: null },
    previous_level: { type: String, default: null },
    change_status: {
      type: String,
      enum: ["INITIAL", "IMPROVED", "DECLINED", "UNCHANGED"],
      default: "INITIAL",
    },
    config_changed: { type: Boolean, default: false },
    snapshot_status: {
      type: String,
      enum: ["PUBLISHED", "DRAFT", "FAILED", "SUPERSEDED"],
      default: "PUBLISHED",
      index: true,
    },
    trigger_source: { type: String, default: "MANUAL" },
    idempotency_key: { type: String, default: null },
    calculated_at: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true },
);

StudentReadinessHistorySchema.index({ student_id: 1, calculated_at: -1 });

export const tbl_student_readiness_history =
  mongoose.models.tbl_student_readiness_history ||
  mongoose.model("tbl_student_readiness_history", StudentReadinessHistorySchema);

const ReadinessRecalcJobSchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    trigger_source: { type: String, default: "AUTO_EVENT" },
    idempotency_key: { type: String, required: true, trim: true },
    status: {
      type: String,
      enum: ["PENDING", "PROCESSING", "COMPLETED", "FAILED"],
      default: "PENDING",
      index: true,
    },
    retry_count: { type: Number, default: 0, min: 0 },
    last_error: { type: String, default: "" },
    scheduled_for: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

ReadinessRecalcJobSchema.index({ idempotency_key: 1 }, { unique: true });
ReadinessRecalcJobSchema.index({ status: 1, scheduled_for: 1 });

export const tbl_readiness_recalc_job =
  mongoose.models.tbl_readiness_recalc_job ||
  mongoose.model("tbl_readiness_recalc_job", ReadinessRecalcJobSchema);

const ScoreComponentSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    description: { type: String, default: "", trim: true },
    category_key: { type: String, enum: READINESS_CATEGORY_KEYS, required: true, index: true },
    data_source: { type: String, enum: COMPONENT_DATA_SOURCES, required: true },
    source_reference: { type: mongoose.Schema.Types.Mixed, default: {} },
    weight: { type: Number, required: true, min: 0, max: 100 },
    min_score: { type: Number, default: 0, min: 0, max: 100 },
    max_score: { type: Number, default: 100, min: 1, max: 100 },
    calculation_method: { type: String, enum: COMPONENT_CALCULATION_METHODS, required: true },
    normalization_method: { type: String, enum: COMPONENT_NORMALIZATION_METHODS, default: "PERCENTAGE" },
    min_required_attempts: { type: Number, default: 1, min: 1 },
    attempt_selection_rule: { type: String, enum: ATTEMPT_POLICIES, default: "AVERAGE" },
    is_enabled: { type: Boolean, default: true, index: true },
    is_mandatory: { type: Boolean, default: false },
    display_order: { type: Number, default: 0 },
    effective_date: { type: Date, default: Date.now },
    config_version: { type: Number, default: 1, min: 1 },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

ScoreComponentSchema.index(
  { institute_id: 1, code: 1 },
  { unique: true, partialFilterExpression: { is_deleted: false } },
);
ScoreComponentSchema.index({ institute_id: 1, category_key: 1, is_enabled: 1, display_order: 1 });

export const tbl_score_component =
  mongoose.models.tbl_score_component ||
  mongoose.model("tbl_score_component", ScoreComponentSchema);

const ScoreComponentHistorySchema = new mongoose.Schema(
  {
    component_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_score_component", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    component_code: { type: String, required: true },
    category_key: { type: String, enum: READINESS_CATEGORY_KEYS, required: true },
    config_version: { type: Number, required: true, min: 1 },
    action: {
      type: String,
      enum: ["CREATED", "UPDATED", "ACTIVATED", "DEACTIVATED", "WEIGHTS_UPDATED"],
      required: true,
    },
    previous_state: { type: mongoose.Schema.Types.Mixed, default: null },
    new_state: { type: mongoose.Schema.Types.Mixed, default: null },
    changed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    changed_at: { type: Date, default: Date.now, index: true },
    reason: { type: String, default: "" },
  },
  { timestamps: true },
);

ScoreComponentHistorySchema.index({ component_id: 1, config_version: -1 });

export const tbl_score_component_history =
  mongoose.models.tbl_score_component_history ||
  mongoose.model("tbl_score_component_history", ScoreComponentHistorySchema);

export default tbl_student_readiness_score;
