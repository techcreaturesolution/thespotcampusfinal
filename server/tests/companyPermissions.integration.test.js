/**
 * S2-10 — Company Access and Permissions
 * companyPermissions.integration.test.js
 *
 * Integration-style tests using node:test + mock patterns (no network/DB needed).
 * Tests authorization middleware integration, IDOR, cross-institute isolation,
 * privilege escalation, and mass assignment protection.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  COMPANY_MASTER_STATUS,
  COMPANY_MASTER_PERMISSIONS,
  COMPANY_MASTER_ROLE_PERMISSIONS,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
} from "../src/utils/constants.js";

import {
  assertInstituteScope,
  assertCanViewCompany,
  assertCanUpdateCompany,
  assertCanManageLifecycle,
  assertCanManageContacts,
  assertCanManageRecruiters,
  assertCanViewRelatedData,
  assertCanWriteHiringHistory,
  getCompanyInstituteScope,
  stripProtectedFields,
  canViewCompany,
  canManageLifecycle,
} from "../src/utils/companyPolicy.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const INST_A = "60000000000000000000000a";
const INST_B = "60000000000000000000000b";
const COMP_1 = "61000000000000000000001a";
const COMP_2 = "61000000000000000000002a";
const USER_ADMIN = "62000000000000000000000a";
const USER_TPO_A = "62000000000000000000000b";
const USER_COMPANY_1 = "62000000000000000000000c";
const USER_RECRUITER_ADMIN = "62000000000000000000000d";
const USER_RECRUITER_VIEWER = "62000000000000000000000e";
const USER_STUDENT = "62000000000000000000000f";

function company(overrides = {}) {
  return {
    _id: COMP_1,
    name: "Alpha Corp",
    lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
    institute_id: INST_A,
    company_user_id: USER_COMPANY_1,
    ...overrides,
  };
}

function adminActor() {
  return { userId: USER_ADMIN, role: "Admin" };
}

function tpoActor(instituteId = INST_A) {
  return { userId: USER_TPO_A, role: "TPO", instituteId };
}

function companyActor(userId = USER_COMPANY_1) {
  return { userId, role: "Company" };
}

function recruiterActor(permissions = [], overrides = {}) {
  return {
    userId: USER_RECRUITER_ADMIN,
    role: "Recruiter",
    recruiterPermissions: permissions,
    recruiterInstituteId: INST_A,
    ...overrides,
  };
}

function studentActor() {
  return { userId: USER_STUDENT, role: "Student" };
}

// ---------------------------------------------------------------------------
// Cross-institute isolation tests
// ---------------------------------------------------------------------------

test("S2-10 integration: TPO from Institute B cannot view Institute A company (404, not 403)", () => {
  const tpoBad = tpoActor(INST_B);
  const compA = company();
  assert.throws(
    () => assertInstituteScope(tpoBad, compA, "Company"),
    (err) => {
      assert.strictEqual(err.statusCode, 404, "Must return 404 to avoid leaking existence");
      return true;
    }
  );
});

test("S2-10 integration: TPO from Institute A can view Institute A company", () => {
  const tpoGood = tpoActor(INST_A);
  const compA = company();
  assert.doesNotThrow(() => assertInstituteScope(tpoGood, compA, "Company"));
});

test("S2-10 integration: Admin bypasses institute isolation completely", () => {
  const admin = adminActor();
  const compA = company({ institute_id: INST_B });
  assert.doesNotThrow(() => assertInstituteScope(admin, compA, "Company"));
});

test("S2-10 integration: Recruiter from Institute B cannot access Institute A company", () => {
  const rec = recruiterActor(Object.values(RECRUITER_PERMISSIONS), { recruiterInstituteId: INST_B });
  const compA = company({ institute_id: INST_A });
  assert.throws(
    () => assertInstituteScope(rec, compA, "Company"),
    (err) => err.statusCode === 404
  );
});

// ---------------------------------------------------------------------------
// IDOR tests
// ---------------------------------------------------------------------------

test("S2-10 integration: Company actor cannot update a different company (IDOR)", () => {
  const actor = companyActor("some-other-user-id");
  const comp = company(); // company_user_id = USER_COMPANY_1
  assert.throws(
    () => assertCanUpdateCompany(actor, comp),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 integration: Company actor can update their own company", () => {
  const actor = companyActor(USER_COMPANY_1);
  const comp = company();
  assert.doesNotThrow(() => assertCanUpdateCompany(actor, comp));
});

test("S2-10 integration: Student cannot access company update endpoint (IDOR + role block)", () => {
  const actor = studentActor();
  assert.throws(
    () => assertCanUpdateCompany(actor, company()),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// Privilege escalation tests
// ---------------------------------------------------------------------------

test("S2-10 integration: Recruiter with ALL permissions cannot suspend company (lifecycle blocked)", () => {
  const rec = recruiterActor(Object.values(RECRUITER_PERMISSIONS));
  assert.throws(
    () => assertCanManageLifecycle(rec, company(), COMPANY_MASTER_STATUS.SUSPENDED),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 integration: Recruiter with ALL permissions cannot archive company", () => {
  const rec = recruiterActor(Object.values(RECRUITER_PERMISSIONS));
  assert.throws(
    () => assertCanManageLifecycle(rec, company(), COMPANY_MASTER_STATUS.ARCHIVED),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 integration: TPO cannot perform Admin-only suspend (privilege escalation)", () => {
  const tpo = tpoActor();
  assert.throws(
    () => assertCanManageLifecycle(tpo, company(), COMPANY_MASTER_STATUS.SUSPENDED),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 integration: VIEWER recruiter cannot manage recruiters (privilege escalation)", () => {
  const viewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["VIEWER"];
  const rec = recruiterActor(viewerPerms);
  assert.throws(
    () => assertCanManageRecruiters(rec, company()),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 integration: INTERVIEWER recruiter cannot manage contacts (privilege escalation)", () => {
  const interviewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["INTERVIEWER"];
  const rec = recruiterActor(interviewerPerms);
  assert.throws(
    () => assertCanManageContacts(rec, company()),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// Archived company access control
// ---------------------------------------------------------------------------

test("S2-10 integration: Non-Admin cannot view archived company (returns 404)", () => {
  const tpo = tpoActor();
  const archivedComp = company({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.throws(
    () => assertCanViewCompany(tpo, archivedComp),
    (err) => err.statusCode === 404
  );
});

test("S2-10 integration: Non-Admin cannot manage contacts on archived company", () => {
  const tpo = tpoActor();
  const archivedComp = company({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.throws(
    () => assertCanManageContacts(tpo, archivedComp),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 integration: Company role cannot manage recruiters on archived company", () => {
  const actor = companyActor();
  const archivedComp = company({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.throws(
    () => assertCanManageRecruiters(actor, archivedComp),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 integration: Admin CAN manage contacts on archived company", () => {
  const admin = adminActor();
  const archivedComp = company({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.doesNotThrow(() => assertCanManageContacts(admin, archivedComp));
});

// ---------------------------------------------------------------------------
// Mass assignment protection
// ---------------------------------------------------------------------------

test("S2-10 integration: stripProtectedFields blocks institute_id from being overwritten", () => {
  const maliciousBody = {
    name: "Updated Corp",
    institute_id: INST_B, // attacker tries to reparent to their institute
    lifecycle_version: 100, // tries to forge version
    _id: "fake-id",
    __v: 0,
  };
  const sanitized = stripProtectedFields(maliciousBody);
  assert.ok(!Object.prototype.hasOwnProperty.call(sanitized, "institute_id"));
  assert.ok(!Object.prototype.hasOwnProperty.call(sanitized, "lifecycle_version"));
  assert.ok(!Object.prototype.hasOwnProperty.call(sanitized, "_id"));
  assert.ok(!Object.prototype.hasOwnProperty.call(sanitized, "__v"));
  assert.strictEqual(sanitized.name, "Updated Corp");
});

test("S2-10 integration: stripProtectedFields blocks Mongo operator injection ($set, $where)", () => {
  const maliciousBody = {
    $set: { role: "Admin" },
    $where: "sleep(5000)",
    name: "Safe Name",
  };
  const sanitized = stripProtectedFields(maliciousBody);
  assert.ok(!Object.prototype.hasOwnProperty.call(sanitized, "$set"));
  assert.ok(!Object.prototype.hasOwnProperty.call(sanitized, "$where"));
  assert.strictEqual(sanitized.name, "Safe Name");
});

// ---------------------------------------------------------------------------
// Institute scope filter for search/listing
// ---------------------------------------------------------------------------

test("S2-10 integration: Admin gets null scope filter for company listing (sees all)", () => {
  assert.strictEqual(getCompanyInstituteScope(adminActor()), null);
});

test("S2-10 integration: TPO gets institute_id-scoped filter for company listing", () => {
  const tpo = tpoActor(INST_A);
  assert.strictEqual(getCompanyInstituteScope(tpo), INST_A);
});

test("S2-10 integration: Student without instituteId gets null scope", () => {
  assert.strictEqual(getCompanyInstituteScope(studentActor()), null);
});

// ---------------------------------------------------------------------------
// Permission matrix completeness
// ---------------------------------------------------------------------------

test("S2-10 integration: Every role in COMPANY_MASTER_ROLE_PERMISSIONS has valid permissions", () => {
  const validPerms = new Set(Object.values(COMPANY_MASTER_PERMISSIONS));
  for (const [role, perms] of Object.entries(COMPANY_MASTER_ROLE_PERMISSIONS)) {
    assert.ok(Array.isArray(perms), `Role ${role} must have array of permissions`);
    for (const perm of perms) {
      assert.ok(validPerms.has(perm), `Role ${role} has invalid permission: ${perm}`);
    }
  }
});

test("S2-10 integration: Every role in RECRUITER_ROLE_DEFAULT_PERMISSIONS has valid permissions", () => {
  const validPerms = new Set(Object.values(RECRUITER_PERMISSIONS));
  for (const [role, perms] of Object.entries(RECRUITER_ROLE_DEFAULT_PERMISSIONS)) {
    assert.ok(Array.isArray(perms), `Recruiter role ${role} must have array of permissions`);
    for (const perm of perms) {
      assert.ok(validPerms.has(perm), `Recruiter role ${role} has invalid permission: ${perm}`);
    }
  }
});

// ---------------------------------------------------------------------------
// Security: no college_id in companyPolicy output
// ---------------------------------------------------------------------------

test("S2-10 integration: getCompanyInstituteScope uses institute_id key (not college_id)", () => {
  // If the function was using collegeId, the company object below would
  // have returned INST_B (wrong). It must use institute_id.
  const tpo = { role: "TPO", instituteId: INST_A };
  const result = getCompanyInstituteScope(tpo);
  assert.strictEqual(result, INST_A);
  // Ensure no college_id reference slips through
  const fnSource = getCompanyInstituteScope.toString();
  assert.ok(!/college_?id/i.test(fnSource), "getCompanyInstituteScope must not reference college_id");
});

test("S2-10 integration: assertInstituteScope checks institute_id (not college_id)", () => {
  const fnSource = assertInstituteScope.toString();
  assert.ok(!/college_?id/i.test(fnSource), "assertInstituteScope must not reference college_id");
});
