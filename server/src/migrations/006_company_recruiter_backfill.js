import {
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_STATUS,
} from "../utils/constants.js";

export const id = "006_company_recruiter_backfill";
export const name = "Backfill initial COMPANY_ADMIN primary recruiter association per existing canonical company";

export async function precondition(db) {
  const cols = await db.listCollections({ name: "tbl_companies" }).toArray();
  return { ok: true, companiesCollectionExists: cols.length > 0 };
}

export async function up(db, { dryRun = false } = {}) {
  const companiesCol = db.collection("tbl_companies");
  const recruitersCol = db.collection("tbl_company_recruiters");

  const companies = await companiesCol
    .find({ is_deleted: { $ne: true } })
    .toArray();

  let wouldCreate = 0;
  let created = 0;
  let skippedExisting = 0;

  for (const company of companies) {
    const existingCount = await recruitersCol.countDocuments({
      company_id: company._id,
      is_deleted: { $ne: true },
    });
    if (existingCount > 0) {
      skippedExisting += 1;
      continue;
    }

    if (dryRun) {
      wouldCreate += 1;
      continue;
    }

    const now = new Date();
    await recruitersCol.insertOne({
      company_id: company._id,
      user_id: company._id,
      user_model: "tbl_company",
      contact_id: null,
      institute_id: null,
      recruiter_role: "COMPANY_ADMIN",
      permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.COMPANY_ADMIN],
      designation: "Company Account Owner",
      department: "Recruitment",
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: true,
      invitation_id: null,
      joined_at: company.createdAt || now,
      activated_at: company.createdAt || now,
      deactivated_at: null,
      suspended_at: null,
      removed_at: null,
      is_deleted: false,
      created_by_id: company._id,
      updated_by_id: company._id,
      createdAt: now,
      updatedAt: now,
    });
    created += 1;
  }

  return dryRun
    ? { action: "WOULD_BACKFILL_COMPANY_RECRUITERS", wouldCreate, skippedExisting }
    : { created, skippedExisting };
}

export async function down() {
  return {
    note: "Non-destructive rollback: backfilled company-recruiter associations preserved to maintain historical recruitment attribution",
  };
}
