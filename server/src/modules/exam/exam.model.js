import mongoose from "mongoose";
import {
  APTITUDE_LIFECYCLE_STATUS,
  APTITUDE_RESULT_VISIBILITY,
  EXAM_STATUS,
} from "../../utils/constants.js";

const ExamSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
    },
    placement_drive_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "PlacementDrive",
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
    is_aptitude_round: {
      type: Boolean,
      default: false,
    },
    assessment_kind: {
      type: String,
      enum: ["APTITUDE", "MCQ", "CODING", "GROUP_DISCUSSION", "TECHNICAL_INTERVIEW", "HR_INTERVIEW"],
      default: "APTITUDE",
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    source_question_bank_ids: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    title: {
      type: String,
      required: true,
    },
    subject: {
      type: String,
      required: true,
    },
    noOfQuestion: {
      type: Number,
      required: true,
    },
    questions: [
      {
        questionText: {
          type: String,
          required: true,
        },
        options: [
          {
            optionText: {
              type: String,
              required: true,
            },
            isCorrect: {
              type: Boolean,
              required: true,
            },
          },
        ],
        questionType: {
          type: String,
          enum: [
            "single",
            "multiple",
            "true_false",
            "fill_blank",
            "short_answer",
            "descriptive",
            "practical",
          ],
          default: "single",
        },
        accepted_answers: {
          type: [String],
          default: [],
        },
        source_prep_question_id: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "tbl_prep_question",
          default: null,
        },
        difficulty: {
          type: String,
          enum: ["easy", "medium", "hard"],
          default: "medium",
        },
        marks: {
          type: Number,
          default: 1,
          min: 0,
        },
        negative_marks: {
          type: Number,
          default: 0,
          min: 0,
        },
        explanation: {
          type: String,
          default: "",
          trim: true,
        },
        order: {
          type: Number,
          default: 1,
          min: 1,
        },
        is_active: {
          type: Boolean,
          default: true,
        },
        review_status: {
          type: String,
          enum: ["PENDING_REVIEW", "APPROVED", "REJECTED"],
          default: "APPROVED",
        },
        ai_request_id: {
          type: String,
          default: null,
        },
        ai_provider: {
          type: String,
          default: null,
        },
      },
    ],
    timeLimit: {
      type: Number,
      required: true,
    },
    generatedFromJD: {
      type: Boolean,
      default: false,
    },
    ai_review_required: {
      type: Boolean,
      default: false,
    },
    ai_generation_meta: {
      requestId: { type: String, default: null },
      provider: { type: String, default: null },
      model: { type: String, default: null },
      generationStatus: { type: String, default: null },
    },
    status: {
      type: String,
      enum: Object.values(EXAM_STATUS),
      default: EXAM_STATUS.PUBLISHED,
    },
    // Proctoring settings
    proctoring: {
      enabled: {
        type: Boolean,
        default: true,
      },
      tabLockEnabled: {
        type: Boolean,
        default: true,
      },
      cameraEnabled: {
        type: Boolean,
        default: true,
      },
      cameraIntervalSeconds: {
        type: Number,
        default: 30,
      },
      maxViolations: {
        type: Number,
        default: 5,
      },
      autoSubmitOnMaxViolations: {
        type: Boolean,
        default: true,
      },
      fullScreenRequired: {
        type: Boolean,
        default: true,
      },
      copyPasteDisabled: {
        type: Boolean,
        default: true,
      },
      rightClickDisabled: {
        type: Boolean,
        default: true,
      },
      screenshotBlocked: {
        type: Boolean,
        default: true,
      },
    },
    passingScore: {
      type: Number,
      default: 0,
    },
    instructions: {
      type: String,
      default: "",
    },
    // S7-02 Aptitude Round Configuration & Lifecycle
    total_marks: {
      type: Number,
      default: 0,
      min: 0,
    },
    passing_marks: {
      type: Number,
      default: 0,
      min: 0,
    },
    passing_percentage: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    negative_marking_enabled: {
      type: Boolean,
      default: false,
    },
    default_negative_marks: {
      type: Number,
      default: 0,
      min: 0,
    },
    randomize_questions: {
      type: Boolean,
      default: false,
    },
    randomize_options: {
      type: Boolean,
      default: false,
    },
    max_attempts: {
      type: Number,
      default: 1,
      min: 1,
    },
    window_start_at: {
      type: Date,
      default: null,
    },
    window_end_at: {
      type: Date,
      default: null,
    },
    auto_submit_on_timeout: {
      type: Boolean,
      default: true,
    },
    result_visibility: {
      type: String,
      enum: Object.values(APTITUDE_RESULT_VISIBILITY),
      default: APTITUDE_RESULT_VISIBILITY.PUBLISHED_ONLY,
    },
    lifecycle_status: {
      type: String,
      enum: Object.values(APTITUDE_LIFECYCLE_STATUS),
      default: APTITUDE_LIFECYCLE_STATUS.CONFIGURED,
    },
    results_published_at: {
      type: Date,
      default: null,
    },
    results_published_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    exam_version: {
      type: Number,
      default: 1,
      min: 1,
    },
    hr_config: {
      allow_manual_override: { type: Boolean, default: false },
      required_interviewers_count: { type: Number, default: 1, min: 1 },
      require_all_panel_evaluations: { type: Boolean, default: false },
      max_candidates_per_slot: { type: Number, default: 1, min: 1 },
    },
    // S7-09 Central Interview Scheduling Configuration
    scheduling_config: {
      duration_minutes: { type: Number, default: 30, min: 5, max: 240 },
      buffer_minutes: { type: Number, default: 10, min: 0, max: 60 },
      working_hours_start: { type: String, default: "10:00" },
      working_hours_end: { type: String, default: "18:00" },
      break_start: { type: String, default: "13:00" },
      break_end: { type: String, default: "14:00" },
      min_notice_hours: { type: Number, default: 2, min: 0 },
      max_horizon_days: { type: Number, default: 14, min: 1 },
      max_reschedules: { type: Number, default: 2, min: 0 },
      require_candidate_confirmation: { type: Boolean, default: false },
      timezone: { type: String, default: "Asia/Kolkata" },
      reminder_offsets_minutes: { type: [Number], default: [1440, 60, 15] },
    },
    // S7-10 Configurable Feedback Template
    feedback_template: {
      categories: {
        type: [String],
        default: ["TECHNICAL", "COMMUNICATION", "PROBLEM_SOLVING", "PROFESSIONALISM", "OVERALL"],
      },
      required_fields: {
        type: [String],
        default: ["strengths", "overall_comments"],
      },
      auto_publish: { type: Boolean, default: false },
      require_completed_interview: { type: Boolean, default: true },
      deadline_hours_after_interview: { type: Number, default: 24, min: 1 },
    },
    // S7-04 Coding Round Configuration & Problems
    allowed_languages: {
      type: [String],
      default: ["python", "javascript", "cpp", "java", "c"],
    },
    assigned_candidate_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "tbl_student",
      },
    ],
    default_language: {
      type: String,
      default: "",
      lowercase: true,
      trim: true,
    },
    submission_limit_per_problem: {
      type: Number,
      default: 10,
      min: 1,
    },
    global_submission_limit: {
      type: Number,
      default: 50,
      min: 1,
    },
    problems: [
      {
        title: { type: String, required: true, trim: true, maxlength: 200 },
        source_library_problem_id: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "tbl_coding_problem",
          default: null,
        },
        problem_version: { type: Number, default: 1 },
        statement: { type: String, required: true, trim: true },
        input_format: { type: String, default: "", trim: true },
        output_format: { type: String, default: "", trim: true },
        constraints: { type: String, default: "", trim: true },
        examples: [
          {
            input: { type: String, default: "" },
            output: { type: String, default: "" },
            explanation: { type: String, default: "" },
          },
        ],
        difficulty: { type: String, enum: ["easy", "medium", "hard"], default: "medium" },
        marks: { type: Number, default: 10, min: 1 },
        time_limit_ms: { type: Number, default: 2000, min: 100, max: 15000 },
        memory_limit_kb: { type: Number, default: 262144, min: 16384, max: 1048576 },
        supported_languages: { type: [String], default: [] },
        tags: { type: [String], default: [] },
        order: { type: Number, default: 1, min: 1 },
        is_active: { type: Boolean, default: true },
        test_cases: [
          {
            input: { type: String, default: "" },
            expected_output: { type: String, required: true },
            is_sample: { type: Boolean, default: false },
            weight: { type: Number, default: 1, min: 0 },
            is_active: { type: Boolean, default: true },
          },
        ],
      },
    ],
    // S7-05 Group Discussion (GD) Configuration, Topics, Criteria & Groups
    gd_config: {
      prep_time_minutes: { type: Number, default: 5, min: 0 },
      discussion_duration_minutes: { type: Number, default: 20, min: 1 },
      min_participants_per_group: { type: Number, default: 4, min: 1 },
      max_participants_per_group: { type: Number, default: 10, min: 1 },
      assignment_mode: { type: String, enum: ["manual", "automatic", "random"], default: "automatic" },
      reveal_topic_on_start: { type: Boolean, default: false },
      require_attendance: { type: Boolean, default: true },
    },
    gd_topics: [
      {
        title: { type: String, required: true, trim: true, maxlength: 200 },
        description: { type: String, default: "", trim: true },
        instructions: { type: String, default: "", trim: true },
        prep_time_minutes: { type: Number, default: 5, min: 0 },
        discussion_duration_minutes: { type: Number, default: 20, min: 1 },
        is_active: { type: Boolean, default: true },
      },
    ],
    gd_criteria: [
      {
        name: { type: String, required: true, trim: true, maxlength: 100 },
        description: { type: String, default: "", trim: true },
        max_score: { type: Number, default: 10, min: 1 },
        weight: { type: Number, default: 1, min: 0.1 },
        is_mandatory: { type: Boolean, default: true },
        scope: { type: String, enum: ["individual", "group"], default: "individual" },
        is_active: { type: Boolean, default: true },
      },
    ],
    gd_groups: [
      {
        group_name: { type: String, required: true, trim: true, maxlength: 100 },
        group_number: { type: Number, required: true, min: 1 },
        topic_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        scheduled_at: { type: Date, default: null },
        actual_started_at: { type: Date, default: null },
        actual_ended_at: { type: Date, default: null },
        venue: { type: String, default: "", trim: true },
        meeting_link: { type: String, default: "", trim: true },
        meeting_platform: { type: String, default: "", trim: true },
        session_status: {
          type: String,
          enum: ["CREATED", "SCHEDULED", "READY", "IN_PROGRESS", "COMPLETED", "EVALUATED", "RESULT_PUBLISHED", "CANCELLED"],
          default: "CREATED",
        },
        evaluators: [
          {
            user_id: { type: mongoose.Schema.Types.ObjectId, required: true },
            role: { type: String, default: "TPO" },
            is_primary: { type: Boolean, default: false },
          },
        ],
        group_score: { type: Number, default: null },
        participants: [
          {
            student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
            application_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_application", default: null },
            attendance_status: {
              type: String,
              enum: ["pending", "present", "absent", "late", "excused"],
              default: "pending",
            },
            attendance_marked_at: { type: Date, default: null },
            attendance_marked_by: { type: mongoose.Schema.Types.ObjectId, default: null },
            criterion_scores: [
              {
                criterion_id: { type: String, required: true },
                score: { type: Number, required: true, min: 0 },
                comment: { type: String, default: "" },
              },
            ],
            individual_score: { type: Number, default: null },
            group_score: { type: Number, default: null },
            final_score: { type: Number, default: null },
            percentage: { type: Number, default: null },
            passed: { type: Boolean, default: null },
            recommendation: { type: String, default: "", trim: true },
            comments: { type: String, default: "", trim: true },
            private_notes: { type: String, default: "", trim: true },
            evaluation_status: {
              type: String,
              enum: ["NOT_STARTED", "IN_PROGRESS", "SUBMITTED", "EVALUATED", "REVIEW_REQUIRED", "PUBLISHED"],
              default: "NOT_STARTED",
            },
            evaluated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
            evaluated_at: { type: Date, default: null },
          },
        ],
      },
    ],
    // S12-07 Training Assessment Context
    module_scope: {
      type: String,
      enum: ["PLACEMENT", "TRAINING"],
      default: "PLACEMENT",
      index: true,
    },
    training_program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      default: null,
      index: true,
    },
    training_batch_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_batch",
      default: null,
      index: true,
    },
    training_batch_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "tbl_training_batch",
      },
    ],
    training_category: {
      type: String,
      default: "KNOWLEDGE_ASSESSMENT",
      trim: true,
    },
    evaluation_method: {
      type: String,
      enum: ["AUTO", "MANUAL", "HYBRID", "RUBRIC"],
      default: "AUTO",
    },
    assigned_evaluator_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    delivery_mode: {
      type: String,
      enum: ["ONLINE", "OFFLINE", "HYBRID"],
      default: "ONLINE",
    },
    location_or_link: {
      type: String,
      default: "",
      trim: true,
    },
    rubric_criteria: [
      {
        criterion_name: { type: String, required: true },
        description: { type: String, default: "" },
        max_marks: { type: Number, required: true, min: 0 },
      },
    ],
    schedule_history: [
      {
        window_start_at: { type: Date },
        window_end_at: { type: Date },
        reason: { type: String, default: "" },
        changed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
        changed_at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

ExamSchema.index({ institute_id: 1, placement_drive_id: 1, stage_id: 1 });
ExamSchema.index({ institute_id: 1, job_id: 1, round_id: 1 });
ExamSchema.index({ lifecycle_status: 1, window_start_at: 1, window_end_at: 1 });
ExamSchema.index({ institute_id: 1, module_scope: 1, training_program_id: 1, training_batch_id: 1 });

export default mongoose.model("tbl_exam", ExamSchema);
