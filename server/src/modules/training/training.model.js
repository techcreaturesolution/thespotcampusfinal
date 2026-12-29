import mongoose from "mongoose";

export const TRAINING_LEVELS = ["Beginner", "Intermediate", "Advanced"];
export const TRAINING_MODES = ["Online", "Offline", "Hybrid"];
export const TRAINING_PROGRAM_STATUSES = [
  "DRAFT",
  "PUBLISHED",
  "SCHEDULED",
  "ONGOING",
  "COMPLETED",
  "CANCELLED",
  "ARCHIVED",
];
export const TRAINING_BATCH_STATUSES = [
  "DRAFT",
  "PLANNED",
  "OPEN_FOR_ENROLLMENT",
  "ENROLLMENT_CLOSED",
  "UPCOMING",
  "ACTIVE",
  "ONGOING",
  "ON_HOLD",
  "COMPLETED",
  "CANCELLED",
];
export const TRAINING_ENROLLMENT_STATUSES = [
  "ENROLLED",
  "CONFIRMED",
  "ACTIVE",
  "WAITLISTED",
  "IN_PROGRESS",
  "TRANSFERRED",
  "COMPLETED",
  "WITHDRAWN",
  "CANCELLED",
];
export const TRAINING_SESSION_STATUSES = [
  "SCHEDULED",
  "ONGOING",
  "COMPLETED",
  "CANCELLED",
  "RESCHEDULED",
];
export const TRAINING_MATERIAL_TYPES = [
  "PDF",
  "PRESENTATION",
  "NOTES",
  "WORKSHEET",
  "PRACTICE",
  "REFERENCE_LINK",
  "VIDEO_LINK",
  "EXTERNAL_RESOURCE",
];

const TrainingProgramSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    program_code: { type: String, required: true, trim: true, uppercase: true, maxlength: 60 },
    description: { type: String, default: "", trim: true },
    objectives: { type: String, default: "", trim: true },
    category: { type: String, required: true, trim: true, maxlength: 100 },
    training_type: { type: String, default: "TECHNICAL", trim: true, maxlength: 80 },
    level: { type: String, enum: TRAINING_LEVELS, default: "Beginner" },
    mode: { type: String, enum: TRAINING_MODES, default: "Hybrid" },
    duration_label: { type: String, default: "", trim: true },
    estimated_total_hours: { type: Number, default: 20, min: 1 },
    start_date: { type: Date, default: null },
    end_date: { type: Date, default: null },
    department_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_branch" }],
    eligible_batches: { type: [String], default: [] },
    max_capacity: { type: Number, default: 100, min: 1 },
    assigned_trainer_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    prerequisites: { type: String, default: "", trim: true },
    learning_outcomes: { type: String, default: "", trim: true },
    allow_self_enrollment: { type: Boolean, default: false },
    status: { type: String, enum: TRAINING_PROGRAM_STATUSES, default: "DRAFT", index: true },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

TrainingProgramSchema.index({ institute_id: 1, program_code: 1 }, { unique: true });
TrainingProgramSchema.index({ institute_id: 1, status: 1, category: 1 });

const TrainingBatchSchema = new mongoose.Schema(
  {
    program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      required: true,
      index: true,
    },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    batch_name: { type: String, required: true, trim: true, maxlength: 120 },
    batch_code: { type: String, required: true, trim: true, uppercase: true, maxlength: 60 },
    description: { type: String, default: "", trim: true },
    capacity: { type: Number, default: 50, min: 1 },
    mode: { type: String, enum: TRAINING_MODES, default: "Hybrid" },
    location_or_link: { type: String, default: "", trim: true },
    internal_notes: { type: String, default: "", trim: true },
    assigned_trainer_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    assigned_trainer_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    start_date: { type: Date, default: null },
    end_date: { type: Date, default: null },
    schedule_summary: { type: String, default: "", trim: true },
    status: { type: String, enum: TRAINING_BATCH_STATUSES, default: "PLANNED" },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

TrainingBatchSchema.index({ program_id: 1, batch_code: 1 }, { unique: true });

const TrainingEnrollmentSchema = new mongoose.Schema(
  {
    program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      required: true,
      index: true,
    },
    batch_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_batch",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    status: { type: String, enum: TRAINING_ENROLLMENT_STATUSES, default: "ENROLLED" },
    transferred_from_batch_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_batch", default: null },
    transfer_reason: { type: String, default: "", trim: true },
    notes: { type: String, default: "", trim: true },
    withdrawal_reason: { type: String, default: "", trim: true },
    removed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    removed_at: { type: Date, default: null },
    override_reason: { type: String, default: "", trim: true },
    overridden_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    status_history: [
      {
        from_status: String,
        to_status: String,
        changed_by: mongoose.Schema.Types.ObjectId,
        changed_at: { type: Date, default: Date.now },
        reason: String,
      },
    ],
    enrolled_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    enrolled_at: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

TrainingEnrollmentSchema.index({ batch_id: 1, student_id: 1 }, { unique: true });
TrainingEnrollmentSchema.index({ program_id: 1, student_id: 1 });

const TrainingTrainerAssignmentSchema = new mongoose.Schema(
  {
    program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      required: true,
      index: true,
    },
    batch_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_batch", default: null },
    trainer_id: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    role_label: { type: String, default: "Lead Trainer", trim: true },
    assigned_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    assigned_at: { type: Date, default: Date.now },
    is_active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

TrainingTrainerAssignmentSchema.index({ program_id: 1, trainer_id: 1, batch_id: 1 });

const TrainingModuleSchema = new mongoose.Schema(
  {
    program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      required: true,
      index: true,
    },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    curriculum_title: { type: String, default: "", trim: true },
    module_name: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", trim: true },
    objectives: { type: String, default: "", trim: true },
    sequence: { type: Number, default: 1, min: 1 },
    estimated_hours: { type: Number, default: 2, min: 0.5 },
    topic: { type: String, default: "", trim: true },
    subtopic: { type: String, default: "", trim: true },
    practical_activities: { type: String, default: "", trim: true },
    completion_criteria: { type: String, default: "", trim: true },
    is_mandatory: { type: Boolean, default: true },
    start_date: { type: Date, default: null },
    due_date: { type: Date, default: null },
    assigned_trainer_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

TrainingModuleSchema.index({ program_id: 1, sequence: 1 });

const TrainingSessionSchema = new mongoose.Schema(
  {
    program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      required: true,
      index: true,
    },
    batch_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_batch",
      required: true,
      index: true,
    },
    trainer_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    session_date: { type: Date, required: true, index: true },
    start_time: { type: String, required: true, trim: true },
    end_time: { type: String, required: true, trim: true },
    duration_minutes: { type: Number, default: 60, min: 15 },
    mode: { type: String, enum: TRAINING_MODES, default: "Online" },
    venue: { type: String, default: "", trim: true },
    meeting_link: { type: String, default: "", trim: true },
    description: { type: String, default: "", trim: true },
    objectives: { type: String, default: "", trim: true },
    status: { type: String, enum: TRAINING_SESSION_STATUSES, default: "SCHEDULED" },
    attendance_status: {
      type: String,
      enum: ["NOT_STARTED", "DRAFT", "SUBMITTED", "LOCKED"],
      default: "NOT_STARTED",
    },
    attendance_submitted_at: { type: Date, default: null },
    attendance_submitted_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    reschedule_history: [
      {
        previous_date: Date,
        previous_start_time: String,
        previous_end_time: String,
        reason: String,
        changed_at: { type: Date, default: Date.now },
        changed_by: mongoose.Schema.Types.ObjectId,
      },
    ],
  },
  { timestamps: true }
);

TrainingSessionSchema.index({ trainer_id: 1, session_date: 1 });

const TrainingMaterialSchema = new mongoose.Schema(
  {
    program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      required: true,
      index: true,
    },
    module_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_module", default: null },
    session_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_session", default: null },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    material_type: { type: String, enum: TRAINING_MATERIAL_TYPES, default: "PDF" },
    file_url: { type: String, required: true, trim: true },
    file_size_bytes: { type: Number, default: 0, min: 0 },
    mime_type: { type: String, default: "", trim: true },
    uploaded_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const TRAINER_TYPES = [
  "Internal Faculty",
  "Internal Trainer",
  "External Trainer",
  "Industry Expert",
  "Guest Trainer",
  "Visiting Faculty",
];
export const TRAINER_STATUSES = ["ACTIVE", "INACTIVE", "ARCHIVED"];
export const TRAINER_VERIFICATION_STATUSES = ["PENDING", "VERIFIED", "REJECTED"];
export const QUALIFICATION_VERIFICATION_STATUSES = [
  "Pending Verification",
  "Verified",
  "Rejected",
  "Expired",
];
export const SKILL_PROFICIENCY_LEVELS = ["Beginner", "Intermediate", "Advanced", "Expert"];

const TrainerProfileSchema = new mongoose.Schema(
  {
    user_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    department_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_branch", default: null },
    trainer_type: { type: String, enum: TRAINER_TYPES, default: "Internal Faculty" },
    name: { type: String, required: true, trim: true, maxlength: 150 },
    email: { type: String, required: true, trim: true, lowercase: true },
    contact_number: { type: String, default: "", trim: true },
    profile_photo: { type: String, default: "", trim: true },
    designation: { type: String, default: "", trim: true },
    organization: { type: String, default: "", trim: true },
    summary: { type: String, default: "", trim: true },
    total_experience_years: { type: Number, default: 0, min: 0 },
    teaching_experience_years: { type: Number, default: 0, min: 0 },
    industry_experience_years: { type: Number, default: 0, min: 0 },
    highest_qualification: { type: String, default: "", trim: true },
    specialization: { type: String, default: "", trim: true },
    achievements: { type: String, default: "", trim: true },
    skills: [
      {
        skill_name: { type: String, required: true, trim: true },
        category: { type: String, default: "General", trim: true },
        proficiency_level: { type: String, enum: SKILL_PROFICIENCY_LEVELS, default: "Intermediate" },
        years_of_experience: { type: Number, default: 1, min: 0 },
        is_primary: { type: Boolean, default: false },
      },
    ],
    qualifications: [
      {
        title: { type: String, required: true, trim: true },
        kind: { type: String, default: "Industry Certification", trim: true },
        issuing_authority: { type: String, default: "", trim: true },
        issue_date: { type: Date, default: null },
        expiry_date: { type: Date, default: null },
        document_url: { type: String, default: "", trim: true },
        verification_status: {
          type: String,
          enum: QUALIFICATION_VERIFICATION_STATUSES,
          default: "Pending Verification",
        },
        verified_by: { type: mongoose.Schema.Types.ObjectId, default: null },
        verified_at: { type: Date, default: null },
        verification_notes: { type: String, default: "", trim: true },
      },
    ],
    availability: {
      available_days: { type: [String], default: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] },
      time_slots: [
        {
          day: String,
          start_time: String,
          end_time: String,
        },
      ],
      preferred_mode: { type: String, enum: TRAINING_MODES, default: "Hybrid" },
      preferred_location: { type: String, default: "", trim: true },
      unavailable_dates: { type: [Date], default: [] },
      max_weekly_hours: { type: Number, default: 20, min: 1 },
      notes: { type: String, default: "", trim: true },
    },
    status: { type: String, enum: TRAINER_STATUSES, default: "ACTIVE", index: true },
    verification_status: {
      type: String,
      enum: TRAINER_VERIFICATION_STATUSES,
      default: "PENDING",
      index: true,
    },
    internal_notes: { type: String, default: "", trim: true },
    joining_date: { type: Date, default: Date.now },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

TrainerProfileSchema.index({ institute_id: 1, email: 1 }, { unique: true });
TrainerProfileSchema.index({ institute_id: 1, user_id: 1 }, { unique: true, sparse: true });
TrainerProfileSchema.index({ institute_id: 1, status: 1, trainer_type: 1 });

export const TRAINING_ATTENDANCE_STATUSES = ["PRESENT", "ABSENT", "LATE", "EXCUSED"];
export const ATTENDANCE_CORRECTION_STATUSES = ["PENDING", "APPROVED", "REJECTED"];

const TrainingAttendanceSchema = new mongoose.Schema(
  {
    program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      required: true,
      index: true,
    },
    batch_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_batch",
      required: true,
      index: true,
    },
    session_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_session",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    status: { type: String, enum: TRAINING_ATTENDANCE_STATUSES, required: true },
    attendance_date: { type: Date, default: Date.now },
    check_in_time: { type: String, default: "", trim: true },
    check_out_time: { type: String, default: "", trim: true },
    remarks: { type: String, default: "", trim: true },
    marked_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_locked: { type: Boolean, default: false },
    correction_requests: [
      {
        original_status: { type: String, enum: TRAINING_ATTENDANCE_STATUSES },
        requested_status: { type: String, enum: TRAINING_ATTENDANCE_STATUSES },
        reason: { type: String, required: true, trim: true },
        requested_by: mongoose.Schema.Types.ObjectId,
        requested_at: { type: Date, default: Date.now },
        review_status: { type: String, enum: ATTENDANCE_CORRECTION_STATUSES, default: "PENDING" },
        reviewed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
        reviewed_at: { type: Date, default: null },
        review_remarks: { type: String, default: "", trim: true },
      },
    ],
  },
  { timestamps: true }
);

TrainingAttendanceSchema.index({ session_id: 1, student_id: 1 }, { unique: true });
TrainingAttendanceSchema.index({ batch_id: 1, student_id: 1, status: 1 });

export const tbl_training_program =
  mongoose.models.tbl_training_program ||
  mongoose.model("tbl_training_program", TrainingProgramSchema);
export const tbl_training_batch =
  mongoose.models.tbl_training_batch ||
  mongoose.model("tbl_training_batch", TrainingBatchSchema);
export const tbl_training_enrollment =
  mongoose.models.tbl_training_enrollment ||
  mongoose.model("tbl_training_enrollment", TrainingEnrollmentSchema);
export const tbl_training_trainer_assignment =
  mongoose.models.tbl_training_trainer_assignment ||
  mongoose.model("tbl_training_trainer_assignment", TrainingTrainerAssignmentSchema);
export const tbl_training_module =
  mongoose.models.tbl_training_module ||
  mongoose.model("tbl_training_module", TrainingModuleSchema);
export const tbl_training_session =
  mongoose.models.tbl_training_session ||
  mongoose.model("tbl_training_session", TrainingSessionSchema);
export const tbl_training_material =
  mongoose.models.tbl_training_material ||
  mongoose.model("tbl_training_material", TrainingMaterialSchema);
export const tbl_trainer_profile =
  mongoose.models.tbl_trainer_profile ||
  mongoose.model("tbl_trainer_profile", TrainerProfileSchema);
export const tbl_training_attendance =
  mongoose.models.tbl_training_attendance ||
  mongoose.model("tbl_training_attendance", TrainingAttendanceSchema);

// S12-09 Training Completion Tracking
export const TRAINING_COMPLETION_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "ON_TRACK",
  "AT_RISK",
  "DELAYED",
  "REQUIREMENTS_PENDING",
  "PENDING_APPROVAL",
  "COMPLETED",
  "WITHDRAWN",
  "FAILED",
];

export const MODULE_PROGRESS_STATUSES = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
  "OVERDUE",
  "BLOCKED",
];

const TrainingCompletionRuleSchema = new mongoose.Schema(
  {
    program_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_program", required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    calculation_method: {
      type: String,
      enum: ["MODULE_BASED", "WEIGHTED"],
      default: "MODULE_BASED",
    },
    weights: {
      modules: { type: Number, default: 40, min: 0, max: 100 },
      attendance: { type: Number, default: 20, min: 0, max: 100 },
      assignments: { type: Number, default: 20, min: 0, max: 100 },
      assessments: { type: Number, default: 20, min: 0, max: 100 },
    },
    min_attendance_percentage: { type: Number, default: 75, min: 0, max: 100 },
    require_mandatory_modules: { type: Boolean, default: true },
    require_mandatory_assignments: { type: Boolean, default: true },
    require_mandatory_assessments: { type: Boolean, default: true },
    min_assessment_score_percentage: { type: Number, default: 40, min: 0, max: 100 },
    require_manual_approval: { type: Boolean, default: false },
    at_risk_days_threshold: { type: Number, default: 7, min: 1 },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true }
);

TrainingCompletionRuleSchema.index({ institute_id: 1, program_id: 1 }, { unique: true });

const TrainingProgressSchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    program_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_program", required: true, index: true },
    batch_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_batch", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    overall_progress: { type: Number, default: 0, min: 0, max: 100 },
    calculation_method: { type: String, default: "MODULE_BASED" },
    completion_status: {
      type: String,
      enum: TRAINING_COMPLETION_STATUSES,
      default: "NOT_STARTED",
      index: true,
    },
    eligibility_status: { type: String, enum: ["ELIGIBLE", "NOT_ELIGIBLE"], default: "NOT_ELIGIBLE" },
    approval_status: {
      type: String,
      enum: ["NOT_REQUIRED", "PENDING", "APPROVED", "REJECTED"],
      default: "NOT_REQUIRED",
    },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approved_at: { type: Date, default: null },
    rejection_reason: { type: String, default: "" },
    expected_completion_date: { type: Date, default: null },
    actual_completion_date: { type: Date, default: null },
    metrics_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
    trainer_remarks: [
      {
        trainer_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        remark: { type: String, required: true },
        created_at: { type: Date, default: Date.now },
      },
    ],
    status_history: [
      {
        from_status: { type: String },
        to_status: { type: String },
        actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        reason: { type: String, default: "" },
        at: { type: Date, default: Date.now },
      },
    ],
    last_calculated_at: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

TrainingProgressSchema.index({ student_id: 1, program_id: 1, batch_id: 1 }, { unique: true });

const TrainingModuleProgressSchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    program_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_program", required: true },
    batch_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_batch", required: true },
    module_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_module", required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    progress_percentage: { type: Number, default: 0, min: 0, max: 100 },
    completion_status: {
      type: String,
      enum: MODULE_PROGRESS_STATUSES,
      default: "NOT_STARTED",
    },
    completed_at: { type: Date, default: null },
    remarks: { type: String, default: "" },
  },
  { timestamps: true }
);

TrainingModuleProgressSchema.index({ student_id: 1, batch_id: 1, module_id: 1 }, { unique: true });

export const tbl_training_completion_rule =
  mongoose.models.tbl_training_completion_rule ||
  mongoose.model("tbl_training_completion_rule", TrainingCompletionRuleSchema);
export const tbl_training_progress =
  mongoose.models.tbl_training_progress ||
  mongoose.model("tbl_training_progress", TrainingProgressSchema);
export const tbl_training_module_progress =
  mongoose.models.tbl_training_module_progress ||
  mongoose.model("tbl_training_module_progress", TrainingModuleProgressSchema);

// S12-11 Training Calendar Events
export const CALENDAR_EVENT_TYPES = [
  "TRAINING_SESSION",
  "PRACTICAL_LAB",
  "WORKSHOP",
  "SEMINAR",
  "GUEST_LECTURE",
  "TRAINING_ASSESSMENT",
  "ASSIGNMENT_DEADLINE",
  "ORIENTATION",
  "REVIEW",
  "MILESTONE",
  "COMPLETION",
  "HOLIDAY",
];

export const CALENDAR_EVENT_STATUSES = [
  "SCHEDULED",
  "RESCHEDULED",
  "COMPLETED",
  "CANCELLED",
];

const TrainingCalendarEventSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    program_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_program", default: null, index: true },
    batch_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_batch", default: null, index: true },
    trainer_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    session_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_session", default: null },
    related_assignment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_assignment", default: null },
    related_assessment_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_exam", default: null },
    participant_student_ids: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_student" }],
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, default: "", trim: true },
    event_type: { type: String, enum: CALENDAR_EVENT_TYPES, default: "TRAINING_SESSION" },
    event_status: { type: String, enum: CALENDAR_EVENT_STATUSES, default: "SCHEDULED", index: true },
    start_datetime: { type: Date, required: true, index: true },
    end_datetime: { type: Date, required: true },
    timezone: { type: String, default: "Asia/Kolkata" },
    venue: { type: String, default: "", trim: true },
    meeting_link: { type: String, default: "", trim: true },
    recurrence_group_id: { type: String, default: null, index: true },
    recurrence_rule: {
      frequency: { type: String, enum: ["NONE", "DAILY", "WEEKLY"], default: "NONE" },
      weekdays: [{ type: Number }],
      end_date: { type: Date, default: null },
    },
    reminder_offsets_minutes: { type: [Number], default: [1440, 60] },
    conflict_override: {
      overridden: { type: Boolean, default: false },
      reason: { type: String, default: "" },
      overridden_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    },
    history: [
      {
        action: { type: String },
        previous_start: { type: Date, default: null },
        previous_end: { type: Date, default: null },
        new_start: { type: Date, default: null },
        new_end: { type: Date, default: null },
        reason: { type: String, default: "" },
        actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        at: { type: Date, default: Date.now },
      },
    ],
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true }
);

TrainingCalendarEventSchema.index({ institute_id: 1, start_datetime: 1, end_datetime: 1 });
TrainingCalendarEventSchema.index({ batch_id: 1, start_datetime: 1, event_status: 1 });
TrainingCalendarEventSchema.index({ trainer_id: 1, start_datetime: 1, event_status: 1 });

export const tbl_training_calendar_event =
  mongoose.models.tbl_training_calendar_event ||
  mongoose.model("tbl_training_calendar_event", TrainingCalendarEventSchema);

const TrainingFeedbackSchema = new mongoose.Schema(
  {
    program_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_program",
      required: true,
      index: true,
    },
    batch_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_training_batch",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    trainer_rating: { type: Number, required: true, min: 1, max: 5 },
    content_rating: { type: Number, required: true, min: 1, max: 5 },
    feedback: { type: String, default: "", trim: true, maxlength: 2000 },
    submitted_at: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

TrainingFeedbackSchema.index({ batch_id: 1, student_id: 1 }, { unique: true });

export const tbl_training_feedback =
  mongoose.models.tbl_training_feedback ||
  mongoose.model("tbl_training_feedback", TrainingFeedbackSchema);

export default tbl_training_program;
