import {
  normalizeContactEmail,
  normalizeContactName,
  normalizeContactPhone,
} from "../modules/companyContacts/companyContact.model.js";
import { COMPANY_CONTACT_STATUS } from "../utils/constants.js";

export const id = "005_company_contact_backfill";
export const name = "Backfill initial primary contact per existing company without existing contact records";

export async function precondition(db) {
  const cols = await db.listCollections({ name: "tbl_companies" }).toArray();
  return { ok: true, companiesCollectionExists: cols.length > 0 };
}

export async function up(db, { dryRun = false } = {}) {
  const companiesCol = db.collection("tbl_companies");
  const contactsCol = db.collection("tbl_company_contacts");

  const companies = await companiesCol
    .find({ is_deleted: { $ne: true }, company_email: { $exists: true, $ne: "" } })
    .toArray();

  let wouldCreate = 0;
  let created = 0;
  let skippedExisting = 0;

  for (const company of companies) {
    const existingCount = await contactsCol.countDocuments({
      company_id: company._id,
      is_deleted: { $ne: true },
    });
    if (existingCount > 0) {
      skippedExisting += 1;
      continue;
    }

    const email = normalizeContactEmail(company.company_email || "");
    const rawPhone = String(company.company_contact || "").trim() || "0000000000";
    const normPhone = normalizeContactPhone(rawPhone) || "0000000000";
    const baseName = String(company.company_name || "Company Admin").trim();
    const parts = baseName.split(/\s+/);
    const firstName = (parts[0] || "Primary").slice(0, 60);
    const lastName = (parts.slice(1).join(" ") || "Representative").slice(0, 60);

    if (dryRun) {
      wouldCreate += 1;
      continue;
    }

    await contactsCol.insertOne({
      company_id: company._id,
      institute_id: null,
      user_id: null,
      first_name: firstName,
      middle_name: "",
      last_name: lastName,
      display_name: `${firstName} ${lastName}`,
      normalized_name: normalizeContactName(firstName, "", lastName),
      job_title: "Primary Representative",
      designation: "Primary Contact",
      department: "Recruitment",
      contact_type: "Company Admin",
      is_primary: true,
      email,
      normalized_email: email,
      alternate_email: "",
      phone: rawPhone,
      normalized_phone: normPhone,
      alternate_phone: String(company.alternate_contact || "").trim().slice(0, 25),
      extension: "",
      preferred_communication_method: "Email",
      status: COMPANY_CONTACT_STATUS.ACTIVE,
      is_deleted: false,
      archived_at: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    created += 1;
  }

  return dryRun
    ? { action: "WOULD_BACKFILL_PRIMARY_CONTACTS", wouldCreate, skippedExisting }
    : { created, skippedExisting };
}

export async function down() {
  return {
    note: "Non-destructive rollback: backfilled company contacts preserved to maintain historical recruitment references",
  };
}
