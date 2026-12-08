import mongoose from "mongoose";
import { tbl_coding_practice_submission } from "../modules/codingProblem/codingProblem.model.js";

export const id = "20261207_008_coding_submission_management_indexes";
export const name = "Create indexes for S11-09 Submission Management";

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
      collections: ["tbl_coding_practice_submissions"],
    };
  }
  await tbl_coding_practice_submission.syncIndexes();
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  return dropNamedIndexes(tbl_coding_practice_submission, [
    "submission_code_1",
    "institute_id_1_submission_type_1_createdAt_-1",
  ]);
}
