import {
  tbl_academic_grading_rule,
  tbl_academic_semester_record,
} from "../modules/readiness/academicPerformance.model.js";

export const id = "20261208_004_academic_performance_indexes";
export const description = "Ensure S13-03 academic semester record and grading rule indexes";

const SEMESTER_INDEXES = [
  {
    key: { student_id: 1, semester_number: 1 },
    options: { unique: true, partialFilterExpression: { is_deleted: false }, name: "idx_acad_sem_stu_num" },
  },
  {
    key: { institute_id: 1, student_id: 1, result_status: 1 },
    options: { name: "idx_acad_sem_inst_stu_status" },
  },
];

const RULE_INDEXES = [
  {
    key: { institute_id: 1 },
    options: { unique: true, name: "idx_acad_grading_rule_inst" },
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
  await applyIndexes(tbl_academic_semester_record.collection, SEMESTER_INDEXES, dryRun);
  await applyIndexes(tbl_academic_grading_rule.collection, RULE_INDEXES, dryRun);
  return { id, status: dryRun ? "dry-run" : "applied" };
}

export async function down({ dryRun = false } = {}) {
  await dropIndexes(tbl_academic_semester_record.collection, SEMESTER_INDEXES, dryRun);
  await dropIndexes(tbl_academic_grading_rule.collection, RULE_INDEXES, dryRun);
  return { id, status: dryRun ? "dry-run" : "rolled-back" };
}
