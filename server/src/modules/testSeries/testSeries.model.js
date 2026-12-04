import mongoose from "mongoose";

export const TEST_SERIES_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  ARCHIVED: "ARCHIVED",
});

export const TEST_SERIES_UNLOCK_MODE = Object.freeze({
  ALL_IMMEDIATE: "ALL_IMMEDIATE",
  SEQUENTIAL: "SEQUENTIAL",
  PREVIOUS_COMPLETED: "PREVIOUS_COMPLETED",
  PREVIOUS_PASSED: "PREVIOUS_PASSED",
  DATE_BASED: "DATE_BASED",
});

export const TEST_SERIES_ENROLLMENT_STATUS = Object.freeze({
  PENDING_APPROVAL: "PENDING_APPROVAL",
  ENROLLED: "ENROLLED",
  IN_PROGRESS: "IN_PROGRESS",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
});

const SeriesTestItemSchema = new mongoose.Schema(
  {
    mock_test_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_mocktest",
      default: null,
    },
    exam_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_exam",
      default: null,
    },
    sequence: { type: Number, required: true, min: 1 },
    title_override: { type: String, trim: true, default: "" },
    is_mandatory: { type: Boolean, default: true },
    duration_minutes: { type: Number, min: 0, default: null },
    max_attempts: { type: Number, min: 1, default: 1 },
    passing_percentage: { type: Number, min: 0, max: 100, default: null },
    marks: { type: Number, min: 0, default: null },
    weightage: { type: Number, min: 0, max: 100, default: 100 },
    unlock_mode: {
      type: String,
      enum: Object.values(TEST_SERIES_UNLOCK_MODE),
      default: null,
    },
    available_from: { type: Date, default: null },
    available_until: { type: Date, default: null },
    is_active: { type: Boolean, default: true },
  },
  { _id: true },
);

const TestSeriesSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    series_code: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 60,
    },
    description: { type: String, trim: true, maxlength: 3000, default: "" },
    instructions: { type: String, trim: true, maxlength: 4000, default: "" },
    thumbnail_url: { type: String, trim: true, default: "" },
    category: { type: String, trim: true, default: "" },
    subject_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_subject",
      default: null,
    },
    topics: { type: [String], default: [] },
    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard", "mixed"],
      default: "mixed",
    },
    total_tests: { type: Number, default: 0, min: 0 },
    total_duration_minutes: { type: Number, default: 0, min: 0 },
    start_date: { type: Date, default: null },
    end_date: { type: Date, default: null },
    max_attempts: { type: Number, default: 1, min: 1 },
    passing_percentage: { type: Number, default: 40, min: 0, max: 100 },
    total_marks: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: Object.values(TEST_SERIES_STATUS),
      default: TEST_SERIES_STATUS.DRAFT,
      index: true,
    },
    unlock_mode: {
      type: String,
      enum: Object.values(TEST_SERIES_UNLOCK_MODE),
      default: TEST_SERIES_UNLOCK_MODE.ALL_IMMEDIATE,
    },
    settings: {
      allow_self_enrollment: { type: Boolean, default: true },
      require_enrollment_approval: { type: Boolean, default: false },
      eligible_department_ids: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_branch" }],
        default: [],
      },
      eligible_course_ids: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: "tbl_degree" }],
        default: [],
      },
      eligible_batches: { type: [String], default: [] },
      min_cgpa: { type: Number, min: 0, max: 10, default: null },
    },
    tests: { type: [SeriesTestItemSchema], default: [] },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    created_by_role: { type: String, trim: true, default: "" },
    published_at: { type: Date, default: null },
    archived_at: { type: Date, default: null },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

TestSeriesSchema.index(
  { institute_id: 1, series_code: 1 },
  { unique: true, partialFilterExpression: { is_deleted: false } },
);
TestSeriesSchema.index({ status: 1, category: 1, difficulty: 1 });
TestSeriesSchema.index({ subject_id: 1, status: 1 });

export const tbl_test_series =
  mongoose.models.tbl_test_series ||
  mongoose.model("tbl_test_series", TestSeriesSchema);

const TestSeriesEnrollmentSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    test_series_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_test_series",
      required: true,
      index: true,
    },
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
      index: true,
    },
    enrollment_source: {
      type: String,
      enum: ["SELF", "ADMIN", "TPO", "BULK", "DEPARTMENT", "COURSE", "BATCH"],
      default: "SELF",
    },
    status: {
      type: String,
      enum: Object.values(TEST_SERIES_ENROLLMENT_STATUS),
      default: TEST_SERIES_ENROLLMENT_STATUS.ENROLLED,
      index: true,
    },
    eligibility_checked: { type: Boolean, default: true },
    enrolled_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    enrolled_at: { type: Date, default: Date.now },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approved_at: { type: Date, default: null },
    cancelled_at: { type: Date, default: null },
    completed_at: { type: Date, default: null },
  },
  { timestamps: true },
);

TestSeriesEnrollmentSchema.index(
  { test_series_id: 1, student_id: 1 },
  { unique: true },
);
TestSeriesEnrollmentSchema.index({ student_id: 1, status: 1 });

export const tbl_test_series_enrollment =
  mongoose.models.tbl_test_series_enrollment ||
  mongoose.model("tbl_test_series_enrollment", TestSeriesEnrollmentSchema);

export default tbl_test_series;
