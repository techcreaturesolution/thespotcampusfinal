import mongoose from "mongoose";
import { tbl_training_calendar_event } from "../modules/training/training.model.js";

export const id = "20261207_016_training_calendar_indexes";
export const name = "Create indexes for Training Calendar Event collection";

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
      collections: ["tbl_training_calendar_events"],
    };
  }
  await tbl_training_calendar_event.syncIndexes();
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const res = await dropNamedIndexes(tbl_training_calendar_event, [
    "institute_id_1_start_datetime_1_end_datetime_1",
    "batch_id_1_start_datetime_1_event_status_1",
    "trainer_id_1_start_datetime_1_event_status_1",
  ]);
  return { dropped: res.dropped };
}
