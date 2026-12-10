import mongoose from "mongoose";

const OpportunityApplicantSchema = new mongoose.Schema(
  {
    student_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_student",
      required: true,
    },
    note: { type: String, trim: true, maxlength: 1000, default: "" },
    status: {
      type: String,
      enum: ["APPLIED", "SHORTLISTED", "SELECTED", "REJECTED"],
      default: "APPLIED",
    },
    applied_at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const MarketplaceOpportunitySchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["PROJECT", "SCHOLARSHIP", "COMPETITION"],
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    organization: { type: String, trim: true, maxlength: 160, default: "" },
    description: { type: String, required: true, trim: true, maxlength: 4000 },
    eligibility: { type: String, trim: true, maxlength: 1000, default: "" },
    reward_or_stipend: { type: String, trim: true, maxlength: 200, default: "" },
    mode: {
      type: String,
      enum: ["REMOTE", "ONSITE", "HYBRID"],
      default: "REMOTE",
    },
    deadline: { type: Date, default: null },
    apply_url: { type: String, trim: true, maxlength: 500, default: "" },
    tags: [{ type: String, trim: true }],
    status: {
      type: String,
      enum: ["DRAFT", "PUBLISHED", "CLOSED"],
      default: "PUBLISHED",
      index: true,
    },
    institute_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_college",
      default: null,
      index: true,
    },
    created_by: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    created_by_role: {
      type: String,
      required: true,
    },
    applicants: [OpportunityApplicantSchema],
  },
  { timestamps: true },
);

MarketplaceOpportunitySchema.index({ type: 1, status: 1, deadline: 1 });

export default mongoose.models.tbl_marketplace_opportunity ||
  mongoose.model("tbl_marketplace_opportunity", MarketplaceOpportunitySchema);
