import mongoose from "mongoose";
import { tbl_coding_language_config } from "../modules/codingProblem/codingProblem.model.js";

export const id = "20261207_004_coding_language_config_indexes";
export const name = "Create indexes for S11-05 Programming Language Configuration";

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
      collections: ["tbl_coding_language_configs"],
    };
  }
  await tbl_coding_language_config.syncIndexes();
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  return dropNamedIndexes(tbl_coding_language_config, [
    "slug_1",
    "display_order_1_is_active_1",
    "is_default_1",
  ]);
}
