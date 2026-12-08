import {
  tbl_skill_gap_snapshot,
  tbl_skill_target_profile,
} from "../modules/readiness/skillGap.model.js";

export const id = "20261208_005_skill_gap_analysis_indexes";
export const description = "Ensure S13-08 skill target profile and skill gap snapshot indexes";

const TARGET_INDEXES = [
  {
    key: { institute_id: 1, code: 1 },
    options: { unique: true, partialFilterExpression: { is_deleted: false }, name: "idx_skill_target_inst_code" },
  },
];

const SNAPSHOT_INDEXES = [
  {
    key: { student_id: 1, target_profile_code: 1, calculated_at: -1 },
    options: { name: "idx_skill_gap_stu_target_calc" },
  },
  {
    key: { institute_id: 1, calculated_at: -1 },
    options: { name: "idx_skill_gap_inst_calc" },
  },
];

async function applyIndexes(collection, specs, dryRun) {
  if (dryRun || !collection?.createIndex) return;
  for (const spec of specs) {
    await collection.createIndex(spec.key, spec.options);
  }
}

async function dropIndexes(collection, specs, dryRun) {
  if (dryRun || !collection?.dropIndex) return;
  for (const spec of specs) {
    try {
      await collection.dropIndex(spec.options.name);
    } catch (err) {
      if (err?.codeName !== "IndexNotFound") throw err;
    }
  }
}

export async function up({ dryRun = false } = {}) {
  await applyIndexes(tbl_skill_target_profile.collection, TARGET_INDEXES, dryRun);
  await applyIndexes(tbl_skill_gap_snapshot.collection, SNAPSHOT_INDEXES, dryRun);
  return { id, status: dryRun ? "dry-run" : "applied" };
}

export async function down({ dryRun = false } = {}) {
  await dropIndexes(tbl_skill_target_profile.collection, TARGET_INDEXES, dryRun);
  await dropIndexes(tbl_skill_gap_snapshot.collection, SNAPSHOT_INDEXES, dryRun);
  return { id, status: dryRun ? "dry-run" : "rolled-back" };
}
