export const id = "20261209_005_dms_indexes";
export const description = "Add indexes for S15-06 Document Management categories, versions, verifications, access grants, and audit logs";

const INDEX_SPECS = [
  {
    collection: "tbl_dms_categories",
    key: { institute_id: 1, group: 1, name: 1 },
    options: { unique: true, name: "idx_dms_cat_inst_group_name" },
  },
  {
    collection: "tbl_dms_versions",
    key: { document_id: 1, version_number: 1 },
    options: { unique: true, name: "idx_dms_ver_doc_num" },
  },
  {
    collection: "tbl_dms_verifications",
    key: { institute_id: 1, status: 1, expiry_date: 1 },
    options: { name: "idx_dms_verif_inst_status_exp" },
  },
  {
    collection: "tbl_dms_access_grants",
    key: { document_id: 1, granted_to_user_id: 1, is_active: 1 },
    options: { name: "idx_dms_grant_doc_user_active" },
  },
  {
    collection: "tbl_dms_audit_logs",
    key: { document_id: 1, createdAt: -1 },
    options: { name: "idx_dms_audit_doc_created" },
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
