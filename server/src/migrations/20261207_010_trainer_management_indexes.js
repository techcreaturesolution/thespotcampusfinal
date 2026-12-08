import mongoose from "mongoose";
import { tbl_trainer_profile } from "../modules/training/training.model.js";

export const id = "20261207_010_trainer_management_indexes";
export const description = "Create indexes for S12-02 Trainer Profile management";

const INDEX_SPECS = [
  {
    name: "idx_trainer_profile_inst_status_type",
    model: tbl_trainer_profile,
    keys: { institute_id: 1, status: 1, trainer_type: 1 },
  },
  {
    name: "idx_trainer_profile_inst_verif",
    model: tbl_trainer_profile,
    keys: { institute_id: 1, verification_status: 1 },
  },
];

export async function up(_db, { dryRun = false } = {}) {
  if (dryRun || mongoose.connection.readyState !== 1) {
    return {
      dryRun: true,
      collections: ["tbl_trainer_profiles"],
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
