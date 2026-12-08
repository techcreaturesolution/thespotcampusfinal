import mongoose from "mongoose";

export const ACADEMIC_RESULT_STATUSES = Object.freeze([
  "PUBLISHED",
  "FINALIZED",
  "PENDING",
  "INCOMPLETE",
]);

export const GRADING_SCALE_TYPES = Object.freeze([
  "CGPA_10",
  "GPA_4",
  "PERCENTAGE",
  "CUSTOM",
]);

export const CONVERSION_FORMULAS = Object.freeze([
  "LINEAR",
  "MULTIPLIER_MINUS_OFFSET",
  "DIRECT_PERCENTAGE",
]);

const SubjectResultSchema = new mongoose.Schema(
  {
    subject_code: { type: String, required: true, trim: true, uppercase: true },
    subject_name: { type: String, required: true, trim: true },
    marks_obtained: { type: Number, default: null, min: 0 },
    max_marks: { type: Number, default: 100, min: 1 },
    credits: { type: Number, default: 1, min: 0 },
    grade: { type: String, default: "", trim: true },
    result_status: {
      type: String,
      enum: ["PASS", "FAIL", "PENDING"],
      default: "PASS",
    },
    is_backlog: { type: Boolean, default: false },
    backlog_cleared: { type: Boolean, default: false },
    subject_group: { type: String, default: "CORE", trim: true },
  },
  { _id: false },
);

const AcademicSemesterRecordSchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    academic_year: { type: String, default: "", trim: true },
    semester_number: { type: Number, required: true, min: 1, max: 16 },
    semester_label: { type: String, default: "", trim: true },
    sgpa: { type: Number, default: null, min: 0 },
    cgpa_scale: { type: Number, default: 10, min: 1, max: 100 },
    percentage: { type: Number, default: null, min: 0, max: 100 },
    total_credits: { type: Number, default: 0, min: 0 },
    earned_credits: { type: Number, default: 0, min: 0 },
    result_status: {
      type: String,
      enum: ACADEMIC_RESULT_STATUSES,
      default: "PUBLISHED",
      index: true,
    },
    subjects: { type: [SubjectResultSchema], default: [] },
    active_backlogs: { type: Number, default: 0, min: 0 },
    cleared_backlogs: { type: Number, default: 0, min: 0 },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

AcademicSemesterRecordSchema.index(
  { student_id: 1, semester_number: 1 },
  { unique: true, partialFilterExpression: { is_deleted: false } },
);
AcademicSemesterRecordSchema.index({ institute_id: 1, student_id: 1, result_status: 1 });

export const tbl_academic_semester_record =
  mongoose.models.tbl_academic_semester_record ||
  mongoose.model("tbl_academic_semester_record", AcademicSemesterRecordSchema);

const AcademicGradingRuleSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    scale_type: { type: String, enum: GRADING_SCALE_TYPES, default: "CGPA_10" },
    max_scale: { type: Number, default: 10, min: 1, max: 100 },
    conversion_formula: { type: String, enum: CONVERSION_FORMULAS, default: "LINEAR" },
    multiplier: { type: Number, default: 10, min: 0.1, max: 100 },
    offset: { type: Number, default: 0, min: -50, max: 50 },
    backlog_penalty_per_active: { type: Number, default: 15, min: 0, max: 100 },
    cleared_backlog_penalty: { type: Number, default: 3, min: 0, max: 50 },
    min_semesters_for_consistency: { type: Number, default: 2, min: 1, max: 12 },
    config_version: { type: Number, default: 1, min: 1 },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

AcademicGradingRuleSchema.index({ institute_id: 1 }, { unique: true });

export const tbl_academic_grading_rule =
  mongoose.models.tbl_academic_grading_rule ||
  mongoose.model("tbl_academic_grading_rule", AcademicGradingRuleSchema);

export default tbl_academic_semester_record;
