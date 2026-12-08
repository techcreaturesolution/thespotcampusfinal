import mongoose from "mongoose";

export const MOCK_INTERVIEW_TYPES = Object.freeze([
  "TECHNICAL",
  "HR",
  "BEHAVIORAL",
  "ROLE_SPECIFIC",
  "COMPANY_PRACTICE",
]);

export const MOCK_INTERVIEW_DIFFICULTIES = Object.freeze(["Beginner", "Intermediate", "Advanced"]);

export const DEFAULT_MOCK_RUBRIC_WEIGHTS = Object.freeze({
  technical_knowledge: 25,
  problem_solving: 20,
  communication: 20,
  answer_relevance: 20,
  conceptual_understanding: 15,
});

const MockQuestionSchema = new mongoose.Schema(
  {
    question_id: { type: String, required: true },
    order: { type: Number, required: true },
    question_text: { type: String, required: true },
    question_type: { type: String, default: "CONCEPTUAL" },
    focus_skill: { type: String, default: "General" },
    is_followup: { type: Boolean, default: false },
    answer_text: { type: String, default: null },
    submitted_at: { type: Date, default: null },
    evaluation: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    ai_metadata: {
      provider: { type: String, default: "fallback" },
      model: { type: String, default: "rule-grounded" },
      fallback_used: { type: Boolean, default: false },
    },
  },
  { _id: false },
);

const AiMockInterviewSessionSchema = new mongoose.Schema(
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
      index: true,
    },
    interview_type: {
      type: String,
      enum: MOCK_INTERVIEW_TYPES,
      default: "TECHNICAL",
    },
    target_role: {
      type: String,
      default: "Software Developer",
      trim: true,
    },
    company_name: {
      type: String,
      default: "",
      trim: true,
    },
    difficulty: {
      type: String,
      enum: MOCK_INTERVIEW_DIFFICULTIES,
      default: "Intermediate",
    },
    question_count: {
      type: Number,
      default: 5,
      min: 1,
      max: 10,
    },
    duration_minutes: {
      type: Number,
      default: 20,
      min: 5,
      max: 90,
    },
    focus_skills: {
      type: [String],
      default: [],
    },
    rubric_version: {
      type: Number,
      default: 1,
    },
    rubric_weights: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({ ...DEFAULT_MOCK_RUBRIC_WEIGHTS }),
    },
    status: {
      type: String,
      enum: ["CREATED", "IN_PROGRESS", "PAUSED", "COMPLETED", "EXPIRED"],
      default: "IN_PROGRESS",
      index: true,
    },
    current_question_index: {
      type: Number,
      default: 0,
      min: 0,
    },
    questions: {
      type: [MockQuestionSchema],
      default: [],
    },
    final_report: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    started_at: {
      type: Date,
      default: Date.now,
    },
    completed_at: {
      type: Date,
      default: null,
    },
    is_practice_simulation: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true },
);

export const tbl_ai_mock_interview_session =
  mongoose.models.tbl_ai_mock_interview_session ||
  mongoose.model("tbl_ai_mock_interview_session", AiMockInterviewSessionSchema);

export default tbl_ai_mock_interview_session;
