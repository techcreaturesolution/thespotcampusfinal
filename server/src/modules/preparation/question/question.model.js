import mongoose from "mongoose";

const QuestionSchema = new mongoose.Schema(
  {
    subject_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_prep_subject",
      required: true,
    },
    category: {
      type: String,
      default: "",
    },
    company_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "tbl_company",
      default: null,
    },
    company_name: {
      type: String,
      default: "",
    },
    year: {
      type: Number,
      default: null,
    },
    question_type: {
      type: String,
      enum: [
        "mcq_single",
        "mcq_multiple",
        "true_false",
        "numerical",
        "fill_blank",
        "short_answer",
        "matching",
        "sql",
        "output_prediction",
        "debugging",
        "assertion_reason",
      ],
      default: "mcq_single",
      index: true,
    },
    question_text: {
      type: String,
      required: true,
    },
    options: [
      {
        text: {
          type: String,
          required: true,
        },
        is_correct: {
          type: Boolean,
          default: false,
        },
      },
    ],
    correct_option_index: {
      type: Number,
      default: 0,
    },
    correct_option_indices: [{ type: Number }],
    correct_answer_text: { type: String, default: "" },
    numeric_answer: { type: Number, default: null },
    tolerance: { type: Number, default: 0 },
    matching_pairs: [
      {
        left: { type: String, default: "" },
        right: { type: String, default: "" },
      },
    ],
    explanation: {
      type: String,
      default: "",
    },
    difficulty: {
      type: String,
      enum: ["easy", "medium", "hard"],
      default: "medium",
    },
    tags: [{
      type: String,
    }],
    is_active: {
      type: Boolean,
      default: true,
    },
    is_previous_year: {
      type: Boolean,
      default: false,
    },
    lifecycle_status: {
      type: String,
      enum: ["DRAFT", "REVIEW", "APPROVED", "PUBLISHED", "ARCHIVED"],
      default: "PUBLISHED",
      index: true,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    version_history: [
      {
        version: { type: Number, required: true },
        question_text: { type: String, required: true },
        options: [
          {
            text: { type: String, required: true },
            is_correct: { type: Boolean, default: false },
          },
        ],
        correct_option_index: { type: Number, required: true },
        explanation: { type: String, default: "" },
        difficulty: { type: String, default: "medium" },
        lifecycle_status: { type: String, default: "PUBLISHED" },
        updated_by: { type: mongoose.Schema.Types.ObjectId, default: null },
        change_note: { type: String, default: "" },
        snapshot_at: { type: Date, default: Date.now },
      },
    ],
    review_notes: {
      type: String,
      default: "",
    },
    reviewed_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    reviewed_at: {
      type: Date,
      default: null,
    },
    published_by: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
    published_at: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

QuestionSchema.index({ subject_id: 1, difficulty: 1 });
QuestionSchema.index({ company_name: 1, is_previous_year: 1 });
QuestionSchema.index({ is_active: 1, difficulty: 1 });
QuestionSchema.index({ lifecycle_status: 1, is_active: 1, difficulty: 1 });
QuestionSchema.index({ tags: 1 });

export default mongoose.models.tbl_prep_question || mongoose.model("tbl_prep_question", QuestionSchema);
