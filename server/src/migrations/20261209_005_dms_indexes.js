export const migration = {
  id: "20261209_005_dms_indexes",
  description: "Add indexes for S15-06 Document Management categories, versions, verifications, access grants, and audit logs",
  async up(db) {
    await db.collection("tbl_dms_categories").createIndex(
      { institute_id: 1, group: 1, name: 1 },
      { unique: true, name: "idx_dms_cat_inst_group_name" },
    );
    await db.collection("tbl_dms_versions").createIndex(
      { document_id: 1, version_number: 1 },
      { unique: true, name: "idx_dms_ver_doc_num" },
    );
    await db.collection("tbl_dms_verifications").createIndex(
      { institute_id: 1, status: 1, expiry_date: 1 },
      { name: "idx_dms_verif_inst_status_exp" },
    );
    await db.collection("tbl_dms_access_grants").createIndex(
      { document_id: 1, granted_to_user_id: 1, is_active: 1 },
      { name: "idx_dms_grant_doc_user_active" },
    );
    await db.collection("tbl_dms_audit_logs").createIndex(
      { document_id: 1, createdAt: -1 },
      { name: "idx_dms_audit_doc_created" },
    );
  },
};

export default migration;
