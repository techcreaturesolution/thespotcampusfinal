import {
  extractCompanyDomain,
  normalizeCompanyName,
  normalizeRegistrationNumber,
} from "../modules/company/company.model.js";
import { COMPANY_MASTER_STATUS, STATUS } from "../utils/constants.js";

export const id = "004_company_master_canonicalization";
export const name = "Backfill normalized canonical identity fields and lifecycle indexes on tbl_companies";

export async function precondition(db) {
  const cols = await db.listCollections({ name: "tbl_companies" }).toArray();
  return { ok: true, collectionExists: cols.length > 0 };
}

export async function up(db, { dryRun = false } = {}) {
  const col = db.collection("tbl_companies");
  const docs = await col.find({ is_deleted: { $ne: true } }).toArray();

  let updatedCount = 0;
  let duplicateNamesDetected = 0;
  const seenNames = new Set();

  for (const doc of docs) {
    const baseNormalizedName = normalizeCompanyName(doc.company_name || "");
    let finalNormalizedName = baseNormalizedName;
    if (finalNormalizedName && seenNames.has(finalNormalizedName)) {
      duplicateNamesDetected += 1;
      finalNormalizedName = `${baseNormalizedName} (${String(doc._id).slice(-6)})`;
    }
    if (finalNormalizedName) seenNames.add(finalNormalizedName);

    const extractedDomain = extractCompanyDomain(doc.official_domain || doc.company_website || "");
    const normalizedReg = normalizeRegistrationNumber(doc.registration_number || "");
    const derivedLifecycle =
      doc.lifecycle_status ||
      (doc.company_status === STATUS.DEACTIVE || doc.company_status === "Inactive"
        ? COMPANY_MASTER_STATUS.INACTIVE
        : doc.company_status === "Suspended"
          ? COMPANY_MASTER_STATUS.SUSPENDED
          : COMPANY_MASTER_STATUS.ACTIVE);

    if (dryRun) {
      updatedCount += 1;
      continue;
    }

    const $set = {
      is_deleted: Boolean(doc.is_deleted),
      lifecycle_status: derivedLifecycle,
      display_name: doc.display_name || doc.company_name || "",
    };
    if (finalNormalizedName) $set.normalized_name = finalNormalizedName;
    if (extractedDomain) {
      $set.official_domain = doc.official_domain || extractedDomain;
      $set.normalized_domain = extractedDomain;
    }
    if (normalizedReg) $set.normalized_registration_number = normalizedReg;

    await col.updateOne({ _id: doc._id }, { $set });
    updatedCount += 1;
  }

  if (dryRun) {
    return {
      action: "WOULD_CANONICALIZE_COMPANIES",
      scanned: docs.length,
      would_update: updatedCount,
      duplicate_names_disambiguated: duplicateNamesDetected,
    };
  }

  return {
    scanned: docs.length,
    updated: updatedCount,
    duplicate_names_disambiguated: duplicateNamesDetected,
  };
}

export async function down() {
  return {
    note: "Non-destructive rollback: normalized Company Master fields preserved to prevent breaking jobs and interviews",
  };
}
