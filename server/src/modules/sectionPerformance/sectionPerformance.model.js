import mongoose from "mongoose";

export const PERFORMANCE_AREA_STATUS = Object.freeze({
  STRONG: "STRONG",
  AVERAGE: "AVERAGE",
  WEAK: "WEAK",
  INSUFFICIENT_DATA: "INSUFFICIENT_DATA",
});

const SectionPerformanceSummarySchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    attempt_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_testattempt",
      required: true,
    },
    mock_test_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_mocktest",
      default: null,
    },
    section_name: { type: String, required: true, trim: true },
    source_type: {
      type: String,
      enum: ["MOCK_TEST", "TEST_SERIES", "SCHEDULED_PRACTICE", "COMPANY_MOCK", "MOCK_CAMPAIGN"],
      default: "MOCK_TEST",
    },
    total_questions: { type: Number, default: 0 },
    attempted_questions: { type: Number, default: 0 },
    correct_answers: { type: Number, default: 0 },
    incorrect_answers: { type: Number, default: 0 },
    unanswered_questions: { type: Number, default: 0 },
    total_marks: { type: Number, default: 0 },
    marks_obtained: { type: Number, default: 0 },
    negative_marks: { type: Number, default: 0 },
    accuracy_percentage: { type: Number, default: 0 },
    completion_percentage: { type: Number, default: 0 },
    section_percentage: { type: Number, default: 0 },
    time_spent_seconds: { type: Number, default: 0 },
    avg_time_per_question_seconds: { type: Number, default: 0 },
    passed: { type: Boolean, default: null },
    calculated_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

SectionPerformanceSummarySchema.index({ attempt_id: 1, section_name: 1 }, { unique: true });
SectionPerformanceSummarySchema.index({ student_id: 1, section_name: 1 });

export const tbl_section_performance_summary =
  mongoose.models.tbl_section_performance_summary ||
  mongoose.model("tbl_section_performance_summary", SectionPerformanceSummarySchema);

const TopicPerformanceSummarySchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    section_name: { type: String, required: true, trim: true },
    topic_name: { type: String, required: true, trim: true },
    attempted_questions: { type: Number, default: 0 },
    correct_answers: { type: Number, default: 0 },
    incorrect_answers: { type: Number, default: 0 },
    accuracy_percentage: { type: Number, default: 0 },
    marks_obtained: { type: Number, default: 0 },
    time_spent_seconds: { type: Number, default: 0 },
    difficulty_breakdown: { type: mongoose.Schema.Types.Mixed, default: {} },
    calculated_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

TopicPerformanceSummarySchema.index(
  { student_id: 1, section_name: 1, topic_name: 1 },
  { unique: true },
);

export const tbl_topic_performance_summary =
  mongoose.models.tbl_topic_performance_summary ||
  mongoose.model("tbl_topic_performance_summary", TopicPerformanceSummarySchema);

const StudentPerformanceSnapshotSchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      unique: true,
    },
    total_tests_attempted: { type: Number, default: 0 },
    overall_accuracy: { type: Number, default: 0 },
    strongest_section: { type: String, default: null },
    weakest_section: { type: String, default: null },
    improvement_percentage: { type: Number, default: 0 },
    snapshot_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

export const tbl_student_performance_snapshot =
  mongoose.models.tbl_student_performance_snapshot ||
  mongoose.model("tbl_student_performance_snapshot", StudentPerformanceSnapshotSchema);

export default tbl_section_performance_summary;
