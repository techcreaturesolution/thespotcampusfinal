import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_category,
  tbl_coding_language_config,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
  tbl_coding_practice_submission,
} from "../modules/codingProblem/codingProblem.model.js";

export const id = "20261207_001_coding_problem_library_indexes";
export const name = "Create indexes for Coding Problem Library collections";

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
        "tbl_coding_categories",
        "tbl_coding_language_configs",
        "tbl_coding_problems",
        "tbl_coding_problem_test_cases",
        "tbl_coding_problem_versions",
        "tbl_coding_practice_submissions",
      ],
    };
  }
  await Promise.all([
    tbl_coding_category.syncIndexes(),
    tbl_coding_language_config.syncIndexes(),
    tbl_coding_problem.syncIndexes(),
    tbl_coding_problem_test_case.syncIndexes(),
    tbl_coding_problem_version.syncIndexes(),
    tbl_coding_practice_submission.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_coding_category, [
      "slug_1_type_1_institute_id_1",
      "type_1_is_active_1_is_deleted_1",
    ]),
    dropNamedIndexes(tbl_coding_language_config, ["language_1"]),
    dropNamedIndexes(tbl_coding_problem, [
      "slug_1",
      "status_1_scope_1_institute_id_1_is_deleted_1",
      "difficulty_1_category_id_1_topic_id_1_is_deleted_1",
      "tags_1",
    ]),
    dropNamedIndexes(tbl_coding_problem_test_case, [
      "problem_id_1_order_1_is_deleted_1",
      "problem_id_1_type_1_is_active_1",
    ]),
    dropNamedIndexes(tbl_coding_problem_version, ["problem_id_1_version_number_1"]),
    dropNamedIndexes(tbl_coding_practice_submission, [
      "student_id_1_problem_id_1_createdAt_-1",
      "student_id_1_verdict_1",
    ]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
