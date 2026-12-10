export const id = "20261209_007_multi_institution_indexes";
export const description = "Add indexes for S15-08 Multi-Institution Recruitment campaigns, participations, and audit logs";

const INDEX_SPECS = [
  {
    collection: "tbl_multi_institution_campaigns",
    key: { company_id: 1, status: 1 },
    options: { name: "idx_multi_camp_company_status" },
  },
  {
    collection: "tbl_campaign_institution_participations",
    key: { campaign_id: 1, institute_id: 1 },
    options: { unique: true, name: "idx_camp_inst_unique" },
  },
  {
    collection: "tbl_campaign_institution_participations",
    key: { institute_id: 1, status: 1 },
    options: { name: "idx_camp_inst_status" },
  },
  {
    collection: "tbl_campaign_audit_logs",
    key: { campaign_id: 1, createdAt: -1 },
    options: { name: "idx_camp_audit_created" },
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
