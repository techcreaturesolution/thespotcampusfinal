import mongoose from "mongoose";
import tbl_assignment, {
  tbl_assignment_question,
  tbl_assignment_allocation,
  tbl_assignment_submission,
  tbl_assignment_submission_version,
  tbl_assignment_attachment,
  tbl_assignment_rubric,
  tbl_assignment_evaluation,
  tbl_assignment_feedback,
  tbl_assignment_reminder,
} from "../modules/assignment/assignment.model.js";

export const id = "20261204_006_assignment_indexes";
export const name = "Create indexes for Assignment Management collections";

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
        "tbl_assignments",
        "tbl_assignment_questions",
        "tbl_assignment_allocations",
        "tbl_assignment_submissions",
        "tbl_assignment_submission_versions",
        "tbl_assignment_attachments",
        "tbl_assignment_rubrics",
        "tbl_assignment_evaluations",
        "tbl_assignment_feedback",
        "tbl_assignment_reminders",
      ],
    };
  }
  await Promise.all([
    tbl_assignment.syncIndexes(),
    tbl_assignment_question.syncIndexes(),
    tbl_assignment_allocation.syncIndexes(),
    tbl_assignment_submission.syncIndexes(),
    tbl_assignment_submission_version.syncIndexes(),
    tbl_assignment_attachment.syncIndexes(),
    tbl_assignment_rubric.syncIndexes(),
    tbl_assignment_evaluation.syncIndexes(),
    tbl_assignment_feedback.syncIndexes(),
    tbl_assignment_reminder.syncIndexes(),
  ]);
  return { synced: true };
}

export async function down() {
  if (mongoose.connection.readyState !== 1) return { dropped: 0 };
  const results = await Promise.all([
    dropNamedIndexes(tbl_assignment, ["institute_id_1_assignment_code_1"]),
    dropNamedIndexes(tbl_assignment_question, ["assignment_id_1"]),
    dropNamedIndexes(tbl_assignment_allocation, ["assignment_id_1_student_id_1"]),
    dropNamedIndexes(tbl_assignment_submission, ["assignment_id_1_student_id_1"]),
    dropNamedIndexes(tbl_assignment_submission_version, ["submission_id_1"]),
    dropNamedIndexes(tbl_assignment_attachment, ["assignment_id_1"]),
    dropNamedIndexes(tbl_assignment_rubric, ["assignment_id_1"]),
    dropNamedIndexes(tbl_assignment_evaluation, ["submission_id_1"]),
    dropNamedIndexes(tbl_assignment_feedback, ["submission_id_1"]),
    dropNamedIndexes(tbl_assignment_reminder, [
      "assignment_id_1_student_id_1_interval_minutes_1",
    ]),
  ]);
  return { dropped: results.reduce((sum, r) => sum + r.dropped, 0) };
}
