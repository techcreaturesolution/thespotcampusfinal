import mongoose from "mongoose";
import { tbl_training_attendance } from "../modules/training/training.model.js";

export const id = "20261207_011_training_attendance_indexes";
export const description = "Create indexes for S12-05 Training Attendance management";

const INDEX_SPECS = [
  {
    name: "idx_training_att_session_student",
    model: tbl_training_attendance,
    keys: { session_id: 1, student_id: 1 },
  },
  {
    name: "idx_training_att_batch_student_status",
    model: tbl_training_attendance,
    keys: { batch_id: 1, student_id: 1, status: 1 },
  },
];

export async function up(_db, { dryRun = false } = {}) {
  if (dryRun || mongoose.connection.readyState !== 1) {
    return {
      dryRun: true,
      collections: ["tbl_training_attendances"],
      indexes: INDEX_SPECS.map((s) => s.name),
    };
  }
  for (const spec of INDEX_SPECS) {
    await spec.model.collection.createIndex(spec.keys, { name: spec.name, background: true });
  }
  return { dryRun: false, created: INDEX_SPECS.map((s) => s.name) };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) {
    return { dryRun: true, dropped: [] };
  }
  const dropped = [];
  for (const spec of INDEX_SPECS) {
    try {
      await spec.model.collection.dropIndex(spec.name);
      dropped.push(spec.name);
    } catch {
      // Ignore if index does not exist
    }
  }
  return { dryRun: false, dropped };
}
