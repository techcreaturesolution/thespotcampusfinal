import mongoose from "mongoose";
import { tbl_coding_execution_job } from "../modules/codingProblem/codingProblem.model.js";

export const id = "20261207_005_coding_execution_jobs_indexes";
export const name = "Create indexes for S11-06 Coding Execution Jobs";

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
      collections: ["tbl_coding_execution_jobs"],
    };
  }
  await tbl_coding_execution_job.syncIndexes();
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  return dropNamedIndexes(tbl_coding_execution_job, [
    "job_id_1",
    "student_id_1_createdAt_-1",
    "status_1_createdAt_-1",
  ]);
}
