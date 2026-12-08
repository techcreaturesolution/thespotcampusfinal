import mongoose from "mongoose";

export const SKILL_PROFICIENCY_LEVELS = Object.freeze({
  0: "No verified evidence",
  1: "Beginner",
  2: "Basic",
  3: "Intermediate",
  4: "Advanced",
  5: "Expert",
});

export const GAP_CLASSIFICATIONS = Object.freeze([
  "NO_GAP",
  "LOW_GAP",
  "MEDIUM_GAP",
  "HIGH_GAP",
  "CRITICAL_GAP",
  "INSUFFICIENT_EVIDENCE",
]);

export const TARGET_PROFILE_TYPES = Object.freeze([
  "CAREER_ROLE",
  "COMPANY",
  "PLACEMENT_DRIVE",
  "INSTITUTION",
]);

export const DEFAULT_TARGET_PROFILES = Object.freeze([
  {
    code: "FULL_STACK_DEV",
    name: "Full Stack Developer",
    description: "Core programming, DSA, web development, aptitude, and technical communication",
    profile_type: "CAREER_ROLE",
    profile_version: 1,
    is_active: true,
    required_skills: [
      { skill_code: "DSA", skill_name: "Data Structures & Algorithms", category: "CS Fundamentals", required_level: 4, weight: 30, is_mandatory: true },
      { skill_code: "JAVASCRIPT", skill_name: "JavaScript", category: "Programming", required_level: 4, weight: 25, is_mandatory: true },
      { skill_code: "TECHNICAL_KNOWLEDGE", skill_name: "Technical & Core CS", category: "CS Fundamentals", required_level: 3, weight: 20, is_mandatory: true },
      { skill_code: "APTITUDE", skill_name: "Aptitude & Analytical Thinking", category: "Aptitude", required_level: 3, weight: 15, is_mandatory: false },
      { skill_code: "COMMUNICATION", skill_name: "Technical Communication", category: "Communication", required_level: 3, weight: 10, is_mandatory: false },
    ],
  },
  {
    code: "SOFTWARE_ENGINEER",
    name: "Software Engineer",
    description: "Problem solving, coding proficiency, core CS, aptitude, and interview readiness",
    profile_type: "CAREER_ROLE",
    profile_version: 1,
    is_active: true,
    required_skills: [
      { skill_code: "CODING", skill_name: "Programming & Problem Solving", category: "Programming", required_level: 4, weight: 35, is_mandatory: true },
      { skill_code: "TECHNICAL_KNOWLEDGE", skill_name: "Core CS & Technical Skills", category: "CS Fundamentals", required_level: 4, weight: 25, is_mandatory: true },
      { skill_code: "APTITUDE", skill_name: "Quantitative & Logical Aptitude", category: "Aptitude", required_level: 3, weight: 20, is_mandatory: true },
      { skill_code: "COMMUNICATION", skill_name: "Communication & Interview Skills", category: "Communication", required_level: 3, weight: 20, is_mandatory: false },
    ],
  },
]);

const TargetSkillItemSchema = new mongoose.Schema(
  {
    skill_code: { type: String, required: true, trim: true, uppercase: true },
    skill_name: { type: String, required: true, trim: true },
    category: { type: String, default: "Technical", trim: true },
    subskills: { type: [String], default: [] },
    required_level: { type: Number, required: true, min: 1, max: 5 },
    weight: { type: Number, default: 20, min: 0, max: 100 },
    is_mandatory: { type: Boolean, default: false },
  },
  { _id: false },
);

const SkillTargetProfileSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    description: { type: String, default: "", trim: true },
    profile_type: { type: String, enum: TARGET_PROFILE_TYPES, default: "CAREER_ROLE" },
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_jobpost", default: null },
    company_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_company", default: null },
    placement_drive_id: { type: mongoose.Schema.Types.ObjectId, ref: "PlacementDrive", default: null },
    required_skills: { type: [TargetSkillItemSchema], default: [] },
    profile_version: { type: Number, default: 1, min: 1 },
    is_active: { type: Boolean, default: true, index: true },
    effective_date: { type: Date, default: Date.now },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    is_deleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true },
);

SkillTargetProfileSchema.index(
  { institute_id: 1, code: 1 },
  { unique: true, partialFilterExpression: { is_deleted: false } },
);

export const tbl_skill_target_profile =
  mongoose.models.tbl_skill_target_profile ||
  mongoose.model("tbl_skill_target_profile", SkillTargetProfileSchema);

const SkillGapSnapshotSchema = new mongoose.Schema(
  {
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    target_profile_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    target_profile_code: { type: String, required: true, trim: true, uppercase: true },
    target_profile_name: { type: String, default: "" },
    target_profile_version: { type: Number, default: 1 },
    overall_gap_score: { type: Number, default: null },
    readiness_match_percentage: { type: Number, default: null },
    critical_gaps_count: { type: Number, default: 0 },
    skills_meeting_target: { type: Number, default: 0 },
    total_target_skills: { type: Number, default: 0 },
    skill_gaps: { type: Array, default: [] },
    recommendations: { type: Array, default: [] },
    calculated_at: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true },
);

SkillGapSnapshotSchema.index({ student_id: 1, target_profile_code: 1, calculated_at: -1 });
SkillGapSnapshotSchema.index({ institute_id: 1, calculated_at: -1 });

export const tbl_skill_gap_snapshot =
  mongoose.models.tbl_skill_gap_snapshot ||
  mongoose.model("tbl_skill_gap_snapshot", SkillGapSnapshotSchema);

export default tbl_skill_gap_snapshot;
