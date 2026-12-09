export const migration = {
  id: "20261209_009_enterprise_api_indexes",
  description: "Add indexes for S15-10 Enterprise API Management",
  async up(db) {
    await db.collection("tbl_enterprise_api_clients").createIndex(
      { institute_id: 1, status: 1 },
      { name: "idx_ent_api_client_inst_status" },
    );
    await db.collection("tbl_enterprise_api_credentials").createIndex(
      { client_id: 1, status: 1 },
      { name: "idx_ent_api_cred_client_status" },
    );
    await db.collection("tbl_enterprise_webhooks").createIndex(
      { client_id: 1, is_active: 1 },
      { name: "idx_ent_webhook_client_active" },
    );
  },
};

export default migration;
