export const migration = {
  id: "20261209_006_recruiter_portal_indexes",
  description: "Add indexes for S15-07 Advanced Recruiter Portal memberships and activity logs",
  async up(db) {
    await db.collection("tbl_recruiter_company_memberships").createIndex(
      { user_id: 1, company_id: 1 },
      { unique: true, name: "idx_recruiter_membership_user_company" },
    );
    await db.collection("tbl_recruiter_company_memberships").createIndex(
      { company_id: 1, institute_id: 1, status: 1 },
      { name: "idx_recruiter_membership_company_inst_status" },
    );
    await db.collection("tbl_recruiter_activity_logs").createIndex(
      { company_id: 1, createdAt: -1 },
      { name: "idx_recruiter_activity_company_created" },
    );
  },
};

export default migration;
