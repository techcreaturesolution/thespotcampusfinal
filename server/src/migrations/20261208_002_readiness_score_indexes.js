import mongoose from "mongoose";
import tbl_student_readiness_score, {
  tbl_readiness_config,
  tbl_readiness_recalc_job,
  tbl_student_readiness_history,
} from "../modules/readiness/readiness.model.js";

export const id = "20261208_002_readiness_score_indexes";
export const name = "Create indexes for Career Readiness Score collections";

async function dropNamedIndexes(model, indexNames = []) {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const existing = await model.collection.indexes().catch(() => []);
  const existingNames = new Set(existing.map((i) => i.name));
  let dropped = 0;
  for (const idxName of indexNames) {
    if (idxName !== "_id_" && existingNames.has(idxName)) {
      await model.collection.dropIndex(idxName).catch(() => {});
      dropped += 1;
    }
  }
  return { dropped };
}

export async function up(_db, { dryRun = false } = {}) {
  if (dryRun) {
    return {
      dryRun: true,
      collections: [
        "tbl_readiness_configs",
        "tbl_student_readiness_scores",
        "tbl_student_readiness_histories",
        "tbl_readiness_recalc_jobs",
      ],
    };
  }
  await Promise.all([
    tbl_readiness_config.syncIndexes(),
    tbl_student_readiness_score.syncIndexes(),
    tbl_student_readiness_history.syncIndexes(),
    tbl_readiness_recalc_job.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_readiness_config, ["institute_id_1_config_version_1"]),
    dropNamedIndexes(tbl_student_readiness_score, ["institute_id_1_student_id_1"]),
    dropNamedIndexes(tbl_student_readiness_history, ["student_id_1_calculated_at_-1"]),
    dropNamedIndexes(tbl_readiness_recalc_job, ["idempotency_key_1", "status_1_scheduled_for_1"]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
