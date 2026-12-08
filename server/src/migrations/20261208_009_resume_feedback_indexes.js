import { tbl_resume_feedback } from "../modules/resumeAnalysis/resumeFeedback.model.js";

export const id = "20261208_009_resume_feedback_indexes";
export const description = "Ensure S14-03 Resume Quality Feedback indexes";

const INDEX_SPECS = [
  {
    model: tbl_resume_feedback,
    key: { student_id: 1, resume_id: 1, createdAt: -1 },
    options: { name: "idx_resume_feedback_stu_res" },
  },
  {
    model: tbl_resume_feedback,
    key: { student_id: 1, analysis_id: 1 },
    options: { name: "idx_resume_feedback_stu_analysis" },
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
