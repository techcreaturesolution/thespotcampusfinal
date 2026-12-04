import mongoose from "mongoose";

export const ASSIGNMENT_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  SCHEDULED: "SCHEDULED",
  ACTIVE: "ACTIVE",
  UNDER_EVALUATION: "UNDER_EVALUATION",
  EVALUATED: "EVALUATED",
  CLOSED: "CLOSED",
  ARCHIVED: "ARCHIVED",
});

export const ASSIGNMENT_TYPE = Object.freeze({
  MCQ: "MCQ",
  MULTIPLE_SELECT: "MULTIPLE_SELECT",
  SHORT_ANSWER: "SHORT_ANSWER",
  LONG_ANSWER: "LONG_ANSWER",
  CODING: "CODING",
  PROGRAMMING: "PROGRAMMING",
  FILE_UPLOAD: "FILE_UPLOAD",
  PROJECT: "PROJECT",
  PRACTICAL: "PRACTICAL",
  SUBJECTIVE: "SUBJECTIVE",
});

export const SUBMISSION_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  SUBMITTED: "SUBMITTED",
  LATE_SUBMITTED: "LATE_SUBMITTED",
  RESUBMISSION_REQUESTED: "RESUBMISSION_REQUESTED",
  UNDER_EVALUATION: "UNDER_EVALUATION",
  EVALUATED: "EVALUATED",
});

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
  "image/png",
  "image/jpeg",
]);

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

const AssignmentSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    assignment_code: { type: String, required: true, trim: true, uppercase: true, maxlength: 80 },
    description: { type: String, default: "" },
    instructions: { type: String, default: "" },
    category: { type: String, default: "PRACTICE", trim: true },
    subject_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_prep_subject", default: null },
    topic: { type: String, default: "", trim: true },
    difficulty_level: { type: String, enum: ["easy", "medium", "hard", "mixed"], default: "medium" },
    learning_objectives: [{ type: String, trim: true }],
    assignment_type: {
      type: String,
      enum: Object.values(ASSIGNMENT_TYPE),
      default: ASSIGNMENT_TYPE.FILE_UPLOAD,
    },
    total_marks: { type: Number, required: true, min: 1 },
    passing_marks: { type: Number, default: 0, min: 0 },
    start_at: { type: Date, default: null },
    due_at: { type: Date, required: true },
    publish_at: { type: Date, default: null },
    allow_late_submission: { type: Boolean, default: false },
    late_penalty_percentage: { type: Number, default: 0, min: 0, max: 100 },
    max_attempts: { type: Number, default: 1, min: 1 },
    estimated_minutes: { type: Number, default: 30, min: 1 },
    visibility: { type: String, enum: ["TARGETED", "ALL_INSTITUTE"], default: "TARGETED" },
    status: {
      type: String,
      enum: Object.values(ASSIGNMENT_STATUS),
      default: ASSIGNMENT_STATUS.DRAFT,
      index: true,
    },
    results_published: { type: Boolean, default: false },
    assigned_evaluator_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    eligibility_rule_set: { type: mongoose.Schema.Types.Mixed, default: null },
    coding_problem: {
      supported_languages: [{ type: String }],
      test_cases: { type: Array, default: [] },
    },
    reminder_intervals_minutes: [{ type: Number }],
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

AssignmentSchema.index({ institute_id: 1, assignment_code: 1 }, { unique: true });

export const tbl_assignment =
  mongoose.models.tbl_assignment || mongoose.model("tbl_assignment", AssignmentSchema);

const AssignmentQuestionSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true, index: true },
    question_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_prep_question", default: null },
    question_text: { type: String, required: true },
    question_type: { type: String, default: "MCQ" },
    options: [{ text: String }],
    correct_option_indices: [{ type: Number }],
    marks: { type: Number, default: 1, min: 0 },
    sequence: { type: Number, default: 1 },
  },
  { timestamps: true },
);

export const tbl_assignment_question =
  mongoose.models.tbl_assignment_question ||
  mongoose.model("tbl_assignment_question", AssignmentQuestionSchema);

const AssignmentAllocationSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    deadline_override: { type: Date, default: null },
    status: { type: String, enum: ["ASSIGNED", "SUBMITTED", "EVALUATED"], default: "ASSIGNED" },
    assigned_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

AssignmentAllocationSchema.index({ assignment_id: 1, student_id: 1 }, { unique: true });

export const tbl_assignment_allocation =
  mongoose.models.tbl_assignment_allocation ||
  mongoose.model("tbl_assignment_allocation", AssignmentAllocationSchema);

const AssignmentSubmissionSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    attempt_number: { type: Number, default: 1, min: 1 },
    status: {
      type: String,
      enum: Object.values(SUBMISSION_STATUS),
      default: SUBMISSION_STATUS.DRAFT,
    },
    answers: { type: Array, default: [] },
    text_response: { type: String, default: "" },
    coding_submission: { type: mongoose.Schema.Types.Mixed, default: null },
    is_late: { type: Boolean, default: false },
    submitted_at: { type: Date, default: null },
    marks_obtained: { type: Number, default: null },
    evaluated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    results_published: { type: Boolean, default: false },
  },
  { timestamps: true },
);

AssignmentSubmissionSchema.index({ assignment_id: 1, student_id: 1 }, { unique: true });

export const tbl_assignment_submission =
  mongoose.models.tbl_assignment_submission ||
  mongoose.model("tbl_assignment_submission", AssignmentSubmissionSchema);

const AssignmentSubmissionVersionSchema = new mongoose.Schema(
  {
    submission_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment_submission", required: true, index: true },
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    attempt_number: { type: Number, required: true },
    snapshot: { type: mongoose.Schema.Types.Mixed, required: true },
    submitted_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

export const tbl_assignment_submission_version =
  mongoose.models.tbl_assignment_submission_version ||
  mongoose.model("tbl_assignment_submission_version", AssignmentSubmissionVersionSchema);

const AssignmentAttachmentSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true, index: true },
    submission_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment_submission", default: null },
    uploaded_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    file_name: { type: String, required: true },
    mime_type: { type: String, required: true },
    file_size_bytes: { type: Number, required: true },
    storage_path: { type: String, required: true },
    is_reference_material: { type: Boolean, default: false },
  },
  { timestamps: true },
);

export const tbl_assignment_attachment =
  mongoose.models.tbl_assignment_attachment ||
  mongoose.model("tbl_assignment_attachment", AssignmentAttachmentSchema);

const AssignmentRubricSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true, unique: true },
    criteria: [
      {
        criterion_name: { type: String, required: true },
        description: { type: String, default: "" },
        max_marks: { type: Number, required: true, min: 0 },
        weightage: { type: Number, default: 1, min: 0 },
        levels: { type: Array, default: [] },
      },
    ],
  },
  { timestamps: true },
);

export const tbl_assignment_rubric =
  mongoose.models.tbl_assignment_rubric ||
  mongoose.model("tbl_assignment_rubric", AssignmentRubricSchema);

const AssignmentEvaluationSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true },
    submission_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment_submission", required: true, unique: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    evaluator_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    rubric_scores: { type: Array, default: [] },
    total_marks_awarded: { type: Number, default: 0 },
    late_penalty_applied: { type: Number, default: 0 },
    final_marks: { type: Number, default: 0 },
    decision: {
      type: String,
      enum: ["APPROVED", "REJECTED", "RESUBMISSION_REQUESTED"],
      default: "APPROVED",
    },
    audit_trail: { type: Array, default: [] },
  },
  { timestamps: true },
);

export const tbl_assignment_evaluation =
  mongoose.models.tbl_assignment_evaluation ||
  mongoose.model("tbl_assignment_evaluation", AssignmentEvaluationSchema);

const AssignmentFeedbackSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true },
    submission_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment_submission", required: true, index: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    evaluator_id: { type: mongoose.Schema.Types.ObjectId, required: true },
    comment: { type: String, default: "" },
    detailed_feedback: { type: String, default: "" },
  },
  { timestamps: true },
);

export const tbl_assignment_feedback =
  mongoose.models.tbl_assignment_feedback ||
  mongoose.model("tbl_assignment_feedback", AssignmentFeedbackSchema);

const AssignmentReminderSchema = new mongoose.Schema(
  {
    assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", required: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    interval_minutes: { type: Number, required: true },
    sent_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

AssignmentReminderSchema.index(
  { assignment_id: 1, student_id: 1, interval_minutes: 1 },
  { unique: true },
);

export const tbl_assignment_reminder =
  mongoose.models.tbl_assignment_reminder ||
  mongoose.model("tbl_assignment_reminder", AssignmentReminderSchema);

export default tbl_assignment;
