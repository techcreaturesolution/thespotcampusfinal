import mongoose from "mongoose";
import tbl_practice_schedule, {
  tbl_practice_registration,
  tbl_practice_reminder,
  tbl_practice_session,
} from "../modules/scheduledPractice/scheduledPractice.model.js";

export const id = "20261204_002_scheduled_practice_indexes";
export const name = "Create indexes for Scheduled Practice Tests, Sessions, Registrations, and Reminders";

async function dropNamedIndexes(model, indexNames = []) {
  if (mongoose.connection.readyState !== 1) return 0;
  const existing = await model.collection.indexes().catch(() => []);
  const existingNames = new Set(existing.map((i) => i.name));
  let dropped = 0;
  for (const idxName of indexNames) {
    if (idxName !== "_id_" && existingNames.has(idxName)) {
      await model.collection.dropIndex(idxName).catch(() => {});
      dropped += 1;
    }
  }
  return dropped;
}

export async function up(_db, { dryRun = false } = {}) {
  if (dryRun) {
    return {
      dryRun: true,
      collections: [
        "tbl_practice_schedules",
        "tbl_practice_sessions",
        "tbl_practice_registrations",
        "tbl_practice_reminders",
      ],
    };
  }
  await Promise.all([
    tbl_practice_schedule.syncIndexes(),
    tbl_practice_session.syncIndexes(),
    tbl_practice_registration.syncIndexes(),
    tbl_practice_reminder.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const counts = await Promise.all([
    dropNamedIndexes(tbl_practice_schedule, ["institute_id_1_status_1_start_at_1"]),
    dropNamedIndexes(tbl_practice_session, ["schedule_id_1_session_number_1"]),
    dropNamedIndexes(tbl_practice_registration, ["schedule_id_1_student_id_1"]),
    dropNamedIndexes(tbl_practice_reminder, ["schedule_id_1_session_id_1_student_id_1_interval_minutes_1"]),
  ]);
  return { dropped: counts.reduce((s, v) => s + v, 0) };
}
