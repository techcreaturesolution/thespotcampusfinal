export const migration = {
  id: "20261209_010_enterprise_access_indexes",
  description: "Add indexes for S15-11 Enterprise Access Management",
  async up(db) {
    await db.collection("tbl_eam_role_permissions").createIndex(
      { institute_id: 1, role_name: 1 },
      { unique: true, name: "idx_eam_role_inst_name" },
    );
    await db.collection("tbl_eam_delegations").createIndex(
      { grantee_id: 1, status: 1, expires_at: 1 },
      { name: "idx_eam_delegation_grantee_status_exp" },
    );
    await db.collection("tbl_eam_audit_logs").createIndex(
      { institute_id: 1, createdAt: -1 },
      { name: "idx_eam_audit_inst_created" },
    );
  },
};

export default migration;
