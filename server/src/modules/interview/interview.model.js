import mongoose from "mongoose";
import { INTERVIEW_STATUS } from "../../utils/constants.js";

const InterviewSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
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
    exam_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_exam",
      default: null,
    },
    job_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_jobpost",
      default: null,
    },
    round_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      default: null,
    },
    scheduled_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    candidate_round_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_candidate_round",
    },
    interview_mode: {
      type: String,
      enum: ["video_conference", "in_person", "phone"],
      default: "video_conference",
    },
    scheduled_at: {
      type: Date,
      required: true,
    },
    duration_minutes: {
      type: Number,
      default: 60,
    },
    // Video conference
    room_id: {
      type: String,
      unique: true,
      sparse: true,
    },
    meeting_link: {
      type: String,
      default: "",
    },
    // Status
    status: {
      type: String,
      enum: Object.values(INTERVIEW_STATUS),
      default: INTERVIEW_STATUS.SCHEDULED,
    },
    started_at: {
      type: Date,
    },
    ended_at: {
      type: Date,
    },
    // Evaluation
    interviewer_notes: {
      type: String,
      default: "",
    },
    rating: {
      type: Number,
      min: 1,
      max: 10,
      default: null,
    },
    recommendation: {
      type: String,
      enum: ["strong_yes", "yes", "maybe", "no", "strong_no", "STRONG_HIRE", "HIRE", "HOLD", "REJECT", ""],
      default: "",
    },
    // S7-06 Technical Interview Session Lifecycle, Format, Panel & Multi-Interviewer Evaluations
    interview_format: {
      type: String,
      enum: ["online", "offline", "hybrid"],
      default: "online",
    },
    venue: { type: String, default: "", trim: true },
    meeting_platform: { type: String, default: "", trim: true },
    joining_instructions: { type: String, default: "", trim: true },
    session_lifecycle: {
      type: String,
      enum: [
        "CREATED",
        "SCHEDULED",
        "RESCHEDULED",
        "READY",
        "IN_PROGRESS",
        "COMPLETED",
        "EVALUATED",
        "RESULT_PUBLISHED",
        "CANCELLED",
        "NO_SHOW",
        "ABSENT",
      ],
      default: "SCHEDULED",
    },
    timezone: { type: String, default: "Asia/Kolkata", trim: true },
    evaluation_mode: {
      type: String,
      enum: ["independent", "panel", "combined"],
      default: "panel",
    },
    interviewers: [
      {
        user_id: { type: mongoose.Schema.Types.ObjectId, required: true },
        role: { type: String, default: "Recruiter" },
        is_primary: { type: Boolean, default: false },
        weight: { type: Number, default: 1, min: 0.1 },
      },
    ],
    attendance_status: {
      type: String,
      enum: ["pending", "present", "absent", "late", "excused"],
      default: "pending",
    },
    attendance_marked_at: { type: Date, default: null },
    attendance_marked_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    evaluations: [
      {
        interviewer_id: { type: mongoose.Schema.Types.ObjectId, required: true },
        criterion_scores: [
          {
            criterion_id: { type: String, required: true },
            score: { type: Number, required: true, min: 0 },
            comment: { type: String, default: "" },
          },
        ],
        observations: { type: String, default: "" },
        topics_covered: { type: [String], default: [] },
        strengths: { type: String, default: "" },
        weaknesses: { type: String, default: "" },
        comments: { type: String, default: "" },
        private_notes: { type: String, default: "" },
        score: { type: Number, default: 0 },
        percentage: { type: Number, default: 0 },
        recommendation: {
          type: String,
          enum: ["STRONG_HIRE", "HIRE", "HOLD", "REJECT", "STRONGLY_RECOMMEND", "RECOMMEND", "NOT_RECOMMEND", ""],
          default: "",
        },
        evaluation_status: {
          type: String,
          enum: ["NOT_STARTED", "IN_PROGRESS", "SUBMITTED", "REVIEW_REQUIRED", "EVALUATED", "PUBLISHED"],
          default: "EVALUATED",
        },
        submitted_at: { type: Date, default: null },
      },
    ],
    final_score: { type: Number, default: null },
    max_score: { type: Number, default: 100 },
    percentage: { type: Number, default: null },
    passed: { type: Boolean, default: null },
    hr_outcome: {
      type: String,
      enum: ["PASSED", "FAILED", "HOLD", "REQUIRES_REVIEW", ""],
      default: "",
    },
    final_recommendation: {
      type: String,
      enum: ["STRONG_HIRE", "HIRE", "HOLD", "REJECT", "STRONGLY_RECOMMEND", "RECOMMEND", "NOT_RECOMMEND", ""],
      default: "",
    },
    result_published: { type: Boolean, default: false },
    result_published_at: { type: Date, default: null },
    session_version: { type: Number, default: 1, min: 1 },
    // S7-09 Interview Scheduling, History & Idempotency
    scheduling_type: {
      type: String,
      enum: ["INDIVIDUAL_INTERVIEW", "PANEL_INTERVIEW", "GROUP_SESSION"],
      default: "INDIVIDUAL_INTERVIEW",
    },
    buffer_minutes: { type: Number, default: 10, min: 0 },
    candidate_confirmation_status: {
      type: String,
      enum: ["PENDING_CONFIRMATION", "CONFIRMED", "DECLINED", "RESCHEDULE_REQUESTED"],
      default: "PENDING_CONFIRMATION",
    },
    confirmed_at: { type: Date, default: null },
    reschedule_count: { type: Number, default: 0, min: 0 },
    idempotency_key: { type: String, default: undefined },
    calendar_sync_status: { type: String, enum: ["PENDING", "SYNCED", "FAILED"], default: "PENDING" },
    schedule_history: [
      {
        scheduled_at: { type: Date, required: true },
        duration_minutes: { type: Number, required: true },
        venue: { type: String, default: "" },
        meeting_link: { type: String, default: "" },
        changed_by: { type: mongoose.Schema.Types.ObjectId, default: null },
        changed_at: { type: Date, default: Date.now },
        reason: { type: String, default: "" },
        status: { type: String, enum: ["CURRENT", "RESCHEDULED", "CANCELLED"], default: "CURRENT" },
      },
    ],
  },
  { timestamps: true },
);

InterviewSchema.index({ institute_id: 1, placement_drive_id: 1, stage_id: 1 });
InterviewSchema.index({ student_id: 1, scheduled_at: 1 });
InterviewSchema.index({ "interviewers.user_id": 1, scheduled_at: 1 });
InterviewSchema.index({ exam_id: 1, student_id: 1 });
InterviewSchema.index({ idempotency_key: 1 }, { unique: true, sparse: true });
InterviewSchema.index({ institute_id: 1, venue: 1, scheduled_at: 1 });

export default mongoose.model("tbl_interview", InterviewSchema);
