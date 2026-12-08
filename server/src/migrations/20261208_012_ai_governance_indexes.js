import { tbl_ai_governance_policy, tbl_ai_usage_log } from "../modules/aiGovernance/aiGovernance.model.js";

export const id = "20261208_012_ai_governance_indexes";
export const description = "Ensure S14-10 AI Governance policy and usage log indexes";

const INDEX_SPECS = [
  {
    model: tbl_ai_governance_policy,
    key: { scope: 1, institute_id: 1 },
    options: { name: "idx_ai_gov_scope_inst" },
  },
  {
    model: tbl_ai_usage_log,
    key: { user_id: 1, createdAt: -1 },
    options: { name: "idx_ai_usage_user_recent" },
  },
  {
    model: tbl_ai_usage_log,
    key: { institute_id: 1, feature_key: 1, createdAt: -1 },
    options: { name: "idx_ai_usage_inst_feat" },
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
