import mongoose from "mongoose";
import tbl_section_performance_summary, {
  tbl_topic_performance_summary,
  tbl_student_performance_snapshot,
} from "../modules/sectionPerformance/sectionPerformance.model.js";

export const id = "20261204_005_section_performance_indexes";
export const name = "Create indexes for Section Performance summaries and snapshots";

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
        "tbl_section_performance_summaries",
        "tbl_topic_performance_summaries",
        "tbl_student_performance_snapshots",
      ],
    };
  }
  await Promise.all([
    tbl_section_performance_summary.syncIndexes(),
    tbl_topic_performance_summary.syncIndexes(),
    tbl_student_performance_snapshot.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_section_performance_summary, [
      "attempt_id_1_section_name_1",
      "student_id_1_section_name_1",
    ]),
    dropNamedIndexes(tbl_topic_performance_summary, [
      "student_id_1_section_name_1_topic_name_1",
    ]),
    dropNamedIndexes(tbl_student_performance_snapshot, ["student_id_1"]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
