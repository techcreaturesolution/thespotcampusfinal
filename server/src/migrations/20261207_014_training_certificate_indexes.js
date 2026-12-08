import mongoose from "mongoose";
import tbl_training_certificate, {
  tbl_certificate_rule,
  tbl_certificate_template,
} from "../modules/certificate/certificate.model.js";

export const id = "20261207_014_training_certificate_indexes";
export const name = "Create indexes for Training Certificate collections";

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
        "tbl_certificate_templates",
        "tbl_certificate_rules",
        "tbl_training_certificates",
      ],
    };
  }
  await Promise.all([
    tbl_certificate_template.syncIndexes(),
    tbl_certificate_rule.syncIndexes(),
    tbl_training_certificate.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_certificate_template, ["institute_id_1_certificate_type_1_is_active_1"]),
    dropNamedIndexes(tbl_certificate_rule, ["institute_id_1_training_program_id_1"]),
    dropNamedIndexes(tbl_training_certificate, [
      "certificate_id_1",
      "verification_token_1",
      "institute_id_1_student_id_1_training_program_id_1_training_batch_id_1_certificate_type_1",
    ]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
