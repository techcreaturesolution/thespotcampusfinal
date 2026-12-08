import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_category,
  tbl_coding_difficulty_config,
} from "../modules/codingProblem/codingProblem.model.js";

export const id = "20261207_002_coding_classification_indexes";
export const name = "Create indexes for S11-02 Coding Categories, Subtopics, and Difficulty Config";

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
        "tbl_coding_categories",
        "tbl_coding_difficulty_configs",
        "tbl_coding_problems",
      ],
    };
  }
  await Promise.all([
    tbl_coding_category.syncIndexes(),
    tbl_coding_difficulty_config.syncIndexes(),
    tbl_coding_problem.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_coding_category, ["parent_category_id_1_type_1_is_deleted_1"]),
    dropNamedIndexes(tbl_coding_difficulty_config, ["slug_1", "display_order_1_is_active_1"]),
    dropNamedIndexes(tbl_coding_problem, ["topic_ids_1_subtopic_id_1_is_deleted_1"]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
