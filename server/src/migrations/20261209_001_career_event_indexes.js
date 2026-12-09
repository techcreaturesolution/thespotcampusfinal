import { tbl_career_event, tbl_career_event_registration } from "../modules/careerEvent/careerEvent.model.js";

export const id = "20261209_001_career_event_indexes";
export const description = "Ensure S15-01 Career Event and Registration indexes";

const INDEX_SPECS = [
  {
    model: tbl_career_event,
    key: { institute_id: 1, status: 1, event_date: 1 },
    options: { name: "idx_career_event_inst_status_date" },
  },
  {
    model: tbl_career_event_registration,
    key: { event_id: 1, student_id: 1 },
    options: { unique: true, name: "idx_career_event_reg_unique" },
  },
];

export async function up({ dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      if (spec.model.collection?.createIndex) {
        await spec.model.collection.createIndex(spec.key, spec.options);
      }
    }
  }
  return { id, status: dryRun ? "dry-run" : "applied" };
}

export async function down({ dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      if (spec.model.collection?.dropIndex) {
        try {
          await spec.model.collection.dropIndex(spec.options.name);
        } catch (err) {
          if (err?.codeName !== "IndexNotFound") throw err;
        }
      }
    }
  }
  return { id, status: dryRun ? "dry-run" : "rolled-back" };
}
