import mongoose from "mongoose";

export const MOCK_CAMPAIGN_STATUS = Object.freeze({
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  REGISTRATION_OPEN: "REGISTRATION_OPEN",
  REGISTRATION_CLOSED: "REGISTRATION_CLOSED",
  ONGOING: "ONGOING",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
  ARCHIVED: "ARCHIVED",
});

export const MOCK_REGISTRATION_STATUS = Object.freeze({
  REGISTERED: "REGISTERED",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  WAITLISTED: "WAITLISTED",
  CANCELLED: "CANCELLED",
});

export const MOCK_STAGE_TYPE = Object.freeze({
  RESUME_SCREENING: "RESUME_SCREENING",
  APTITUDE_TEST: "APTITUDE_TEST",
  TECHNICAL_ASSESSMENT: "TECHNICAL_ASSESSMENT",
  CODING_TEST: "CODING_TEST",
  GROUP_DISCUSSION: "GROUP_DISCUSSION",
  TECHNICAL_INTERVIEW: "TECHNICAL_INTERVIEW",
  HR_INTERVIEW: "HR_INTERVIEW",
  FINAL_EVALUATION: "FINAL_EVALUATION",
  MOCK_OFFER: "MOCK_OFFER",
});

export const MOCK_DECISION_STATUS = Object.freeze({
  PENDING: "PENDING",
  QUALIFIED: "QUALIFIED",
  REJECTED: "REJECTED",
  ON_HOLD: "ON_HOLD",
  MOCK_SELECTED: "MOCK_SELECTED",
});

export const MOCK_OFFER_STATUS = Object.freeze({
  ISSUED: "ISSUED",
  ACCEPTED: "ACCEPTED",
  REJECTED: "REJECTED",
  EXPIRED: "EXPIRED",
});

const MockPlacementCampaignSchema = new mongoose.Schema(
  {
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null, index: true },
    campaign_title: { type: String, required: true, trim: true, maxlength: 200 },
    campaign_code: { type: String, required: true, trim: true, uppercase: true, maxlength: 80 },
    description: { type: String, default: "" },
    objectives: { type: String, default: "" },
    company_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_company", default: null },
    is_simulated_company: { type: Boolean, default: true },
    mock_company_name: { type: String, required: true, trim: true },
    mock_company_logo: { type: String, default: "" },
    department_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    course_ids: [{ type: mongoose.Schema.Types.ObjectId }],
    batches: [{ type: String, trim: true }],
    eligibility_rule_set: { type: mongoose.Schema.Types.Mixed, default: null },
    start_date: { type: Date, required: true },
    end_date: { type: Date, required: true },
    registration_start_date: { type: Date, default: null },
    registration_deadline: { type: Date, default: null },
    max_capacity: { type: Number, default: null, min: 1 },
    coordinator_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    status: {
      type: String,
      enum: Object.values(MOCK_CAMPAIGN_STATUS),
      default: MOCK_CAMPAIGN_STATUS.DRAFT,
      index: true,
    },
    is_simulated: { type: Boolean, default: true, immutable: true },
    is_deleted: { type: Boolean, default: false },
  },
  { timestamps: true },
);

MockPlacementCampaignSchema.index({ institute_id: 1, campaign_code: 1 }, { unique: true });

export const tbl_mock_placement_campaign =
  mongoose.models.tbl_mock_placement_campaign ||
  mongoose.model("tbl_mock_placement_campaign", MockPlacementCampaignSchema);

const MockCampaignJobSchema = new mongoose.Schema(
  {
    campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_placement_campaign", required: true, index: true },
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_job", default: null },
    job_role: { type: String, required: true, trim: true },
    job_description: { type: String, default: "" },
    required_skills: [{ type: String, trim: true }],
    expected_package_lpa: { type: Number, default: 0, min: 0 },
    eligibility_rule_set: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);

export const tbl_mock_campaign_job =
  mongoose.models.tbl_mock_campaign_job ||
  mongoose.model("tbl_mock_campaign_job", MockCampaignJobSchema);

const MockCampaignRegistrationSchema = new mongoose.Schema(
  {
    campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_placement_campaign", required: true },
    institute_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_college", default: null },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true, index: true },
    job_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_campaign_job", default: null },
    status: {
      type: String,
      enum: Object.values(MOCK_REGISTRATION_STATUS),
      default: MOCK_REGISTRATION_STATUS.REGISTERED,
    },
    eligibility_status: {
      type: String,
      enum: ["ELIGIBLE", "INELIGIBLE", "OVERRIDDEN"],
      default: "ELIGIBLE",
    },
    eligibility_reasons: [{ type: String }],
    override_reason: { type: String, default: "" },
    overridden_by: { type: mongoose.Schema.Types.ObjectId, default: null },
    source: { type: String, enum: ["SELF", "ADMIN", "TPO", "BULK"], default: "SELF" },
    registered_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

MockCampaignRegistrationSchema.index({ campaign_id: 1, student_id: 1 }, { unique: true });

export const tbl_mock_campaign_registration =
  mongoose.models.tbl_mock_campaign_registration ||
  mongoose.model("tbl_mock_campaign_registration", MockCampaignRegistrationSchema);

const MockCampaignStageSchema = new mongoose.Schema(
  {
    campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_placement_campaign", required: true, index: true },
    stage_name: { type: String, required: true, trim: true },
    stage_type: { type: String, enum: Object.values(MOCK_STAGE_TYPE), required: true },
    stage_sequence: { type: Number, required: true, min: 1 },
    is_enabled: { type: Boolean, default: true },
    is_mandatory: { type: Boolean, default: true },
    qualifying_marks: { type: Number, default: 0, min: 0 },
    max_marks: { type: Number, default: 100, min: 1 },
    weightage: { type: Number, default: 1, min: 0 },
    deadline: { type: Date, default: null },
    progression_mode: { type: String, enum: ["AUTOMATIC", "MANUAL"], default: "MANUAL" },
    mock_test_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_prep_mocktest", default: null },
    company_template_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_company_mock_template", default: null },
    test_series_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_test_series", default: null },
    practice_schedule_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_practice_schedule", default: null },
  },
  { timestamps: true },
);

MockCampaignStageSchema.index({ campaign_id: 1, stage_sequence: 1 });

export const tbl_mock_campaign_stage =
  mongoose.models.tbl_mock_campaign_stage ||
  mongoose.model("tbl_mock_campaign_stage", MockCampaignStageSchema);

const MockCampaignStageAssignmentSchema = new mongoose.Schema(
  {
    campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_placement_campaign", required: true, index: true },
    stage_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_campaign_stage", required: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    evaluator_id: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    interview_mode: { type: String, enum: ["ONLINE", "OFFLINE"], default: "ONLINE" },
    scheduled_at: { type: Date, default: null },
    instructions: { type: String, default: "" },
    status: { type: String, enum: ["ASSIGNED", "SCHEDULED", "COMPLETED", "CANCELLED"], default: "SCHEDULED" },
  },
  { timestamps: true },
);

export const tbl_mock_campaign_stage_assignment =
  mongoose.models.tbl_mock_campaign_stage_assignment ||
  mongoose.model("tbl_mock_campaign_stage_assignment", MockCampaignStageAssignmentSchema);

const MockCampaignEvaluationSchema = new mongoose.Schema(
  {
    campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_placement_campaign", required: true },
    stage_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_campaign_stage", required: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    evaluator_id: { type: mongoose.Schema.Types.ObjectId, default: null },
    score: { type: Number, default: 0, min: 0 },
    max_score: { type: Number, default: 100, min: 1 },
    feedback: { type: String, default: "" },
    decision: {
      type: String,
      enum: Object.values(MOCK_DECISION_STATUS),
      default: MOCK_DECISION_STATUS.PENDING,
    },
    evaluated_at: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

MockCampaignEvaluationSchema.index({ stage_id: 1, student_id: 1, evaluator_id: 1 }, { unique: true });

export const tbl_mock_campaign_evaluation =
  mongoose.models.tbl_mock_campaign_evaluation ||
  mongoose.model("tbl_mock_campaign_evaluation", MockCampaignEvaluationSchema);

const MockCampaignProgressSchema = new mongoose.Schema(
  {
    campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_placement_campaign", required: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    current_stage_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_campaign_stage", default: null },
    current_stage_sequence: { type: Number, default: 1 },
    overall_status: {
      type: String,
      enum: ["IN_PROGRESS", "QUALIFIED", "REJECTED", "ON_HOLD", "MOCK_SELECTED"],
      default: "IN_PROGRESS",
    },
    audit_trail: [
      {
        from_stage: Number,
        to_stage: Number,
        decision: String,
        actor_id: mongoose.Schema.Types.ObjectId,
        reason: String,
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);

MockCampaignProgressSchema.index({ campaign_id: 1, student_id: 1 }, { unique: true });

export const tbl_mock_campaign_progress =
  mongoose.models.tbl_mock_campaign_progress ||
  mongoose.model("tbl_mock_campaign_progress", MockCampaignProgressSchema);

const MockCampaignOfferSchema = new mongoose.Schema(
  {
    campaign_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_mock_placement_campaign", required: true },
    student_id: { type: mongoose.Schema.Types.ObjectId, ref: "tbl_student", required: true },
    mock_company_name: { type: String, required: true },
    job_role: { type: String, required: true },
    simulated_package_lpa: { type: Number, default: 0, min: 0 },
    offer_date: { type: Date, default: Date.now },
    valid_until: { type: Date, default: null },
    letter_content: { type: String, default: "" },
    status: {
      type: String,
      enum: Object.values(MOCK_OFFER_STATUS),
      default: MOCK_OFFER_STATUS.ISSUED,
    },
    is_simulated: { type: Boolean, default: true, immutable: true },
    responded_at: { type: Date, default: null },
  },
  { timestamps: true },
);

MockCampaignOfferSchema.index({ campaign_id: 1, student_id: 1 }, { unique: true });

export const tbl_mock_campaign_offer =
  mongoose.models.tbl_mock_campaign_offer ||
  mongoose.model("tbl_mock_campaign_offer", MockCampaignOfferSchema);

export default tbl_mock_placement_campaign;
