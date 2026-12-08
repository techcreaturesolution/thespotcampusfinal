import mongoose from "mongoose";

export const CERTIFICATE_TYPES = Object.freeze({
  COMPLETION: "COMPLETION",
  PARTICIPATION: "PARTICIPATION",
  EXCELLENCE: "EXCELLENCE",
  SKILL_ACHIEVEMENT: "SKILL_ACHIEVEMENT",
});

export const CERTIFICATE_STATUSES = Object.freeze({
  NOT_ELIGIBLE: "NOT_ELIGIBLE",
  ELIGIBLE: "ELIGIBLE",
  PENDING_APPROVAL: "PENDING_APPROVAL",
  GENERATED: "GENERATED",
  ISSUED: "ISSUED",
  REVOKED: "REVOKED",
  ARCHIVED: "ARCHIVED",
});

export const ALLOWED_CERTIFICATE_PLACEHOLDERS = [
  "student_name",
  "student_id",
  "institution_name",
  "program_name",
  "batch_name",
  "duration",
  "start_date",
  "completion_date",
  "skills_covered",
  "assessment_score",
  "issue_date",
  "certificate_id",
  "signatory_name",
  "signatory_designation",
  "certificate_title",
  "verification_url",
];

const CertificateTemplateSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    training_program_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_program", default: null },
    certificate_type: {
      type: String,
      enum: Object.values(CERTIFICATE_TYPES),
      default: CERTIFICATE_TYPES.COMPLETION,
    },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    title: { type: String, default: "Certificate of Completion", trim: true, maxlength: 200 },
    description: { type: String, default: "" },
    html_template: { type: String, required: true },
    layout_orientation: { type: String, enum: ["landscape", "portrait"], default: "landscape" },
    institution_name: { type: String, default: "The Spot Campus", trim: true },
    logo_url: { type: String, default: "" },
    signatory_name: { type: String, default: "Training & Placement Officer", trim: true },
    signatory_designation: { type: String, default: "Authorized Signatory", trim: true },
    signature_url: { type: String, default: "" },
    is_active: { type: Boolean, default: true },
    is_archived: { type: Boolean, default: false },
    created_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

CertificateTemplateSchema.index({ institute_id: 1, certificate_type: 1, is_active: 1 });

export const tbl_certificate_template =
  mongoose.models.tbl_certificate_template ||
  mongoose.model("tbl_certificate_template", CertificateTemplateSchema);

const CertificateEligibilityRuleSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    training_program_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_program", required: true },
    min_attendance_percentage: { type: Number, default: 75, min: 0, max: 100 },
    require_mandatory_assignments: { type: Boolean, default: true },
    require_mandatory_assessments: { type: Boolean, default: true },
    min_assessment_score_percentage: { type: Number, default: 40, min: 0, max: 100 },
    require_manual_approval: { type: Boolean, default: true },
    updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  { timestamps: true },
);

CertificateEligibilityRuleSchema.index({ institute_id: 1, training_program_id: 1 }, { unique: true });

export const tbl_certificate_rule =
  mongoose.models.tbl_certificate_rule ||
  mongoose.model("tbl_certificate_rule", CertificateEligibilityRuleSchema);

const TrainingCertificateSchema = new mongoose.Schema(
  {
    certificate_id: { type: String, required: true, unique: true, trim: true },
    verification_token: { type: String, required: true, unique: true, trim: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    training_program_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_program", required: true, index: true },
    training_batch_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_batch", required: true, index: true },
    certificate_template_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_certificate_template", default: null },
    certificate_type: {
      type: String,
      enum: Object.values(CERTIFICATE_TYPES),
      default: CERTIFICATE_TYPES.COMPLETION,
    },
    eligibility_status: { type: String, enum: ["ELIGIBLE", "NOT_ELIGIBLE"], default: "ELIGIBLE" },
    eligibility_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
    certificate_status: {
      type: String,
      enum: Object.values(CERTIFICATE_STATUSES),
      default: CERTIFICATE_STATUSES.GENERATED,
      index: true,
    },
    completion_date: { type: Date, default: null },
    issue_date: { type: Date, default: null },
    rendered_html: { type: String, default: "" },
    generated_file_reference: { type: String, default: "" },
    approved_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    approved_at: { type: Date, default: null },
    issued_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    issued_at: { type: Date, default: null },
    revoked_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    revoked_at: { type: Date, default: null },
    revocation_reason: { type: String, default: "" },
    reissued_from_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_training_certificate", default: null },
    metadata_snapshot: { type: mongoose.Schema.Types.Mixed, default: {} },
    history: [
      {
        action: { type: String, required: true },
        status: { type: String, required: true },
        actor_id: { type: mongoose.Schema.Types.ObjectId, default: null },
        remarks: { type: String, default: "" },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

TrainingCertificateSchema.index({
  institute_id: 1,
  student_id: 1,
  training_program_id: 1,
  training_batch_id: 1,
  certificate_type: 1,
});

export const tbl_training_certificate =
  mongoose.models.tbl_training_certificate ||
  mongoose.model("tbl_training_certificate", TrainingCertificateSchema);

export default tbl_training_certificate;
