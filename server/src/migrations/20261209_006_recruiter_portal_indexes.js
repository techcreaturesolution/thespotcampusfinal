export const id = "20261209_006_recruiter_portal_indexes";
export const description = "Add indexes for S15-07 Advanced Recruiter Portal memberships and activity logs";

const INDEX_SPECS = [
  {
    collection: "tbl_recruiter_company_memberships",
    key: { user_id: 1, company_id: 1 },
    options: { unique: true, name: "idx_recruiter_membership_user_company" },
  },
  {
    collection: "tbl_recruiter_company_memberships",
    key: { company_id: 1, institute_id: 1, status: 1 },
    options: { name: "idx_recruiter_membership_company_inst_status" },
  },
  {
    collection: "tbl_recruiter_activity_logs",
    key: { company_id: 1, createdAt: -1 },
    options: { name: "idx_recruiter_activity_company_created" },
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
