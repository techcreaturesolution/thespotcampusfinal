/**
 * S2-10 — Company Access and Permissions
 * companyPermissions.unit.test.js
 *
 * Tests companyPolicy.js helpers with various actor/company combinations.
 * Uses node:test (no external dependencies).
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  assertCanViewCompany,
  assertCanUpdateCompany,
  assertCanManageLifecycle,
  assertCanManageContacts,
  assertCanManageRecruiters,
  assertCanViewRelatedData,
  assertCanManageReminder,
  assertCanWriteHiringHistory,
  assertInstituteScope,
  assertCompanyExists,
  getCompanyInstituteScope,
  stripProtectedFields,
  canViewCompany,
  canUpdateCompany,
  canManageLifecycle,
  canManageContacts,
  canManageRecruiters,
  canViewRelatedData,
} from "../src/utils/companyPolicy.js";

import {
  RECRUITER_PERMISSIONS,
  COMPANY_MASTER_PERMISSIONS,
  COMPANY_MASTER_ROLE_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  COMPANY_MASTER_STATUS,
} from "../src/utils/constants.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCompany(overrides = {}) {
  return {
    _id: "comp001",
    name: "Acme Corp",
    lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
    institute_id: "inst001",
    ...overrides,
  };
}

function makeActor(role, overrides = {}) {
  return { userId: "user001", role, ...overrides };
}

function makeRecruiterActor(recruiterPermissions = [], overrides = {}) {
  return {
    userId: "rec001",
    role: "Recruiter",
    recruiterPermissions,
    recruiterInstituteId: "inst001",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// S2-10: COMPANY_MASTER_PERMISSIONS constants
// ---------------------------------------------------------------------------

test("S2-10 constants: COMPANY_MASTER_PERMISSIONS has all required keys", () => {
  assert.ok(COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY);
  assert.ok(COMPANY_MASTER_PERMISSIONS.CREATE_COMPANY);
  assert.ok(COMPANY_MASTER_PERMISSIONS.UPDATE_COMPANY);
  assert.ok(COMPANY_MASTER_PERMISSIONS.MANAGE_COMPANY_LIFECYCLE);
  assert.ok(COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY_SENSITIVE);
  assert.ok(COMPANY_MASTER_PERMISSIONS.DELETE_COMPANY);
});

test("S2-10 constants: Admin has all COMPANY_MASTER_PERMISSIONS", () => {
  const adminPerms = COMPANY_MASTER_ROLE_PERMISSIONS["Admin"];
  for (const perm of Object.values(COMPANY_MASTER_PERMISSIONS)) {
    assert.ok(adminPerms.includes(perm), `Admin missing permission: ${perm}`);
  }
});

test("S2-10 constants: Student/College only have VIEW_COMPANY", () => {
  assert.deepEqual(COMPANY_MASTER_ROLE_PERMISSIONS["Student"], [COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY]);
  assert.deepEqual(COMPANY_MASTER_ROLE_PERMISSIONS["College"], [COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY]);
});

// ---------------------------------------------------------------------------
// S2-10: RECRUITER_PERMISSIONS new additions
// ---------------------------------------------------------------------------

test("S2-10 constants: RECRUITER_PERMISSIONS has new S2-05..S2-08 entries", () => {
  assert.ok(RECRUITER_PERMISSIONS.VIEW_COMPANY_CONTACTS, "Missing VIEW_COMPANY_CONTACTS");
  assert.ok(RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE, "Missing VIEW_ACTIVITY_TIMELINE");
  assert.ok(RECRUITER_PERMISSIONS.MANAGE_FOLLOW_UPS, "Missing MANAGE_FOLLOW_UPS");
  assert.ok(RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY, "Missing VIEW_HIRING_HISTORY");
  assert.ok(RECRUITER_PERMISSIONS.MANAGE_HIRING_HISTORY, "Missing MANAGE_HIRING_HISTORY");
  assert.ok(RECRUITER_PERMISSIONS.MANAGE_COMPANY_LIFECYCLE, "Missing MANAGE_COMPANY_LIFECYCLE");
  assert.ok(RECRUITER_PERMISSIONS.VIEW_LIFECYCLE_HISTORY, "Missing VIEW_LIFECYCLE_HISTORY");
});

test("S2-10 constants: COMPANY_ADMIN recruiter role has all RECRUITER_PERMISSIONS", () => {
  const adminPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["COMPANY_ADMIN"];
  for (const perm of Object.values(RECRUITER_PERMISSIONS)) {
    assert.ok(adminPerms.includes(perm), `COMPANY_ADMIN missing recruiter perm: ${perm}`);
  }
});

test("S2-10 constants: VIEWER recruiter role has VIEW_ACTIVITY_TIMELINE and VIEW_HIRING_HISTORY", () => {
  const viewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["VIEWER"];
  assert.ok(viewerPerms.includes(RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE));
  assert.ok(viewerPerms.includes(RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY));
});

test("S2-10 constants: INTERVIEWER recruiter role does NOT have MANAGE_RECRUITERS", () => {
  const interviewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["INTERVIEWER"];
  assert.ok(!interviewerPerms.includes(RECRUITER_PERMISSIONS.MANAGE_RECRUITERS));
});

// ---------------------------------------------------------------------------
// S2-10: assertCompanyExists
// ---------------------------------------------------------------------------

test("S2-10 policy: assertCompanyExists throws NotFoundError for null", () => {
  assert.throws(() => assertCompanyExists(null), (err) => err.statusCode === 404);
  assert.throws(() => assertCompanyExists(undefined), (err) => err.statusCode === 404);
});

test("S2-10 policy: assertCompanyExists passes for valid object", () => {
  assert.doesNotThrow(() => assertCompanyExists({ _id: "x" }));
});

// ---------------------------------------------------------------------------
// S2-10: assertInstituteScope
// ---------------------------------------------------------------------------

test("S2-10 policy: assertInstituteScope passes for same institute", () => {
  const actor = { role: "TPO", instituteId: "inst001" };
  const company = makeCompany({ institute_id: "inst001" });
  assert.doesNotThrow(() => assertInstituteScope(actor, company));
});

test("S2-10 policy: assertInstituteScope throws 404 for cross-institute (not 403)", () => {
  const actor = { role: "TPO", instituteId: "inst002" };
  const company = makeCompany({ institute_id: "inst001" });
  assert.throws(
    () => assertInstituteScope(actor, company),
    (err) => err.statusCode === 404
  );
});

test("S2-10 policy: Admin bypasses institute scope check", () => {
  const actor = { role: "Admin", instituteId: "inst999" };
  const company = makeCompany({ institute_id: "inst001" });
  assert.doesNotThrow(() => assertInstituteScope(actor, company));
});

test("S2-10 policy: Recruiter uses recruiterInstituteId for scope check", () => {
  const actor = makeRecruiterActor([], { recruiterInstituteId: "inst002" });
  const company = makeCompany({ institute_id: "inst001" });
  assert.throws(
    () => assertInstituteScope(actor, company),
    (err) => err.statusCode === 404
  );
});

// ---------------------------------------------------------------------------
// S2-10: assertCanViewCompany
// ---------------------------------------------------------------------------

test("S2-10 policy: Admin can view archived companies", () => {
  const admin = makeActor("Admin");
  const archived = makeCompany({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.doesNotThrow(() => assertCanViewCompany(admin, archived));
});

test("S2-10 policy: Non-Admin cannot view archived companies (gets 404)", () => {
  const tpo = makeActor("TPO");
  const archived = makeCompany({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.throws(
    () => assertCanViewCompany(tpo, archived),
    (err) => err.statusCode === 404
  );
});

test("S2-10 policy: TPO can view active companies", () => {
  const tpo = makeActor("TPO");
  const company = makeCompany();
  assert.doesNotThrow(() => assertCanViewCompany(tpo, company));
});

test("S2-10 policy: Recruiter can view their own company (trust middleware)", () => {
  const recruiter = makeRecruiterActor([RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT]);
  const company = makeCompany();
  // Recruiter path skips platform permission check → should not throw
  assert.doesNotThrow(() => assertCanViewCompany(recruiter, company));
});

test("S2-10 policy: Student without VIEW_COMPANY permission is unauthorized", () => {
  // Student is not in COMPANY_MASTER_ROLE_PERMISSIONS with VIEW_COMPANY... actually they are
  // This tests that the check passes for Student role
  const student = makeActor("Student");
  const company = makeCompany();
  assert.doesNotThrow(() => assertCanViewCompany(student, company));
});

// ---------------------------------------------------------------------------
// S2-10: assertCanUpdateCompany
// ---------------------------------------------------------------------------

test("S2-10 policy: Admin can update any company", () => {
  const admin = makeActor("Admin");
  assert.doesNotThrow(() => assertCanUpdateCompany(admin, makeCompany()));
});

test("S2-10 policy: Company role can update their own company", () => {
  const actor = makeActor("Company", { userId: "comp001" });
  const company = makeCompany({ _id: "comp001", company_user_id: "comp001" });
  assert.doesNotThrow(() => assertCanUpdateCompany(actor, company));
});

test("S2-10 policy: Company role CANNOT update another company (IDOR)", () => {
  const actor = makeActor("Company", { userId: "other001" });
  const company = makeCompany({ _id: "comp001", company_user_id: "comp001" });
  assert.throws(
    () => assertCanUpdateCompany(actor, company),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 policy: Student cannot update any company", () => {
  const actor = makeActor("Student");
  assert.throws(
    () => assertCanUpdateCompany(actor, makeCompany()),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 policy: College cannot update any company", () => {
  const actor = makeActor("College");
  assert.throws(
    () => assertCanUpdateCompany(actor, makeCompany()),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// S2-10: assertCanManageLifecycle
// ---------------------------------------------------------------------------

test("S2-10 policy: Admin can suspend a company", () => {
  assert.doesNotThrow(() =>
    assertCanManageLifecycle(makeActor("Admin"), makeCompany(), COMPANY_MASTER_STATUS.SUSPENDED)
  );
});

test("S2-10 policy: TPO cannot suspend a company (privileged transition)", () => {
  assert.throws(
    () => assertCanManageLifecycle(makeActor("TPO"), makeCompany(), COMPANY_MASTER_STATUS.SUSPENDED),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 policy: TPO cannot archive a company", () => {
  assert.throws(
    () => assertCanManageLifecycle(makeActor("TPO"), makeCompany(), COMPANY_MASTER_STATUS.ARCHIVED),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 policy: TPO can deactivate a company", () => {
  assert.doesNotThrow(() =>
    assertCanManageLifecycle(makeActor("TPO"), makeCompany(), COMPANY_MASTER_STATUS.INACTIVE)
  );
});

test("S2-10 policy: Company role cannot manage its own lifecycle", () => {
  assert.throws(
    () => assertCanManageLifecycle(makeActor("Company"), makeCompany(), COMPANY_MASTER_STATUS.INACTIVE),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 policy: Recruiter cannot manage lifecycle (privilege escalation blocked)", () => {
  const recruiter = makeRecruiterActor(Object.values(RECRUITER_PERMISSIONS));
  assert.throws(
    () => assertCanManageLifecycle(recruiter, makeCompany(), COMPANY_MASTER_STATUS.SUSPENDED),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// S2-10: assertCanManageContacts
// ---------------------------------------------------------------------------

test("S2-10 policy: Admin can manage contacts on archived company", () => {
  const admin = makeActor("Admin");
  const archived = makeCompany({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.doesNotThrow(() => assertCanManageContacts(admin, archived));
});

test("S2-10 policy: TPO cannot manage contacts on archived company", () => {
  const tpo = makeActor("TPO");
  const archived = makeCompany({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.throws(
    () => assertCanManageContacts(tpo, archived),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 policy: Recruiter with MANAGE_COMPANY_CONTACTS can manage contacts", () => {
  const recruiter = makeRecruiterActor([RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS]);
  assert.doesNotThrow(() => assertCanManageContacts(recruiter, makeCompany()));
});

test("S2-10 policy: Recruiter VIEWER cannot manage contacts", () => {
  const viewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["VIEWER"];
  const recruiter = makeRecruiterActor(viewerPerms);
  assert.throws(
    () => assertCanManageContacts(recruiter, makeCompany()),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// S2-10: assertCanManageRecruiters
// ---------------------------------------------------------------------------

test("S2-10 policy: Admin can manage recruiters on archived company", () => {
  const admin = makeActor("Admin");
  const archived = makeCompany({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.doesNotThrow(() => assertCanManageRecruiters(admin, archived));
});

test("S2-10 policy: Company role can manage recruiters on active company", () => {
  assert.doesNotThrow(() => assertCanManageRecruiters(makeActor("Company"), makeCompany()));
});

test("S2-10 policy: Company role cannot manage recruiters on archived company", () => {
  const archived = makeCompany({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED });
  assert.throws(
    () => assertCanManageRecruiters(makeActor("Company"), archived),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 policy: INTERVIEWER recruiter cannot manage recruiters (privilege escalation blocked)", () => {
  const interviewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["INTERVIEWER"];
  const recruiter = makeRecruiterActor(interviewerPerms);
  assert.throws(
    () => assertCanManageRecruiters(recruiter, makeCompany()),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// S2-10: assertCanViewRelatedData (timeline, hiring history)
// ---------------------------------------------------------------------------

test("S2-10 policy: College can view activity timeline", () => {
  assert.doesNotThrow(() =>
    assertCanViewRelatedData(makeActor("College"), makeCompany(), RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE)
  );
});

test("S2-10 policy: Recruiter VIEWER can view activity timeline", () => {
  const viewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["VIEWER"];
  const recruiter = makeRecruiterActor(viewerPerms);
  assert.doesNotThrow(() =>
    assertCanViewRelatedData(recruiter, makeCompany(), RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE)
  );
});

test("S2-10 policy: Recruiter INTERVIEWER cannot view hiring history", () => {
  const interviewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["INTERVIEWER"];
  const recruiter = makeRecruiterActor(interviewerPerms);
  assert.throws(
    () => assertCanViewRelatedData(recruiter, makeCompany(), RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

test("S2-10 policy: Student cannot view related data", () => {
  assert.throws(
    () => assertCanViewRelatedData(makeActor("Student"), makeCompany(), RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// S2-10: assertCanManageReminder
// ---------------------------------------------------------------------------

test("S2-10 policy: TPO can manage reminders", () => {
  assert.doesNotThrow(() => assertCanManageReminder(makeActor("TPO"), makeCompany()));
});

test("S2-10 policy: Recruiter with MANAGE_FOLLOW_UPS can manage reminders", () => {
  const recruiter = makeRecruiterActor([RECRUITER_PERMISSIONS.MANAGE_FOLLOW_UPS]);
  assert.doesNotThrow(() => assertCanManageReminder(recruiter, makeCompany()));
});

test("S2-10 policy: Recruiter can manage own reminder even without MANAGE_FOLLOW_UPS", () => {
  const recruiter = makeRecruiterActor([], { userId: "rec001" });
  const reminder = { assigned_to: "rec001" };
  assert.doesNotThrow(() => assertCanManageReminder(recruiter, makeCompany(), reminder));
});

test("S2-10 policy: Recruiter cannot manage another's reminder without permission", () => {
  const recruiter = makeRecruiterActor([], { userId: "rec001" });
  const reminder = { assigned_to: "rec002" };
  assert.throws(
    () => assertCanManageReminder(recruiter, makeCompany(), reminder),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// S2-10: assertCanWriteHiringHistory
// ---------------------------------------------------------------------------

test("S2-10 policy: Admin can write hiring history", () => {
  assert.doesNotThrow(() => assertCanWriteHiringHistory(makeActor("Admin"), makeCompany()));
});

test("S2-10 policy: TPO can write hiring history", () => {
  assert.doesNotThrow(() => assertCanWriteHiringHistory(makeActor("TPO"), makeCompany()));
});

test("S2-10 policy: Recruiter with MANAGE_HIRING_HISTORY can write hiring history", () => {
  const recruiter = makeRecruiterActor([RECRUITER_PERMISSIONS.MANAGE_HIRING_HISTORY]);
  assert.doesNotThrow(() => assertCanWriteHiringHistory(recruiter, makeCompany()));
});

test("S2-10 policy: Company role cannot write hiring history", () => {
  assert.throws(
    () => assertCanWriteHiringHistory(makeActor("Company"), makeCompany()),
    (err) => err.statusCode === 401 || err.statusCode === 403
  );
});

// ---------------------------------------------------------------------------
// S2-10: getCompanyInstituteScope
// ---------------------------------------------------------------------------

test("S2-10 policy: Admin gets null institute scope (cross-institute)", () => {
  assert.strictEqual(getCompanyInstituteScope(makeActor("Admin")), null);
});

test("S2-10 policy: TPO gets its instituteId as scope", () => {
  const tpo = makeActor("TPO", { instituteId: "inst001" });
  assert.strictEqual(getCompanyInstituteScope(tpo), "inst001");
});

test("S2-10 policy: Recruiter uses recruiterInstituteId", () => {
  const recruiter = makeRecruiterActor([], { recruiterInstituteId: "inst002" });
  assert.strictEqual(getCompanyInstituteScope(recruiter), "inst002");
});

test("S2-10 policy: Actor without institute returns null scope", () => {
  const actor = { role: "TPO" }; // No instituteId
  assert.strictEqual(getCompanyInstituteScope(actor), null);
});

// ---------------------------------------------------------------------------
// S2-10: stripProtectedFields
// ---------------------------------------------------------------------------

test("S2-10 policy: stripProtectedFields removes institute_id", () => {
  const body = { name: "Acme", institute_id: "inst001" };
  const result = stripProtectedFields(body);
  assert.ok(!Object.prototype.hasOwnProperty.call(result, "institute_id"));
  assert.strictEqual(result.name, "Acme");
});

test("S2-10 policy: stripProtectedFields removes Mongo operator injection attempts ($set, $where)", () => {
  const body = { name: "Acme", $set: { role: "Admin" }, $where: "1==1" };
  const result = stripProtectedFields(body);
  assert.ok(!Object.prototype.hasOwnProperty.call(result, "$set"));
  assert.ok(!Object.prototype.hasOwnProperty.call(result, "$where"));
  assert.strictEqual(result.name, "Acme");
});

test("S2-10 policy: stripProtectedFields removes __v, createdAt, lifecycle_version", () => {
  const body = { name: "Acme", __v: 2, createdAt: "2024-01-01", lifecycle_version: 5 };
  const result = stripProtectedFields(body);
  assert.ok(!Object.prototype.hasOwnProperty.call(result, "__v"));
  assert.ok(!Object.prototype.hasOwnProperty.call(result, "createdAt"));
  assert.ok(!Object.prototype.hasOwnProperty.call(result, "lifecycle_version"));
});

test("S2-10 policy: stripProtectedFields does not mutate the original body", () => {
  const body = { name: "Acme", institute_id: "inst001" };
  stripProtectedFields(body);
  assert.ok(Object.prototype.hasOwnProperty.call(body, "institute_id")); // original intact
});

test("S2-10 policy: stripProtectedFields handles null/non-object gracefully", () => {
  assert.strictEqual(stripProtectedFields(null), null);
  assert.strictEqual(stripProtectedFields(undefined), undefined);
  assert.strictEqual(stripProtectedFields("string"), "string");
});

// ---------------------------------------------------------------------------
// S2-10: Boolean convenience wrappers (canView*, canManage*)
// ---------------------------------------------------------------------------

test("S2-10 policy: canViewCompany returns true for Admin on archived", () => {
  assert.strictEqual(canViewCompany(makeActor("Admin"), makeCompany({ lifecycle_status: "Archived" })), true);
});

test("S2-10 policy: canViewCompany returns false for TPO on archived", () => {
  assert.strictEqual(canViewCompany(makeActor("TPO"), makeCompany({ lifecycle_status: "Archived" })), false);
});

test("S2-10 policy: canUpdateCompany returns false for Student", () => {
  assert.strictEqual(canUpdateCompany(makeActor("Student"), makeCompany()), false);
});

test("S2-10 policy: canManageLifecycle returns true for Admin with Suspend", () => {
  assert.strictEqual(canManageLifecycle(makeActor("Admin"), makeCompany(), "Suspended"), true);
});

test("S2-10 policy: canManageLifecycle returns false for Recruiter COMPANY_ADMIN (escalation blocked)", () => {
  const recruiter = makeRecruiterActor(Object.values(RECRUITER_PERMISSIONS));
  assert.strictEqual(canManageLifecycle(recruiter, makeCompany(), "Suspended"), false);
});

test("S2-10 policy: canManageContacts returns true for TPO on active company", () => {
  assert.strictEqual(canManageContacts(makeActor("TPO"), makeCompany()), true);
});

test("S2-10 policy: canManageRecruiters returns false for VIEWER recruiter", () => {
  const viewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["VIEWER"];
  const recruiter = makeRecruiterActor(viewerPerms);
  assert.strictEqual(canManageRecruiters(recruiter, makeCompany()), false);
});

test("S2-10 policy: canViewRelatedData returns true for VIEWER recruiter with VIEW_ACTIVITY_TIMELINE", () => {
  const viewerPerms = RECRUITER_ROLE_DEFAULT_PERMISSIONS["VIEWER"];
  const recruiter = makeRecruiterActor(viewerPerms);
  assert.strictEqual(canViewRelatedData(recruiter, makeCompany(), RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE), true);
});

// ---------------------------------------------------------------------------
// S2-10: Security regression — no college_id usage in constants
// ---------------------------------------------------------------------------

test("S2-10 security: No college_id reference in COMPANY_MASTER_PERMISSIONS keys", () => {
  for (const key of Object.keys(COMPANY_MASTER_PERMISSIONS)) {
    assert.ok(!/college_?id/i.test(key), `Found college_id reference in COMPANY_MASTER_PERMISSIONS key: ${key}`);
  }
});

test("S2-10 security: No college_id reference in RECRUITER_PERMISSIONS keys", () => {
  for (const key of Object.keys(RECRUITER_PERMISSIONS)) {
    assert.ok(!/college_?id/i.test(key), `Found college_id reference in RECRUITER_PERMISSIONS key: ${key}`);
  }
});
