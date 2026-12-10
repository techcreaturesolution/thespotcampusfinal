import mongoose from "mongoose";

const InstitutionSettingsSchema = new mongoose.Schema(
  {
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
      unique: true,
      sparse: true,
    },
    scope_type: {
      type: String,
      enum: ["GLOBAL", "UNIVERSITY", "COLLEGE"],
      default: "COLLEGE",
    },
    placement_cycle_year: {
      type: String,
      trim: true,
      default: "2026-2027",
    },
    allow_student_self_registration: {
      type: Boolean,
      default: true,
    },
    require_tpo_verification_for_students: {
      type: Boolean,
      default: true,
    },
    max_active_applications_per_student: {
      type: Number,
      default: 10,
      min: 1,
      max: 100,
    },
    default_min_cgpa: {
      type: Number,
      default: 0,
      min: 0,
      max: 10,
    },
    auto_notify_eligible_students: {
      type: Boolean,
      default: true,
    },
    support_email: {
      type: String,
      trim: true,
      default: "",
    },
    placement_cell_contact: {
      type: String,
      trim: true,
      default: "",
    },
    updated_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { timestamps: true },
);

export default mongoose.models.tbl_institution_settings ||
  mongoose.model("tbl_institution_settings", InstitutionSettingsSchema);
