import {
  tbl_score_component,
  tbl_score_component_history,
} from "../modules/readiness/readiness.model.js";

export const id = "20261208_003_readiness_score_components";
export const description = "Ensure S13-02 configurable score component and history indexes";

const COMPONENT_INDEXES = [
  {
    key: { institute_id: 1, code: 1 },
    options: { unique: true, partialFilterExpression: { is_deleted: false }, name: "idx_score_comp_inst_code" },
  },
  {
    key: { institute_id: 1, category_key: 1, is_enabled: 1, display_order: 1 },
    options: { name: "idx_score_comp_inst_cat_enabled" },
  },
];

const HISTORY_INDEXES = [
  {
    key: { component_id: 1, config_version: -1 },
    options: { name: "idx_score_comp_hist_ver" },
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
  await applyIndexes(tbl_score_component.collection, COMPONENT_INDEXES, dryRun);
  await applyIndexes(tbl_score_component_history.collection, HISTORY_INDEXES, dryRun);
  return { id, status: dryRun ? "dry-run" : "applied" };
}

export async function down({ dryRun = false } = {}) {
  await dropIndexes(tbl_score_component.collection, COMPONENT_INDEXES, dryRun);
  await dropIndexes(tbl_score_component_history.collection, HISTORY_INDEXES, dryRun);
  return { id, status: dryRun ? "dry-run" : "rolled-back" };
}
