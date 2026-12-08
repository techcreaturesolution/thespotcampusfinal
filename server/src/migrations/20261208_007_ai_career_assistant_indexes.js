import {
  tbl_career_assistant_usage,
  tbl_career_conversation,
  tbl_career_message,
  tbl_career_preference,
  tbl_career_prep_plan,
} from "../modules/careerAssistant/careerAssistant.model.js";

export const id = "20261208_007_ai_career_assistant_indexes";
export const description = "Ensure S14-01 AI Career Assistant indexes for conversations, messages, plans, preferences, and usage";

const INDEX_SPECS = [
  {
    model: tbl_career_conversation,
    key: { student_id: 1, is_deleted: 1, last_message_at: -1 },
    options: { name: "idx_career_conv_stu_recent" },
  },
  {
    model: tbl_career_message,
    key: { conversation_id: 1, createdAt: 1 },
    options: { name: "idx_career_msg_conv_order" },
  },
  {
    model: tbl_career_prep_plan,
    key: { student_id: 1, status: 1, createdAt: -1 },
    options: { name: "idx_career_plan_stu_status" },
  },
  {
    model: tbl_career_preference,
    key: { student_id: 1 },
    options: { unique: true, name: "idx_career_pref_stu_unique" },
  },
  {
    model: tbl_career_assistant_usage,
    key: { institute_id: 1, topic: 1, createdAt: -1 },
    options: { name: "idx_career_usage_inst_topic" },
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
