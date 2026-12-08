import mongoose from "mongoose";
import {
  tbl_training_completion_rule,
  tbl_training_module_progress,
  tbl_training_progress,
} from "../modules/training/training.model.js";

export const id = "20261207_015_training_completion_indexes";
export const name = "Create indexes for Training Completion Tracking collections";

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
        "tbl_training_completion_rules",
        "tbl_training_progresses",
        "tbl_training_module_progresses",
      ],
    };
  }
  await Promise.all([
    tbl_training_completion_rule.syncIndexes(),
    tbl_training_progress.syncIndexes(),
    tbl_training_module_progress.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_training_completion_rule, ["institute_id_1_program_id_1"]),
    dropNamedIndexes(tbl_training_progress, ["student_id_1_program_id_1_batch_id_1"]),
    dropNamedIndexes(tbl_training_module_progress, ["student_id_1_batch_id_1_module_id_1"]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
