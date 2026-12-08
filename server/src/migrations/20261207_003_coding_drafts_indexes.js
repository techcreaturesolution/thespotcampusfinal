import mongoose from "mongoose";
import { tbl_coding_practice_draft } from "../modules/codingProblem/codingProblem.model.js";

export const id = "20261207_003_coding_drafts_indexes";
export const name = "Create indexes for Coding Practice Drafts";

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
      collections: ["tbl_coding_practice_drafts"],
    };
  }
  await tbl_coding_practice_draft.syncIndexes();
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  return dropNamedIndexes(tbl_coding_practice_draft, [
    "student_id_1_problem_id_1_language_1_assessment_context_1",
  ]);
}
