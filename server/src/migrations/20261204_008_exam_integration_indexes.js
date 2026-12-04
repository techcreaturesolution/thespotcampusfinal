import mongoose from "mongoose";
import tbl_assessment_integration_mapping from "../modules/examIntegration/examIntegration.model.js";

export const id = "20261204_008_exam_integration_indexes";
export const name = "Create indexes for Assessment Integration Mappings";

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
      collections: ["tbl_assessment_integration_mappings"],
    };
  }
  await tbl_assessment_integration_mapping.syncIndexes();
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  return dropNamedIndexes(tbl_assessment_integration_mapping, [
    "attempt_id_1",
    "student_id_1_source_type_1_source_id_1",
  ]);
}
