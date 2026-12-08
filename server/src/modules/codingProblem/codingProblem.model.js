import mongoose from "mongoose";
import { CODING_LANGUAGES } from "../../utils/constants.js";

export const CODING_PROBLEM_DIFFICULTIES = ["Easy", "Medium", "Hard"];
export const CODING_DIFFICULTY_CONFIG_DEFAULTS = Object.freeze([
  {
    slug: "easy",
    name: "Easy",
    description: "Fundamental logic and basic data structure problems.",
    display_order: 1,
    is_active: true,
  },
  {
    slug: "medium",
    name: "Medium",
    description: "Intermediate algorithmic problem solving and optimization.",
    display_order: 2,
    is_active: true,
  },
  {
    slug: "hard",
    name: "Hard",
    description: "Advanced multi-concept algorithmic and optimization challenges.",
    display_order: 3,
    is_active: true,
  },
]);
export const CODING_PROBLEM_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"];
export const CODING_PROBLEM_SCOPES = ["GLOBAL", "INSTITUTE"];
export const CODING_TEST_CASE_TYPES = ["SAMPLE", "PUBLIC", "HIDDEN"];
export const CODING_CATEGORY_TYPES = ["CATEGORY", "TOPIC", "SUBTOPIC"];
export const CODING_VERSION_CHANGE_TYPES = [
  "CREATED",
  "UPDATED",
  "STATUS_CHANGED",
  "TEST_CASES_UPDATED",
  "STARTER_CODE_UPDATED",
];

const codingCategorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 120 },
    type: { type: String, enum: CODING_CATEGORY_TYPES, default: "CATEGORY" },
    parent_category_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_category",
      default: null,
    },
    icon: { type: String, default: "code", trim: true, maxlength: 60 },
    description: { type: String, default: "", trim: true, maxlength: 500 },
    display_order: { type: Number, default: 1, min: 0 },
    is_active: { type: Boolean, default: true },
    scope: { type: String, enum: CODING_PROBLEM_SCOPES, default: "GLOBAL" },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

codingCategorySchema.index(
  { slug: 1, type: 1, institute_id: 1 },
  { unique: true, partialFilterExpression: { is_deleted: { $ne: true } } }
);
codingCategorySchema.index({ type: 1, is_active: 1, is_deleted: 1 });
codingCategorySchema.index({ parent_category_id: 1, type: 1, is_deleted: 1 });

export const tbl_coding_category =
  mongoose.models.tbl_coding_category ||
  mongoose.model("tbl_coding_category", codingCategorySchema);

const codingDifficultyConfigSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      enum: ["easy", "medium", "hard"],
      lowercase: true,
      trim: true,
      unique: true,
    },
    name: { type: String, required: true, enum: CODING_PROBLEM_DIFFICULTIES, trim: true },
    description: { type: String, default: "", trim: true, maxlength: 500 },
    display_order: { type: Number, default: 1, min: 1 },
    is_active: { type: Boolean, default: true },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true }
);

codingDifficultyConfigSchema.index({ display_order: 1, is_active: 1 });

export const tbl_coding_difficulty_config =
  mongoose.models.tbl_coding_difficulty_config ||
  mongoose.model("tbl_coding_difficulty_config", codingDifficultyConfigSchema);

const codingLanguageConfigSchema = new mongoose.Schema(
  {
    language: {
      type: String,
      required: true,
      enum: Object.values(CODING_LANGUAGES),
      lowercase: true,
      trim: true,
      unique: true,
    },
    name: { type: String, default: "", trim: true, maxlength: 80 },
    slug: { type: String, default: "", trim: true, lowercase: true, maxlength: 80 },
    display_name: { type: String, required: true, trim: true, maxlength: 80 },
    version: { type: String, default: "", trim: true, maxlength: 60 },
    provider_language_id: { type: String, default: "", trim: true, maxlength: 80 },
    file_extension: { type: String, default: ".txt", trim: true, maxlength: 20 },
    syntax_mode: { type: String, default: "plaintext", trim: true, maxlength: 40 },
    is_default: { type: Boolean, default: false },
    display_order: { type: Number, default: 1, min: 1 },
    is_active: { type: Boolean, default: true },
    is_deleted: { type: Boolean, default: false },
    default_starter_code: { type: String, default: "" },
    execution_config_ref: { type: String, default: "codeExecution.service.js", trim: true },
    time_limit_ms: { type: Number, default: 2000, min: 100, max: 15000 },
    memory_limit_kb: { type: Number, default: 262144, min: 16384, max: 1048576 },
    marks: { type: Number, default: 10, min: 1 },
    scoring_mode: { type: String, enum: ["PARTIAL", "ALL_OR_NOTHING"], default: "PARTIAL" },
    output_comparison_mode: {
      type: String,
      enum: ["TRIM", "STRICT", "CASE_INSENSITIVE", "NUMERIC_TOLERANCE"],
      default: "TRIM",
    },
    numeric_tolerance: { type: Number, default: 1e-6, min: 0 },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true }
);

codingLanguageConfigSchema.index({ slug: 1 });
codingLanguageConfigSchema.index({ display_order: 1, is_active: 1 });
codingLanguageConfigSchema.index({ is_default: 1 });

export const tbl_coding_language_config =
  mongoose.models.tbl_coding_language_config ||
  mongoose.model("tbl_coding_language_config", codingLanguageConfigSchema);

const starterCodeTemplateSchema = new mongoose.Schema(
  {
    language: {
      type: String,
      required: true,
      enum: Object.values(CODING_LANGUAGES),
      lowercase: true,
      trim: true,
    },
    starter_code: { type: String, default: "" },
    function_signature: { type: String, default: "", trim: true, maxlength: 500 },
    class_or_method_name: { type: String, default: "", trim: true, maxlength: 120 },
    import_statements: { type: String, default: "" },
    boilerplate_code: { type: String, default: "" },
    is_active: { type: Boolean, default: true },
  },
  { _id: false }
);

const referenceSolutionSchema = new mongoose.Schema(
  {
    language: {
      type: String,
      required: true,
      enum: Object.values(CODING_LANGUAGES),
      lowercase: true,
      trim: true,
    },
    source_code: { type: String, required: true },
    notes: { type: String, default: "", trim: true },
  },
  { _id: false }
);

const codingProblemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    slug: { type: String, required: true, trim: true, lowercase: true, maxlength: 200 },
    description: { type: String, required: true, trim: true },
    objective: { type: String, default: "", trim: true },
    statement: { type: String, required: true, trim: true },
    input_format: { type: String, default: "", trim: true },
    output_format: { type: String, default: "", trim: true },
    constraints: { type: String, default: "", trim: true },
    structured_constraints: [
      {
        expression: { type: String, required: true, trim: true },
        description: { type: String, default: "", trim: true },
        is_numeric_range: { type: Boolean, default: false },
      },
    ],
    notes: { type: String, default: "", trim: true },
    expected_behavior: { type: String, default: "", trim: true },
    requires_sample_io: { type: Boolean, default: true },
    sample_input: { type: String, default: "" },
    sample_output: { type: String, default: "" },
    sample_explanation: { type: String, default: "", trim: true },
    samples: [
      {
        title: { type: String, default: "", trim: true, maxlength: 120 },
        input: { type: String, default: "" },
        output: { type: String, default: "" },
        explanation: { type: String, default: "", trim: true },
        order: { type: Number, default: 1, min: 1 },
        is_active: { type: Boolean, default: true },
        is_edge_case: { type: Boolean, default: false },
      },
    ],
    difficulty: {
      type: String,
      enum: CODING_PROBLEM_DIFFICULTIES,
      default: "Medium",
    },
    category_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_category",
      default: null,
    },
    category_name: { type: String, default: "", trim: true, maxlength: 100 },
    topic_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_category",
      default: null,
    },
    topic_ids: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: "tbl_coding_category",
      default: [],
    },
    topic_name: { type: String, default: "", trim: true, maxlength: 100 },
    subtopic_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_category",
      default: null,
    },
    subtopic_ids: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: "tbl_coding_category",
      default: [],
    },
    subtopic: { type: String, default: "", trim: true, maxlength: 120 },
    programming_concepts: { type: [String], default: [] },
    supported_languages: {
      type: [String],
      default: ["python", "javascript", "cpp", "java", "c"],
    },
    default_language: { type: String, default: "", lowercase: true, trim: true },
    starter_code: { type: [starterCodeTemplateSchema], default: [] },
    reference_solutions: { type: [referenceSolutionSchema], default: [] },
    expected_time_complexity: { type: String, default: "", trim: true, maxlength: 100 },
    expected_space_complexity: { type: String, default: "", trim: true, maxlength: 100 },
    time_limit_ms: { type: Number, default: 2000, min: 100, max: 15000 },
    memory_limit_kb: { type: Number, default: 262144, min: 16384, max: 1048576 },
    marks: { type: Number, default: 10, min: 1 },
    scoring_mode: { type: String, enum: ["PARTIAL", "ALL_OR_NOTHING"], default: "PARTIAL" },
    output_comparison_mode: {
      type: String,
      enum: ["TRIM", "STRICT", "CASE_INSENSITIVE", "NUMERIC_TOLERANCE"],
      default: "TRIM",
    },
    numeric_tolerance: { type: Number, default: 1e-6, min: 0 },
    tags: { type: [String], default: [] },
    hints: [
      {
        text: { type: String, required: true, trim: true },
        order: { type: Number, default: 1, min: 1 },
        is_visible_to_students: { type: Boolean, default: true },
      },
    ],
    editorial: {
      summary: { type: String, default: "", trim: true },
      approach: { type: String, default: "", trim: true },
      complexity_analysis: { type: String, default: "", trim: true },
      is_visible_to_students: { type: Boolean, default: false },
    },
    status: {
      type: String,
      enum: CODING_PROBLEM_STATUSES,
      default: "DRAFT",
    },
    scope: {
      type: String,
      enum: CODING_PROBLEM_SCOPES,
      default: "INSTITUTE",
    },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    current_version: { type: Number, default: 1, min: 1 },
    published_at: { type: Date, default: null },
    archived_at: { type: Date, default: null },
    created_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

codingProblemSchema.index(
  { slug: 1 },
  { unique: true, partialFilterExpression: { is_deleted: { $ne: true } } }
);
codingProblemSchema.index({ status: 1, scope: 1, institute_id: 1, is_deleted: 1 });
codingProblemSchema.index({ difficulty: 1, category_id: 1, topic_id: 1, is_deleted: 1 });
codingProblemSchema.index({ topic_ids: 1, subtopic_id: 1, is_deleted: 1 });
codingProblemSchema.index({ tags: 1 });

const tbl_coding_problem =
  mongoose.models.tbl_coding_problem ||
  mongoose.model("tbl_coding_problem", codingProblemSchema);

const codingProblemTestCaseSchema = new mongoose.Schema(
  {
    problem_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_problem",
      required: true,
    },
    type: {
      type: String,
      enum: CODING_TEST_CASE_TYPES,
      default: "HIDDEN",
    },
    name: { type: String, default: "", trim: true, maxlength: 120 },
    input: { type: String, default: "" },
    expected_output: { type: String, required: true },
    explanation: { type: String, default: "", trim: true },
    weight: { type: Number, default: 1, min: 0 },
    time_limit_ms: { type: Number, default: null, min: 100, max: 15000 },
    memory_limit_kb: { type: Number, default: null, min: 16384, max: 1048576 },
    order: { type: Number, default: 1, min: 1 },
    is_active: { type: Boolean, default: true },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

codingProblemTestCaseSchema.index({ problem_id: 1, order: 1, is_deleted: 1 });
codingProblemTestCaseSchema.index({ problem_id: 1, type: 1, is_active: 1 });

export const tbl_coding_problem_test_case =
  mongoose.models.tbl_coding_problem_test_case ||
  mongoose.model("tbl_coding_problem_test_case", codingProblemTestCaseSchema);

const codingProblemVersionSchema = new mongoose.Schema(
  {
    problem_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_problem",
      required: true,
    },
    version_number: { type: Number, required: true, min: 1 },
    change_type: {
      type: String,
      enum: CODING_VERSION_CHANGE_TYPES,
      default: "UPDATED",
    },
    change_summary: { type: String, default: "", trim: true, maxlength: 500 },
    status_from: { type: String, default: null },
    status_to: { type: String, default: null },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    changed_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    changed_at: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

codingProblemVersionSchema.index(
  { problem_id: 1, version_number: 1 },
  { unique: true }
);

export const tbl_coding_problem_version =
  mongoose.models.tbl_coding_problem_version ||
  mongoose.model("tbl_coding_problem_version", codingProblemVersionSchema);

const codingPracticeSubmissionSchema = new mongoose.Schema(
  {
    submission_code: { type: String, default: "", trim: true },
    problem_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_problem",
      required: true,
    },
    problem_version: { type: Number, default: 1 },
    student_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    submission_type: {
      type: String,
      enum: ["PRACTICE", "ASSESSMENT", "RECRUITMENT_ROUND"],
      default: "PRACTICE",
    },
    exam_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    attempt_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    placement_drive_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    attempt_number: { type: Number, default: 1, min: 1 },
    execution_job_id: { type: String, default: "", trim: true },
    language: {
      type: String,
      required: true,
      enum: Object.values(CODING_LANGUAGES),
      lowercase: true,
    },
    source_code: { type: String, required: true },
    mode: { type: String, enum: ["RUN_SAMPLE", "SUBMIT"], default: "RUN_SAMPLE" },
    verdict: { type: String, default: "PENDING" },
    passed_test_cases: { type: Number, default: 0 },
    total_test_cases: { type: Number, default: 0 },
    score: { type: Number, default: 0 },
    max_score: { type: Number, default: 0 },
    runtime_ms: { type: Number, default: 0 },
    memory_kb: { type: Number, default: 0 },
    compile_output: { type: String, default: "" },
    submission_status: {
      type: String,
      enum: [
        "SUBMITTED",
        "QUEUED",
        "PROCESSING",
        "EVALUATED",
        "ACCEPTED",
        "WRONG_ANSWER",
        "COMPILATION_ERROR",
        "RUNTIME_ERROR",
        "TIME_LIMIT_EXCEEDED",
        "MEMORY_LIMIT_EXCEEDED",
        "EVALUATION_FAILED",
        "CANCELLED",
      ],
      default: "EVALUATED",
    },
    evaluation_status: { type: String, enum: ["PENDING", "EVALUATED", "FAILED"], default: "EVALUATED" },
    evaluated_at: { type: Date, default: Date.now },
    scoring_mode: { type: String, enum: ["PARTIAL", "ALL_OR_NOTHING"], default: "PARTIAL" },
    public_test_summary: { type: [mongoose.Schema.Types.Mixed], default: [] },
    hidden_summary: {
      total: { type: Number, default: 0 },
      passed: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    evaluation_history: { type: [mongoose.Schema.Types.Mixed], default: [] },
  },
  { timestamps: true }
);

codingPracticeSubmissionSchema.index({ student_id: 1, problem_id: 1, createdAt: -1 });
codingPracticeSubmissionSchema.index({ problem_id: 1, createdAt: -1 });
codingPracticeSubmissionSchema.index({ student_id: 1, verdict: 1 });
codingPracticeSubmissionSchema.index({ submission_code: 1 }, { sparse: true });
codingPracticeSubmissionSchema.index({ institute_id: 1, submission_type: 1, createdAt: -1 });

export const tbl_coding_practice_submission =
  mongoose.models.tbl_coding_practice_submission ||
  mongoose.model("tbl_coding_practice_submission", codingPracticeSubmissionSchema);

const codingPracticeDraftSchema = new mongoose.Schema(
  {
    problem_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_problem",
      required: true,
    },
    student_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    language: {
      type: String,
      required: true,
      enum: Object.values(CODING_LANGUAGES),
      lowercase: true,
      trim: true,
    },
    assessment_context: { type: String, default: "PRACTICE", trim: true, maxlength: 120 },
    source_code: { type: String, default: "" },
    client_updated_at: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

codingPracticeDraftSchema.index(
  { student_id: 1, problem_id: 1, language: 1, assessment_context: 1 },
  { unique: true }
);

export const tbl_coding_practice_draft =
  mongoose.models.tbl_coding_practice_draft ||
  mongoose.model("tbl_coding_practice_draft", codingPracticeDraftSchema);

export const CODING_EXECUTION_JOB_STATUSES = [
  "PENDING",
  "QUEUED",
  "PROCESSING",
  "COMPLETED",
  "FAILED",
  "EXPIRED",
  "CANCELLED",
];

const codingExecutionJobSchema = new mongoose.Schema(
  {
    job_id: { type: String, required: true, unique: true, trim: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    problem_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_coding_problem",
      required: true,
    },
    language: {
      type: String,
      required: true,
      enum: Object.values(CODING_LANGUAGES),
      lowercase: true,
    },
    provider_language_id: { type: String, default: "", trim: true },
    provider_ref: { type: String, default: "", trim: true },
    execution_mode: {
      type: String,
      enum: ["PRACTICE_SAMPLE", "PRACTICE_CUSTOM", "PRACTICE_SUBMIT", "ASSESSMENT", "RECRUITMENT_ROUND"],
      default: "PRACTICE_SAMPLE",
    },
    exam_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    attempt_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    placement_drive_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    status: {
      type: String,
      enum: CODING_EXECUTION_JOB_STATUSES,
      default: "QUEUED",
    },
    verdict: { type: String, default: "PENDING" },
    stdout: { type: String, default: "" },
    stderr: { type: String, default: "" },
    compile_output: { type: String, default: "" },
    runtime_ms: { type: Number, default: 0 },
    memory_kb: { type: Number, default: 0 },
    passed_test_cases: { type: Number, default: 0 },
    total_test_cases: { type: Number, default: 0 },
    retry_count: { type: Number, default: 0 },
    provider_response_ms: { type: Number, default: 0 },
    failure_reason: { type: String, default: "", trim: true },
    started_at: { type: Date, default: null },
    completed_at: { type: Date, default: null },
  },
  { timestamps: true }
);

codingExecutionJobSchema.index({ student_id: 1, createdAt: -1 });
codingExecutionJobSchema.index({ status: 1, createdAt: -1 });

export const tbl_coding_execution_job =
  mongoose.models.tbl_coding_execution_job ||
  mongoose.model("tbl_coding_execution_job", codingExecutionJobSchema);

export const HIDDEN_TEST_AUDIT_ACTIONS = [
  "HIDDEN_TEST_CREATED",
  "HIDDEN_TEST_UPDATED",
  "HIDDEN_TEST_DELETED",
  "HIDDEN_TEST_TOGGLED",
  "HIDDEN_TEST_BULK_IMPORTED",
  "HIDDEN_TEST_EXPORTED",
  "HIDDEN_TEST_EVALUATED",
  "SUBMISSION_RE_EVALUATED",
  "UNAUTHORIZED_HIDDEN_ACCESS",
];

const codingHiddenTestAuditSchema = new mongoose.Schema(
  {
    actor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    role: { type: String, required: true, trim: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    action: { type: String, enum: HIDDEN_TEST_AUDIT_ACTIONS, required: true },
    problem_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_coding_problem", required: true },
    test_case_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    result: { type: String, enum: ["ALLOWED", "DENIED"], default: "ALLOWED" },
    details: { type: String, default: "", trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

codingHiddenTestAuditSchema.index({ problem_id: 1, createdAt: -1 });
codingHiddenTestAuditSchema.index({ actor_id: 1, createdAt: -1 });

export const tbl_coding_hidden_test_audit =
  mongoose.models.tbl_coding_hidden_test_audit ||
  mongoose.model("tbl_coding_hidden_test_audit", codingHiddenTestAuditSchema);

export default tbl_coding_problem;
