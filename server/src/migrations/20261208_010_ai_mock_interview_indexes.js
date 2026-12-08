import { tbl_ai_mock_interview_session } from "../modules/mockInterview/mockInterview.model.js";

export const id = "20261208_010_ai_mock_interview_indexes";
export const description = "Ensure S14-06 AI Mock Interview session indexes";

const INDEX_SPECS = [
  {
    model: tbl_ai_mock_interview_session,
    key: { student_id: 1, status: 1, createdAt: -1 },
    options: { name: "idx_mock_iv_stu_status" },
  },
  {
    model: tbl_ai_mock_interview_session,
    key: { institute_id: 1, status: 1 },
    options: { name: "idx_mock_iv_inst_status" },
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
