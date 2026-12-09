export const migration = {
  id: "20261209_004_placement_policy_indexes",
  description: "Add indexes for S15-05 Placement Policy Configuration, versions, evaluations, and audit logs",
  async up(db) {
    await db.collection("tbl_placement_policies").createIndex(
      { institute_id: 1, academic_year: 1, status: 1, applicability_scope: 1 },
      { name: "idx_policy_inst_year_status_scope" },
    );
    await db.collection("tbl_placement_policy_versions").createIndex(
      { policy_id: 1, version_number: 1 },
      { unique: true, name: "idx_policy_version_unique" },
    );
    await db.collection("tbl_placement_eligibility_evaluations").createIndex(
      { institute_id: 1, student_id: 1, policy_id: 1 },
      { name: "idx_policy_eval_inst_student" },
    );
    await db.collection("tbl_placement_policy_audit_logs").createIndex(
      { policy_id: 1, createdAt: -1 },
      { name: "idx_policy_audit_created" },
    );
  },
};

export default migration;
