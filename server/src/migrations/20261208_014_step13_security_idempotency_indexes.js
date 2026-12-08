import { tbl_student_readiness_history } from "../modules/readiness/readiness.model.js";

export const id = "20261208_014_step13_security_idempotency_indexes";
export const description = "Ensure atomic idempotency unique partial index on tbl_student_readiness_history";

const INDEX_SPECS = [
  {
    model: tbl_student_readiness_history,
    key: { student_id: 1, institute_id: 1, idempotency_key: 1 },
    options: {
      unique: true,
      partialFilterExpression: { idempotency_key: { $type: "string" } },
      name: "idx_readiness_hist_idempotency_unique",
    },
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
