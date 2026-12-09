export const migration = {
  id: "20261209_008_calendar_integrations_indexes",
  description: "Add indexes for S15-09 External Calendar Integrations",
  async up(db) {
    await db.collection("tbl_external_calendar_connections").createIndex(
      { user_id: 1, provider: 1 },
      { name: "idx_ext_cal_user_provider" },
    );
    await db.collection("tbl_external_calendar_mappings").createIndex(
      { connection_id: 1, internal_event_id: 1 },
      { unique: true, name: "idx_ext_cal_mapping_unique" },
    );
    await db.collection("tbl_calendar_sync_conflicts").createIndex(
      { user_id: 1, resolution_status: 1 },
      { name: "idx_ext_cal_conflict_user_status" },
    );
  },
};

export default migration;
