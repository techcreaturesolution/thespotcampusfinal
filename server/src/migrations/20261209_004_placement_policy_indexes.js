export const id = "20261209_004_placement_policy_indexes";
export const description = "Add indexes for S15-05 Placement Policy Configuration, versions, evaluations, and audit logs";

const INDEX_SPECS = [
  {
    collection: "tbl_placement_policies",
    key: { institute_id: 1, academic_year: 1, status: 1, applicability_scope: 1 },
    options: { name: "idx_policy_inst_year_status_scope" },
  },
  {
    collection: "tbl_placement_policy_versions",
    key: { policy_id: 1, version_number: 1 },
    options: { unique: true, name: "idx_policy_version_unique" },
  },
  {
    collection: "tbl_placement_eligibility_evaluations",
    key: { institute_id: 1, student_id: 1, policy_id: 1 },
    options: { name: "idx_policy_eval_inst_student" },
  },
  {
    collection: "tbl_placement_policy_audit_logs",
    key: { policy_id: 1, createdAt: -1 },
    options: { name: "idx_policy_audit_created" },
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
