import { tbl_ai_interview_feedback_report } from "../modules/mockInterview/interviewFeedbackGen.model.js";

export const id = "20261208_011_ai_interview_feedback_indexes";
export const description = "Ensure S14-07 AI Interview Feedback Report indexes";

const INDEX_SPECS = [
  {
    model: tbl_ai_interview_feedback_report,
    key: { student_id: 1, source_type: 1, createdAt: -1 },
    options: { name: "idx_iv_fb_report_stu_src" },
  },
  {
    model: tbl_ai_interview_feedback_report,
    key: { source_id: 1, source_type: 1 },
    options: { name: "idx_iv_fb_report_source" },
  },
];

export async function up({ dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      if (spec.model.collection?.createIndex) {
        await spec.model.collection.createIndex(spec.key, spec.options);
      }
    }
  }
  return { id, status: dryRun ? "dry-run" : "applied" };
}

export async function down({ dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      if (spec.model.collection?.dropIndex) {
        try {
          await spec.model.collection.dropIndex(spec.options.name);
        } catch (err) {
          if (err?.codeName !== "IndexNotFound") throw err;
        }
      }
    }
  }
  return { id, status: dryRun ? "dry-run" : "rolled-back" };
}
