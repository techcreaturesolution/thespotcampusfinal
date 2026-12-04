import mongoose from "mongoose";
import tbl_test_notification_job from "../modules/notifications/testNotificationJob.model.js";

export const id = "20261204_007_test_notification_job_indexes";
export const name = "Create indexes for Test Notification Jobs";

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
      collections: ["tbl_test_notification_jobs"],
    };
  }
  await tbl_test_notification_job.syncIndexes();
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  return dropNamedIndexes(tbl_test_notification_job, [
    "idempotency_key_1",
    "status_1_scheduled_for_1",
    "schedule_id_1_schedule_version_1_status_1",
  ]);
}
