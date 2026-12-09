import { tbl_alumni_mentorship, tbl_alumni_profile, tbl_alumni_referral } from "../modules/alumni/alumni.model.js";

export const id = "20261209_002_alumni_indexes";
export const description = "Ensure S15-02 Alumni Management indexes";

const INDEX_SPECS = [
  {
    model: tbl_alumni_profile,
    key: { user_id: 1 },
    options: { unique: true, name: "idx_alumni_user_unique" },
  },
  {
    model: tbl_alumni_profile,
    key: { institute_id: 1, verification_status: 1, graduation_year: -1 },
    options: { name: "idx_alumni_inst_verif_year" },
  },
  {
    model: tbl_alumni_mentorship,
    key: { mentor_alumni_id: 1, status: 1 },
    options: { name: "idx_alumni_mentor_status" },
  },
  {
    model: tbl_alumni_referral,
    key: { institute_id: 1, status: 1 },
    options: { name: "idx_alumni_referral_inst_status" },
  },
];

export async function up({ dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      if (spec.model.collection?.createIndex) {
        await spec.model.collection.createIndex(spec.key, spec.options);
      }
    }
  }
  return { id, status: dryRun ? "dry-run" : "applied" };
}

export async function down({ dryRun = false } = {}) {
  if (!dryRun) {
    for (const spec of INDEX_SPECS) {
      if (spec.model.collection?.dropIndex) {
        try {
          await spec.model.collection.dropIndex(spec.options.name);
        } catch (err) {
          if (err?.codeName !== "IndexNotFound") throw err;
        }
      }
    }
  }
  return { id, status: dryRun ? "dry-run" : "rolled-back" };
}
