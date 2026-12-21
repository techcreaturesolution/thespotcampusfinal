import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLES,
  validateLinkExistingRecruiterForm,
  validateRecruiterInviteForm,
} from "../src/utils/companyRecruiterValidation.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-03 companyRecruiterValidation validates invite and existing-user link forms", () => {
  const badInvite = validateRecruiterInviteForm({ email: "bad", recruiter_role: "UNKNOWN" });
  assert.ok(badInvite.email);
  assert.ok(badInvite.recruiter_role);

  assert.deepEqual(
    validateRecruiterInviteForm({ email: "hr@acme.com", recruiter_role: "RECRUITER" }),
    {},
  );

  const badLink = validateLinkExistingRecruiterForm({ email: "", user_id: "", recruiter_role: "RECRUITER" });
  assert.ok(badLink.email);
  assert.deepEqual(
    validateLinkExistingRecruiterForm({ user_id: "507f1f77bcf86cd799439011", recruiter_role: "VIEWER" }),
    {},
  );
  assert.ok(RECRUITER_ROLES.includes("COMPANY_ADMIN"));
  assert.ok(RECRUITER_PERMISSIONS.includes("MANAGE_RECRUITERS"));
});

test("S2-03 web routing, sidebar, admin modal, and recruiter invite acceptance are wired", () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  const layoutSrc = fs.readFileSync(path.join(ROOT, "src/common/pages/DashboardLayout.jsx"), "utf8");
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/admin/pages/ManageCompany.jsx"), "utf8");
  const guardSrc = fs.readFileSync(path.join(ROOT, "src/common/components/RoleGuard.jsx"), "utf8");
  const secSrc = fs.readFileSync(path.join(ROOT, "src/common/components/CompanyRecruitersSection.jsx"), "utf8");
  const pageSrc = fs.readFileSync(path.join(ROOT, "src/company/pages/CompanyRecruitersPage.jsx"), "utf8");
  const acceptSrc = fs.readFileSync(path.join(ROOT, "src/company/pages/AcceptRecruiterInvite.jsx"), "utf8");

  assert.match(appSrc, /company\/recruiters/);
  assert.match(appSrc, /accept-recruiter-invite\/:token/);
  assert.match(layoutSrc, /case "Recruiter(\s*\/\s*Company HR)?":/);
  assert.match(layoutSrc, /\/dashboard\/company\/recruiters/);
  assert.match(manageSrc, /CompanyRecruitersSection/);
  const roleUtilsSrc = fs.readFileSync(path.join(ROOT, "src/common/utils/roleUtils.js"), "utf8");
  assert.match(guardSrc, /ALL_VALID_ROLES|normalizeRole/);
  assert.match(roleUtilsSrc, /"Recruiter"/);
  assert.match(secSrc, /\/companies\/\$\{companyId\}\/recruiters/);
  assert.match(secSrc, /\/companies\/\$\{companyId\}\/recruiters\/primary/);
  assert.match(secSrc, /Confirm Primary Recruiter/);
  assert.match(secSrc, /MANAGE_PRIMARY_RECRUITER/);
  assert.match(secSrc, /PRIMARY_ELIGIBLE_RECRUITER_ROLES/);
  assert.match(secSrc, /\/recruiter-invitations\//);
  assert.match(pageSrc, /CompanyRecruitersSection/);
  assert.match(acceptSrc, /\/recruiter-invitations\/\$\{token\}\/accept/);

  for (const src of [secSrc, pageSrc, acceptSrc]) {
    assert.equal(/\bcollege_id\b|\bcollegeId\b/.test(src), false);
  }
});
