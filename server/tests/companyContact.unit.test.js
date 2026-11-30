import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  normalizeContactEmail,
  normalizeContactName,
  normalizeContactPhone,
} from "../src/modules/companyContacts/companyContact.model.js";
import {
  ALLOWED_CONTACT_STATUS_TRANSITIONS,
  createCompanyContactService,
  toCompanyContactDto,
} from "../src/modules/companyContacts/companyContact.service.js";
import * as migration005 from "../src/migrations/005_company_contact_backfill.js";
import { COMPANY_CONTACT_STATUS } from "../src/utils/constants.js";

test("S2-02 normalizers clean email, phone, and full name deterministically", () => {
  assert.equal(normalizeContactEmail("  HR.Lead@AcmeTech.COM  "), "hr.lead@acmetech.com");
  assert.equal(normalizeContactEmail(null), "");

  assert.equal(normalizeContactPhone(" +91 (987) 654-3210 "), "+919876543210");
  assert.equal(normalizeContactPhone("022-4099-1122"), "02240991122");
  assert.equal(normalizeContactPhone("   "), "");

  assert.equal(normalizeContactName("  Priya ", " K. ", " Sharma "), "priya k. sharma");
  assert.equal(normalizeContactName("Aarav", "", "Patel"), "aarav patel");
});

test("S2-02 contact status lifecycle treats Archived as terminal state", () => {
  assert.deepEqual(ALLOWED_CONTACT_STATUS_TRANSITIONS[COMPANY_CONTACT_STATUS.ACTIVE], [
    COMPANY_CONTACT_STATUS.INACTIVE,
    COMPANY_CONTACT_STATUS.ARCHIVED,
  ]);
  assert.deepEqual(ALLOWED_CONTACT_STATUS_TRANSITIONS[COMPANY_CONTACT_STATUS.INACTIVE], [
    COMPANY_CONTACT_STATUS.ACTIVE,
    COMPANY_CONTACT_STATUS.ARCHIVED,
  ]);
  assert.deepEqual(ALLOWED_CONTACT_STATUS_TRANSITIONS[COMPANY_CONTACT_STATUS.ARCHIVED], []);
});

test("S2-02 toCompanyContactDto strips internal normalized fields and maps populated company", () => {
  const companyId = new mongoose.Types.ObjectId();
  const contactId = new mongoose.Types.ObjectId();
  const dto = toCompanyContactDto({
    _id: contactId,
    company_id: { _id: companyId, company_name: "Acme Labs" },
    first_name: "Neha",
    last_name: "Verma",
    display_name: "Neha Verma",
    normalized_name: "neha verma",
    normalized_email: "neha@acme.com",
    normalized_phone: "+919812345678",
    email: "neha@acme.com",
    phone: "+91 98123 45678",
    contact_type: "HR",
    is_primary: true,
    status: "Active",
    is_deleted: false,
  });

  assert.equal(dto.id, contactId);
  assert.equal(dto.company_id, companyId);
  assert.equal(dto.company_name, "Acme Labs");
  assert.equal(dto.is_primary, true);
  assert.equal("normalized_email" in dto, false);
  assert.equal("normalized_phone" in dto, false);
  assert.equal("normalized_name" in dto, false);
});

test("S2-02 service rejects invalid phone/email/contact_type inputs cleanly", async () => {
  const companyId = new mongoose.Types.ObjectId().toString();
  const svc = createCompanyContactService({
    Company: {
      findById: () => ({
        lean: async () => ({
          _id: companyId,
          company_name: "Acme",
          lifecycle_status: "Active",
          is_deleted: false,
        }),
      }),
    },
    CompanyContact: {
      findOne: () => ({ lean: async () => null }),
      countDocuments: async () => 0,
    },
    AuditLog: { create: async () => ({}) },
  });

  const admin = { role: "Admin", userId: new mongoose.Types.ObjectId().toString() };

  await assert.rejects(
    () =>
      svc.createContact(admin, companyId, {
        first_name: "Rohan",
        last_name: "Mehta",
        email: "not-an-email",
        phone: "9876543210",
      }),
    /Valid official email/,
  );

  await assert.rejects(
    () =>
      svc.createContact(admin, companyId, {
        first_name: "Rohan",
        last_name: "Mehta",
        email: "rohan@acme.com",
        phone: "12345",
      }),
    /7 to 15 digits/,
  );

  await assert.rejects(
    () =>
      svc.createContact(admin, companyId, {
        first_name: "Rohan",
        last_name: "Mehta",
        email: "rohan@acme.com",
        phone: "9876543210",
        contact_type: "UnknownRole",
      }),
    /contact_type must be one of/,
  );
});

test("S2-02 getContactMeta exposes canonical enums", () => {
  const svc = createCompanyContactService();
  const meta = svc.getContactMeta();
  assert.ok(meta.contact_types.includes("Recruiter"));
  assert.ok(meta.contact_types.includes("Placement Coordinator"));
  assert.deepEqual(meta.statuses, ["Active", "Inactive", "Archived"]);
  assert.deepEqual(meta.communication_methods, ["Email", "Phone", "Both"]);
});

test("S2-02 migration 005 backfill supports dryRun and idempotent execution", async () => {
  const c1 = new mongoose.Types.ObjectId();
  const c2 = new mongoose.Types.ObjectId();
  const inserted = [];
  const contactsData = [{ company_id: c2, is_deleted: false }];

  const db = {
    collection: (name) => {
      if (name === "tbl_companies") {
        return {
          find: () => ({
            toArray: async () => [
              { _id: c1, company_name: "Beta Corp", company_email: "hr@beta.com", company_contact: "9876500001" },
              { _id: c2, company_name: "Existing Co", company_email: "hr@existing.com", company_contact: "9876500002" },
            ],
          }),
        };
      }
      return {
        countDocuments: async ({ company_id }) =>
          contactsData.filter((d) => String(d.company_id) === String(company_id) && !d.is_deleted).length,
        insertOne: async (doc) => {
          inserted.push(doc);
          contactsData.push(doc);
        },
      };
    },
  };

  const dry = await migration005.up(db, { dryRun: true });
  assert.equal(dry.wouldCreate, 1);
  assert.equal(dry.skippedExisting, 1);
  assert.equal(inserted.length, 0);

  const firstRun = await migration005.up(db, { dryRun: false });
  assert.equal(firstRun.created, 1);
  assert.equal(firstRun.skippedExisting, 1);
  assert.equal(inserted[0].is_primary, true);
  assert.equal(inserted[0].normalized_email, "hr@beta.com");

  const secondRun = await migration005.up(db, { dryRun: false });
  assert.equal(secondRun.created, 0);
  assert.equal(secondRun.skippedExisting, 2);
});
