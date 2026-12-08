import {
  tbl_resume_analysis,
  tbl_resume_rewrite,
  tbl_uploaded_resume,
} from "../modules/resumeAnalysis/resumeAnalysis.model.js";

export const id = "20261208_008_resume_analysis_indexes";
export const description = "Ensure S14-02 Resume Analysis indexes for uploaded resumes, analysis history, and rewrites";

const INDEX_SPECS = [
  {
    model: tbl_uploaded_resume,
    key: { student_id: 1, is_active: 1, is_deleted: 1, version_number: -1 },
    options: { name: "idx_uploaded_resume_stu_active" },
  },
  {
    model: tbl_resume_analysis,
    key: { student_id: 1, resume_id: 1, createdAt: -1 },
    options: { name: "idx_resume_analysis_stu_res" },
  },
  {
    model: tbl_resume_rewrite,
    key: { student_id: 1, resume_id: 1, createdAt: -1 },
    options: { name: "idx_resume_rewrite_stu_res" },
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
