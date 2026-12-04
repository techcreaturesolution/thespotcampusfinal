import mongoose from "mongoose";

export const ASSESSMENT_SOURCE_TYPE = Object.freeze({
  TEST_SERIES: "TEST_SERIES",
  SCHEDULED_PRACTICE: "SCHEDULED_PRACTICE",
  COMPANY_MOCK: "COMPANY_MOCK",
  MOCK_CAMPAIGN: "MOCK_CAMPAIGN",
  ASSIGNMENT_OBJECTIVE: "ASSIGNMENT_OBJECTIVE",
});

const AssessmentIntegrationMappingSchema = new mongoose.Schema(
  {
    source_type: {
      type: String,
      enum: Object.values(ASSESSMENT_SOURCE_TYPE),
      required: true,
      index: true,
    },
    source_id: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    sub_source_id: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    mock_test_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_mocktest",
      required: true,
    },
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
      unique: true,
    },
    downstream_synced: { type: Boolean, default: false },
    downstream_synced_at: { type: Date, default: null },
    downstream_sync_error: { type: String, default: "" },
  },
  { timestamps: true },
);

AssessmentIntegrationMappingSchema.index(
  { student_id: 1, source_type: 1, source_id: 1 },
);

export const tbl_assessment_integration_mapping =
  mongoose.models.tbl_assessment_integration_mapping ||
  mongoose.model("tbl_assessment_integration_mapping", AssessmentIntegrationMappingSchema);

export default tbl_assessment_integration_mapping;
