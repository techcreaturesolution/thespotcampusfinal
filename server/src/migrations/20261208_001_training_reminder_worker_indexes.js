import mongoose from "mongoose";
import Notification from "../modules/notifications/notification.model.js";

export const id = "20261208_001_training_reminder_worker_indexes";
export const name = "Add due-reminder worker index on notifications collection";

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
      collections: ["notifications"],
    };
  }
  await Notification.syncIndexes();
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const res = await dropNamedIndexes(Notification, [
    "delivery_status_1_scheduled_for_1_notification_category_1",
  ]);
  return { dropped: res.dropped };
}
