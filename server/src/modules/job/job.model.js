import mongoose from "mongoose";
import { JOB_CLOSURE_REASONS, JOB_LIFECYCLE_STATUS, JOB_TYPE, STATUS, STIPEND_FREQUENCY, WORK_MODE } from "../../utils/constants.js";

const JobSchema = new mongoose.Schema(
  {
    job_company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
    },
    created_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    created_by_role: {
      type: String,
      default: "",
    },
    job_title: {
      type: String,
    },
    job_position: {
      type: String,
    },
    job_type: {
      type: String,
      enum: Object.values(JOB_TYPE),
      default: JOB_TYPE.FULL_TIME,
    },
    job_work_mode: {
      type: String,
      enum: Object.values(WORK_MODE),
      required: true,
    },
    job_location: {
      country: {
        type: String,
      },
      state: {
        type: String,
      },
      city: {
        type: String,
      },
    },
    job_skills: {
      type: String,
    },
    job_reg_end_date: {
      type: String,
    },
    job_salary: {
      type: String,
    },
    job_exp: {
      type: String,
    },
    job_noofposition: {
      type: String,
    },
    job_desc: {
      type: String,
    },
    job_status: {
      type: String,
      default: STATUS.ACTIVE,
    },
    approved_colleges: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "tbl_college",
      },
    ],
    job_college: [
      {
        job_university_id: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "tbl_university",
        },
        job_college_id: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "tbl_college",
        },
        job_degree_id: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "tbl_degree",
        },
        job_branch_id: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "tbl_branch",
        },
      },
    ],
    job_level: [
      {
        level_type: String,
        level_name: String,
      },
    ],
    target_degree: {
      type: mongoose.Schema.Types.Mixed,
    },
    // Multi-round recruitment (S7-01 extended)
    has_multiple_rounds: {
      type: Boolean,
      default: false,
    },
    rounds_version: {
      type: Number,
      default: 1,
      min: 1,
    },
    rounds: [
      {
        round_number: {
          type: Number,
          required: true,
          min: 1,
        },
        round_key: {
          type: String,
          trim: true,
          uppercase: true,
          maxlength: 100,
          default: "",
        },
        round_type: {
          type: String,
          enum: [
            "registration",
            "screening",
            "assessment",
            "aptitude",
            "mcq",
            "aptitude_test",
            "coding",
            "coding_test",
            "assignment",
            "group_discussion",
            "technical_interview",
            "video_interview",
            "hr_interview",
            "document_verification",
            "final_selection",
            "offer",
            "joining",
            "custom",
          ],
          required: true,
        },
        round_name: {
          type: String,
          required: true,
          trim: true,
          maxlength: 120,
        },
        round_description: {
          type: String,
          default: "",
          trim: true,
          maxlength: 1000,
        },
        pass_criteria: {
          type: String,
          default: "",
          trim: true,
          maxlength: 500,
        },
        is_eliminatory: {
          type: Boolean,
          default: true,
        },
        active: {
          type: Boolean,
          default: true,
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
        requires_attendance: {
          type: Boolean,
          default: false,
        },
        interview_mode: {
          type: String,
          enum: ["video_conference", "in_person", "phone", "none"],
          default: "none",
        },
        duration_minutes: {
          type: Number,
          default: 60,
          min: 1,
        },
        scheduled_start_at: {
          type: Date,
          default: null,
        },
        scheduled_end_at: {
          type: Date,
          default: null,
        },
        status: {
          type: String,
          enum: ["draft", "pending", "active", "completed", "cancelled", "archived"],
          default: "pending",
        },
        updated_by: {
          type: mongoose.Schema.Types.ObjectId,
          default: null,
        },
        updated_at: {
          type: Date,
          default: null,
        },
      },
    ],
    // S3-02: Internship-specific lifecycle & opportunity fields
    internship_duration: {
      type: String,
      default: "",
      trim: true,
    },
    internship_start_date: {
      type: Date,
      default: null,
    },
    internship_end_date: {
      type: Date,
      default: null,
    },
    stipend_amount: {
      type: Number,
      default: null,
      min: 0,
    },
    stipend_frequency: {
      type: String,
      enum: ["", ...Object.values(STIPEND_FREQUENCY)],
      default: "",
    },
    ppo_available: {
      type: Boolean,
      default: false,
    },
    eligible_courses: [
      {
        type: String,
        trim: true,
      },
    ],
    eligible_year_semester: {
      type: String,
      default: "",
      trim: true,
    },
    openings_count: {
      type: Number,
      default: null,
      min: 0,
    },
    // S3-01: Canonical Institute & Job Lifecycle fields
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
    },
    lifecycle_status: {
      type: String,
      enum: [...Object.values(JOB_LIFECYCLE_STATUS), "PENDING_APPROVAL"],
      default: JOB_LIFECYCLE_STATUS.PUBLISHED,
    },
    lifecycle_version: {
      type: Number,
      default: 1,
    },
    status_reason: {
      type: String,
      default: "",
      trim: true,
    },
    closure_reason: {
      type: String,
      default: "",
      trim: true,
    },
    closure_reason_code: {
      type: String,
      enum: ["", ...Object.values(JOB_CLOSURE_REASONS)],
      default: "",
    },
    application_deadline: {
      type: Date,
      default: null,
    },
    published_at: {
      type: Date,
      default: null,
    },
    paused_at: {
      type: Date,
      default: null,
    },
    closed_at: {
      type: Date,
      default: null,
    },
    expired_at: {
      type: Date,
      default: null,
    },
    cancelled_at: {
      type: Date,
      default: null,
    },
    archived_at: {
      type: Date,
      default: null,
    },
    approved_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    approved_at: {
      type: Date,
      default: null,
    },
    published_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    closed_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    updated_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    // S3-04: Review workflow fields
    assigned_reviewer_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    assigned_reviewer_role: {
      type: String,
      default: "",
    },
    review_submitted_at: {
      type: Date,
      default: null,
    },
    reviewed_at: {
      type: Date,
      default: null,
    },
    reviewed_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    reviewed_version: {
      type: Number,
      default: null,
    },
    review_decision: {
      type: String,
      enum: ["", "APPROVED", "CHANGES_REQUESTED", "REJECTED"],
      default: "",
    },
    review_comment: {
      type: String,
      default: "",
      trim: true,
    },
    internal_review_notes: {
      type: String,
      default: "",
      trim: true,
    },
    change_requested_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    change_requested_at: {
      type: Date,
      default: null,
    },
    change_request_reason: {
      type: String,
      default: "",
      trim: true,
    },
    review_history: [
      {
        action: { type: String, required: true },
        reviewer_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        reviewer_role: { type: String, default: "" },
        from_status: { type: String, default: "" },
        to_status: { type: String, default: "" },
        decision: { type: String, default: "" },
        reason: { type: String, default: "" },
        comment: { type: String, default: "" },
        assigned_to_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        assigned_to_role: { type: String, default: "" },
        review_version: { type: Number, default: null },
        changed_at: { type: Date, default: Date.now },
      },
    ],
    lifecycle_history: [
      {
        from_status: { type: String, default: "" },
        to_status: { type: String, required: true },
        action: { type: String, required: true },
        actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        actor_role: { type: String, default: "" },
        reason: { type: String, default: "" },
        metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
        changed_at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

JobSchema.index({ job_company_id: 1, lifecycle_status: 1, createdAt: -1 });
JobSchema.index({ institute_id: 1, lifecycle_status: 1, createdAt: -1 });
JobSchema.index({ lifecycle_status: 1, application_deadline: 1 });
JobSchema.index({ lifecycle_status: 1, job_type: 1, job_work_mode: 1, application_deadline: 1, createdAt: -1 });
JobSchema.index({ lifecycle_status: 1, assigned_reviewer_id: 1, createdAt: -1 });

export default mongoose.model("tbl_jobpost", JobSchema);
