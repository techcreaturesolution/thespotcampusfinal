import { tbl_improvement_recommendation } from "../modules/readiness/recommendation.model.js";

export const id = "20261208_006_improvement_recommendations_indexes";
export const description = "Ensure S13-09 improvement recommendations indexes";

const REC_INDEXES = [
  {
    key: { student_id: 1, dedup_key: 1 },
    options: {
      unique: true,
      partialFilterExpression: {
        is_deleted: false,
        status: { $in: ["GENERATED", "PENDING", "ACCEPTED", "ASSIGNED", "IN_PROGRESS"] },
      },
      name: "idx_rec_stu_dedup_active",
    },
  },
  {
    key: { institute_id: 1, priority: 1, status: 1 },
    options: { name: "idx_rec_inst_prio_status" },
  },
];

export async function up({ dryRun = false } = {}) {
  if (!dryRun && tbl_improvement_recommendation.collection?.createIndex) {
    for (const spec of REC_INDEXES) {
      await tbl_improvement_recommendation.collection.createIndex(spec.key, spec.options);
    }
  }
  return { id, status: dryRun ? "dry-run" : "applied" };
}

export async function down({ dryRun = false } = {}) {
  if (!dryRun && tbl_improvement_recommendation.collection?.dropIndex) {
    for (const spec of REC_INDEXES) {
      try {
        await tbl_improvement_recommendation.collection.dropIndex(spec.options.name);
      } catch (err) {
        if (err?.codeName !== "IndexNotFound") throw err;
      }
    }
  }
  return { id, status: dryRun ? "dry-run" : "rolled-back" };
}
