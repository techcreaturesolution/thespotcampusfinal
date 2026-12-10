export const id = "20261209_008_calendar_integrations_indexes";
export const description = "Add indexes for S15-09 External Calendar Integrations";

const INDEX_SPECS = [
  {
    collection: "tbl_external_calendar_connections",
    key: { user_id: 1, provider: 1 },
    options: { name: "idx_ext_cal_user_provider" },
  },
  {
    collection: "tbl_external_calendar_mappings",
    key: { connection_id: 1, internal_event_id: 1 },
    options: { unique: true, name: "idx_ext_cal_mapping_unique" },
  },
  {
    collection: "tbl_calendar_sync_conflicts",
    key: { user_id: 1, resolution_status: 1 },
    options: { name: "idx_ext_cal_conflict_user_status" },
  },
];

export async function up(db, { dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      await db.collection(spec.collection).createIndex(spec.key, spec.options);
    }
  }
  return {
    id,
    status: dryRun ? "dry-run" : "applied",
    dryRun,
    collections: [...new Set(INDEX_SPECS.map((s) => s.collection))],
  };
}

export async function down(db, { dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      try {
        await db.collection(spec.collection).dropIndex(spec.options.name);
      } catch (err) {
        if (err?.codeName !== "IndexNotFound" && err?.code !== 27) throw err;
      }
    }
  }
  return {
    id,
    status: dryRun ? "dry-run" : "rolled-back",
    dryRun,
    collections: [...new Set(INDEX_SPECS.map((s) => s.collection))],
  };
}

export const migration = { id, description, up, down };
export default migration;
