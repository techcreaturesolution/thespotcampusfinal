import mongoose from "mongoose";
import tbl_assignment, { tbl_assignment_allocation } from "../modules/assignment/assignment.model.js";

export const id = "20261207_012_training_assignment_indexes";
export const name = "Add training assignment indexes on tbl_assignments and tbl_assignment_allocations";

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
      collections: ["tbl_assignments", "tbl_assignment_allocations"],
    };
  }
  await Promise.all([
    tbl_assignment.syncIndexes(),
    tbl_assignment_allocation.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_assignment, [
      "institute_id_1_module_scope_1_training_program_id_1_training_batch_id_1",
    ]),
    dropNamedIndexes(tbl_assignment_allocation, ["assignment_id_1_batch_id_1"]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
