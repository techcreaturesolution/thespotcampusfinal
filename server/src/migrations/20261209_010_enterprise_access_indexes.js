export const id = "20261209_010_enterprise_access_indexes";
export const description = "Add indexes for S15-11 Enterprise Access Management";

const INDEX_SPECS = [
  {
    collection: "tbl_eam_role_permissions",
    key: { institute_id: 1, role_name: 1 },
    options: { unique: true, name: "idx_eam_role_inst_name" },
  },
  {
    collection: "tbl_eam_delegations",
    key: { grantee_id: 1, status: 1, expires_at: 1 },
    options: { name: "idx_eam_delegation_grantee_status_exp" },
  },
  {
    collection: "tbl_eam_audit_logs",
    key: { institute_id: 1, createdAt: -1 },
    options: { name: "idx_eam_audit_inst_created" },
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
