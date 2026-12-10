export const id = "20261209_009_enterprise_api_indexes";
export const description = "Add indexes for S15-10 Enterprise API Management";

const INDEX_SPECS = [
  {
    collection: "tbl_enterprise_api_clients",
    key: { institute_id: 1, status: 1 },
    options: { name: "idx_ent_api_client_inst_status" },
  },
  {
    collection: "tbl_enterprise_api_credentials",
    key: { client_id: 1, status: 1 },
    options: { name: "idx_ent_api_cred_client_status" },
  },
  {
    collection: "tbl_enterprise_webhooks",
    key: { client_id: 1, is_active: 1 },
    options: { name: "idx_ent_webhook_client_active" },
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
