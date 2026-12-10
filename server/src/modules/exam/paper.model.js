import mongoose from "mongoose";

const PaperSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    exam_id: {
      type: String,
      required: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
    },
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
      default: null,
    },
    application_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_application",
      default: null,
    },
    stage_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    round_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    attempt_number: {
      type: Number,
      default: 1,
      min: 1,
    },
    expires_at: {
      type: Date,
      default: null,
    },
    submission_reason: {
      type: String,
      enum: ["", "manual", "timeout", "proctoring_violation", "auto_closed"],
      default: "",
    },
    positive_marks: {
      type: Number,
      default: 0,
    },
    negative_marks: {
      type: Number,
      default: 0,
    },
    final_score: {
      type: Number,
      default: 0,
    },
    max_score: {
      type: Number,
      default: 0,
    },
    percentage: {
      type: Number,
      default: 0,
    },
    correct_count: {
      type: Number,
      default: 0,
    },
    incorrect_count: {
      type: Number,
      default: 0,
    },
    unanswered_count: {
      type: Number,
      default: 0,
    },
    passed: {
      type: Boolean,
      default: null,
    },
    evaluation_status: {
      type: String,
      enum: ["pending", "evaluated"],
      default: "pending",
    },
    evaluated_at: {
      type: Date,
      default: null,
    },
    result_published: {
      type: Boolean,
      default: false,
    },
    result_published_at: {
      type: Date,
      default: null,
    },
    question_order: {
      type: [String],
      default: [],
    },
    answers: [
      {
        question_id: {
          type: String,
          required: true,
        },
        selectedOption: [String],
        text_answer: {
          type: String,
          default: "",
        },
      },
    ],
    score: {
      type: Number,
      default: 0,
    },
    // Proctoring data
    proctoring: {
      violations: [
        {
          type: {
            type: String,
            enum: [
              "tab_switch",
              "face_not_detected",
              "multiple_faces",
              "browser_resize",
              "copy_paste",
              "right_click",
              "screenshot_attempt",
              "devtools_open",
              "excessive_movement",
            ],
          },
          timestamp: {
            type: Date,
            default: Date.now,
          },
          details: String,
        },
      ],
      cameraSnapshots: [
        {
          imageUrl: String,
          timestamp: {
            type: Date,
            default: Date.now,
          },
          faceDetected: {
            type: Boolean,
            default: true,
          },
          multipleFaces: {
            type: Boolean,
            default: false,
          },
        },
      ],
      totalViolations: {
        type: Number,
        default: 0,
      },
      trustScore: {
        type: Number,
        default: 100,
      },
      autoSubmitted: {
        type: Boolean,
        default: false,
      },
      autoSubmitReason: String,
      startedAt: Date,
      submittedAt: Date,
      totalTimeSpentSeconds: Number,
      browserInfo: String,
      ipAddress: String,
    },
    status: {
      type: String,
      enum: ["in_progress", "submitted", "auto_submitted", "evaluated"],
      default: "in_progress",
    },
    is_archived: {
      type: Boolean,
      default: false,
    },
    archived_at: {
      type: Date,
      default: null,
    },
    archived_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    archive_reason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 500,
    },
    // S7-04 Coding Round Drafts & Submissions
    code_drafts: [
      {
        problem_id: { type: String, required: true },
        language: { type: String, required: true },
        source_code: { type: String, default: "" },
        updated_at: { type: Date, default: Date.now },
      },
    ],
    coding_submissions: [
      {
        submission_number: { type: Number, required: true, min: 1 },
        problem_id: { type: String, required: true },
        language: { type: String, required: true },
        source_code: { type: String, required: true },
        submitted_at: { type: Date, default: Date.now },
        execution_status: {
          type: String,
          enum: ["PENDING", "QUEUED", "RUNNING", "COMPILED", "EVALUATED", "FAILED"],
          default: "PENDING",
        },
        evaluation_status: {
          type: String,
          enum: ["PENDING", "QUEUED", "RUNNING", "COMPILED", "EVALUATED", "FAILED"],
          default: "PENDING",
        },
        verdict: {
          type: String,
          enum: [
            "ACCEPTED",
            "WRONG_ANSWER",
            "COMPILATION_ERROR",
            "RUNTIME_ERROR",
            "TIME_LIMIT_EXCEEDED",
            "MEMORY_LIMIT_EXCEEDED",
          ],
          default: "WRONG_ANSWER",
        },
        score: { type: Number, default: 0 },
        max_score: { type: Number, default: 0 },
        passed_test_cases: { type: Number, default: 0 },
        total_test_cases: { type: Number, default: 0 },
        compile_output: { type: String, default: "" },
        runtime_ms: { type: Number, default: 0 },
        memory_kb: { type: Number, default: 0 },
      },
    ],
    problems_attempted: { type: Number, default: 0 },
    problems_solved: { type: Number, default: 0 },
    // S12-07 Training Assessment Evaluation & Context
    training_batch_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_batch",
      default: null,
      index: true,
    },
    manual_evaluations: [
      {
        question_id: { type: String, default: "" },
        marks_awarded: { type: Number, default: 0 },
        max_marks: { type: Number, default: 0 },
        evaluator_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        remarks: { type: String, default: "" },
        evaluated_at: { type: Date, default: Date.now },
      },
    ],
    rubric_scores: [
      {
        criterion_name: { type: String, default: "" },
        marks_awarded: { type: Number, default: 0 },
        max_marks: { type: Number, default: 0 },
        remarks: { type: String, default: "" },
      },
    ],
    trainer_feedback: { type: String, default: "" },
    evaluation_history: [
      {
        evaluator_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        final_score: { type: Number, default: 0 },
        is_draft: { type: Boolean, default: false },
        remarks: { type: String, default: "" },
        evaluated_at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

PaperSchema.index({ exam_id: 1, student_id: 1, attempt_number: 1 });
PaperSchema.index({ student_id: 1, createdAt: -1 });
PaperSchema.index({ institute_id: 1, placement_drive_id: 1, stage_id: 1 });
PaperSchema.index({ application_id: 1, exam_id: 1 });
PaperSchema.index({ training_batch_id: 1, exam_id: 1 });

export default mongoose.model("tbl_paper", PaperSchema);
