import mongoose from "mongoose";
import tbl_test_series, {
  tbl_test_series_enrollment,
} from "../modules/testSeries/testSeries.model.js";

export const id = "20261204_001_test_series_indexes";
export const name = "Create indexes for Test Series and Test Series Enrollments";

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
    return { dryRun: true, collections: ["tbl_test_series", "tbl_test_series_enrollments"] };
  }
  await Promise.all([
    tbl_test_series.syncIndexes(),
    tbl_test_series_enrollment.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const [r1, r2] = await Promise.all([
    dropNamedIndexes(tbl_test_series, ["institute_id_1_series_code_1", "status_1_is_deleted_1"]),
    dropNamedIndexes(tbl_test_series_enrollment, ["series_id_1_student_id_1"]),
  ]);
  return { dropped: r1.dropped + r2.dropped };
}
