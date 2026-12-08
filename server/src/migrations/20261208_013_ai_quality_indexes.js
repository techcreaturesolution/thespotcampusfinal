import { tbl_ai_quality_evaluation, tbl_ai_quality_feedback } from "../modules/aiQuality/aiQuality.model.js";

export const id = "20261208_013_ai_quality_indexes";
export const description = "Ensure S14-13 AI Quality Evaluation and Feedback indexes";

const INDEX_SPECS = [
  {
    model: tbl_ai_quality_evaluation,
    key: { feature_key: 1, status: 1, createdAt: -1 },
    options: { name: "idx_ai_qual_feat_status" },
  },
  {
    model: tbl_ai_quality_feedback,
    key: { user_id: 1, createdAt: -1 },
    options: { name: "idx_ai_qual_fb_user" },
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
