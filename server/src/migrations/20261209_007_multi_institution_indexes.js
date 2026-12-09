export const migration = {
  id: "20261209_007_multi_institution_indexes",
  description: "Add indexes for S15-08 Multi-Institution Recruitment campaigns, participations, and audit logs",
  async up(db) {
    await db.collection("tbl_multi_institution_campaigns").createIndex(
      { company_id: 1, status: 1 },
      { name: "idx_multi_camp_company_status" },
    );
    await db.collection("tbl_campaign_institution_participations").createIndex(
      { campaign_id: 1, institute_id: 1 },
      { unique: true, name: "idx_camp_inst_unique" },
    );
    await db.collection("tbl_campaign_institution_participations").createIndex(
      { institute_id: 1, status: 1 },
      { name: "idx_camp_inst_status" },
    );
    await db.collection("tbl_campaign_audit_logs").createIndex(
      { campaign_id: 1, createdAt: -1 },
      { name: "idx_camp_audit_created" },
    );
  },
};

export default migration;
