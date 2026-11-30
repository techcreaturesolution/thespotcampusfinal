import {
  COMPANY_MASTER_STATUS,
  STATUS,
} from "../utils/constants.js";

export const id = "010_company_lifecycle_canonicalization";
export const name = "Canonicalize legacy company status fields and initialize lifecycle_version & audit metadata";

export async function precondition(db) {
  const cols = await db.listCollections({ name: "tbl_companies" }).toArray();
  return { ok: true, companiesCollectionExists: cols.length > 0 };
}

export async function up(db, { dryRun = false } = {}) {
  const companiesCol = db.collection("tbl_companies");

  const candidates = await companiesCol
    .find({
      $or: [
        { lifecycle_version: { $exists: false } },
        { lifecycle_status: { $exists: false } },
        { lifecycle_updated_at: { $exists: false } },
        { is_deleted: true, lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE },
      ],
    })
    .toArray();

  let wouldUpdate = 0;
  let updated = 0;

  for (const company of candidates) {
    let targetLifecycle = company.lifecycle_status;

    if (company.is_deleted === true) {
      targetLifecycle = COMPANY_MASTER_STATUS.ARCHIVED;
    } else if (!targetLifecycle || !Object.values(COMPANY_MASTER_STATUS).includes(targetLifecycle)) {
      if (company.company_status === STATUS.DEACTIVE || company.company_status === "Inactive") {
        targetLifecycle = COMPANY_MASTER_STATUS.INACTIVE;
      } else if (company.company_status === "Suspended") {
        targetLifecycle = COMPANY_MASTER_STATUS.SUSPENDED;
      } else {
        targetLifecycle = COMPANY_MASTER_STATUS.ACTIVE;
      }
    }

    if (dryRun) {
      wouldUpdate += 1;
      continue;
    }

    await companiesCol.updateOne(
      { _id: company._id },
      {
        $set: {
          lifecycle_status: targetLifecycle,
          lifecycle_version: Number(company.lifecycle_version || 1),
          lifecycle_updated_at: company.lifecycle_updated_at || company.updatedAt || company.createdAt || new Date(),
          lifecycle_reason: company.lifecycle_reason || "Legacy company status canonicalized",
        },
      },
    );
    updated += 1;
  }

  return dryRun
    ? { action: "WOULD_CANONICALIZE_COMPANY_LIFECYCLE", wouldUpdate }
    : { updated };
}

export async function down() {
  return {
    note: "Non-destructive rollback: canonical lifecycle metadata is retained without altering company_status.",
  };
}
