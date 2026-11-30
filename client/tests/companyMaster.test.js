import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  isSafeCompanyUrl,
  validateCompanyMasterForm,
} from "../src/utils/companyValidation.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-01 companyValidation validates required fields, website protocol, and founded year bounds", () => {
  const badErrors = validateCompanyMasterForm(
    {
      company_name: "A",
      company_email: "bad-email",
      company_website: "javascript:alert(1)",
      founded_year: 1700,
    },
    { isCreate: true },
  );
  assert.ok(badErrors.company_name);
  assert.ok(badErrors.company_email);
  assert.ok(badErrors.company_website);
  assert.ok(badErrors.founded_year);

  const okErrors = validateCompanyMasterForm(
    {
      company_name: "Acme Technologies",
      company_email: "hr@acmetech.io",
      company_website: "https://acmetech.io",
      company_type: "Startup",
      company_size: "11-50",
      founded_year: 2021,
    },
    { isCreate: true },
  );
  assert.deepEqual(okErrors, {});
  assert.equal(isSafeCompanyUrl("https://acmetech.io"), true);
  assert.equal(isSafeCompanyUrl("ftp://acmetech.io"), false);
});

test("S2-01 ManageCompany uses /companies endpoints and CompanyMasterModal", () => {
  const manageSource = fs.readFileSync(
    path.join(ROOT, "src/admin/pages/ManageCompany.jsx"),
    "utf8",
  );
  assert.match(manageSource, /\/companies\?/);
  assert.match(manageSource, /\/companies\/\$\{id\}\/status/);
  assert.match(manageSource, /CompanyMasterModal/);
});
