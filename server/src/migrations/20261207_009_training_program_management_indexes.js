import mongoose from "mongoose";
import tbl_training_program, {
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_module,
  tbl_training_session,
} from "../modules/training/training.model.js";

export const id = "20261207_009_training_program_management_indexes";
export const description =
  "Create indexes for S12-01 Training Program, Batch, Enrollment, Module, and Session collections";

const INDEX_SPECS = [
  {
    name: "idx_training_program_inst_status_cat",
    model: tbl_training_program,
    keys: { institute_id: 1, status: 1, category: 1 },
  },
  {
    name: "idx_training_batch_prog_code",
    model: tbl_training_batch,
    keys: { program_id: 1, batch_code: 1 },
  },
  {
    name: "idx_training_enrollment_prog_student",
    model: tbl_training_enrollment,
    keys: { program_id: 1, student_id: 1 },
  },
  {
    name: "idx_training_module_prog_seq",
    model: tbl_training_module,
    keys: { program_id: 1, sequence: 1 },
  },
  {
    name: "idx_training_session_trainer_date",
    model: tbl_training_session,
    keys: { trainer_id: 1, session_date: 1 },
  },
];

export async function up(_db, { dryRun = false } = {}) {
  if (dryRun || mongoose.connection.readyState !== 1) {
    return {
      dryRun: true,
      collections: [
        "tbl_training_programs",
        "tbl_training_batches",
        "tbl_training_enrollments",
        "tbl_training_modules",
        "tbl_training_sessions",
      ],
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
