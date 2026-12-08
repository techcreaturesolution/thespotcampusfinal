import mongoose from "mongoose";
import tbl_exam from "../modules/exam/exam.model.js";
import tbl_paper from "../modules/exam/paper.model.js";

export const id = "20261207_013_training_assessment_indexes";
export const name = "Add training assessment context indexes on tbl_exams and tbl_papers";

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
      collections: ["tbl_exams", "tbl_papers"],
    };
  }
  await Promise.all([tbl_exam.syncIndexes(), tbl_paper.syncIndexes()]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_exam, [
      "institute_id_1_module_scope_1_training_program_id_1_training_batch_id_1",
    ]),
    dropNamedIndexes(tbl_paper, ["training_batch_id_1_exam_id_1"]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
