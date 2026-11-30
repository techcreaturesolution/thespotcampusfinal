import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  COMPANY_CONTACT_COMM_METHODS,
  COMPANY_CONTACT_STATUSES,
  COMPANY_CONTACT_TYPES,
  validateCompanyContactForm,
} from "../src/utils/companyContactValidation.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-02 companyContactValidation validates names, emails, phones, and enums", () => {
  const bad = validateCompanyContactForm({
    first_name: "",
    last_name: "",
    email: "invalid",
    alternate_email: "bad-alt",
    phone: "123",
    contact_type: "InvalidType",
    preferred_communication_method: "CarrierPigeon",
  });
  assert.ok(bad.first_name);
  assert.ok(bad.last_name);
  assert.ok(bad.email);
  assert.ok(bad.alternate_email);
  assert.ok(bad.phone);
  assert.ok(bad.contact_type);
  assert.ok(bad.preferred_communication_method);

  const good = validateCompanyContactForm({
    first_name: "Priya",
    last_name: "Nair",
    email: "priya.nair@acmetech.io",
    alternate_email: "backup@acmetech.io",
    phone: "+91 98765 43210",
    contact_type: "Placement Coordinator",
    preferred_communication_method: "Both",
  });
  assert.deepEqual(good, {});
  assert.ok(COMPANY_CONTACT_TYPES.includes("HR"));
  assert.deepEqual(COMPANY_CONTACT_STATUSES, ["Active", "Inactive", "Archived"]);
  assert.deepEqual(COMPANY_CONTACT_COMM_METHODS, ["Email", "Phone", "Both"]);
});

test("S2-02 web routing, sidebar, and admin company contacts integration are wired", () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  const layoutSrc = fs.readFileSync(path.join(ROOT, "src/common/pages/DashboardLayout.jsx"), "utf8");
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/admin/pages/ManageCompany.jsx"), "utf8");
  const sectionSrc = fs.readFileSync(
    path.join(ROOT, "src/common/components/CompanyContactsSection.jsx"),
    "utf8",
  );
  const pageSrc = fs.readFileSync(
    path.join(ROOT, "src/company/pages/CompanyContactsPage.jsx"),
    "utf8",
  );

  assert.match(appSrc, /company\/contacts/);
  assert.match(appSrc, /CompanyContactsPage/);
  assert.match(layoutSrc, /\/dashboard\/company\/contacts/);
  assert.match(manageSrc, /CompanyContactsSection/);
  assert.match(manageSrc, /Manage Contacts/);
  assert.match(sectionSrc, /\/companies\/\$\{companyId\}\/contacts/);
  assert.match(sectionSrc, /\/company-contacts\//);
  assert.match(pageSrc, /CompanyContactsSection/);

  for (const src of [sectionSrc, pageSrc]) {
    assert.equal(/\bcollege_id\b|\bcollegeId\b/.test(src), false);
  }
});
