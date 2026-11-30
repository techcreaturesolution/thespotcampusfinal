import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CLIENT_RECRUITER_PERMISSIONS,
  computeCompanyPermissions,
} from "../src/utils/companyPermissions.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-10 computeCompanyPermissions grants full lifecycle and edit control to Admin", () => {
  const archived = { _id: "c1", lifecycle_status: "Archived" };
  const perms = computeCompanyPermissions(archived, "Admin");
  assert.equal(perms.canView, true);
  assert.equal(perms.canEdit, true);
  assert.equal(perms.canManageLifecycle, true);
  assert.equal(perms.canSuspend, true);
  assert.equal(perms.canArchive, true);
  assert.equal(perms.canRestore, true);
  assert.equal(perms.isArchived, true);
});

test("S2-10 computeCompanyPermissions hides archived companies and blocks suspend/archive for TPO", () => {
  const active = { _id: "c1", lifecycle_status: "Active" };
  const archived = { _id: "c1", lifecycle_status: "Archived" };

  const activePerms = computeCompanyPermissions(active, "TPO");
  assert.equal(activePerms.canView, true);
  assert.equal(activePerms.canManageLifecycle, true);
  assert.equal(activePerms.canSuspend, false);
  assert.equal(activePerms.canArchive, false);
  assert.equal(activePerms.canManageContacts, true);
  assert.equal(activePerms.canManageFollowUps, true);

  const archivedPerms = computeCompanyPermissions(archived, "TPO");
  assert.equal(archivedPerms.canView, false);
  assert.equal(archivedPerms.canManageContacts, false);
});

test("S2-10 computeCompanyPermissions enforces recruiter sub-permissions cleanly", () => {
  const active = { _id: "c1", lifecycle_status: "Active" };
  const viewerPerms = computeCompanyPermissions(active, "Recruiter", [
    CLIENT_RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
    CLIENT_RECRUITER_PERMISSIONS.VIEW_ACTIVITY_TIMELINE,
    CLIENT_RECRUITER_PERMISSIONS.VIEW_HIRING_HISTORY,
  ]);
  assert.equal(viewerPerms.canView, true);
  assert.equal(viewerPerms.canEdit, false);
  assert.equal(viewerPerms.canManageRecruiters, false);
  assert.equal(viewerPerms.canManageContacts, false);
  assert.equal(viewerPerms.canViewTimeline, true);
  assert.equal(viewerPerms.canViewHiringHistory, true);
  assert.equal(viewerPerms.canManageLifecycle, false);
});

test("S2-10 useCompanyPermissions hook and utils contain zero college_id references", () => {
  const hookSrc = fs.readFileSync(path.join(ROOT, "src/hooks/useCompanyPermissions.js"), "utf8");
  const utilSrc = fs.readFileSync(path.join(ROOT, "src/utils/companyPermissions.js"), "utf8");
  assert.equal(/\bcollege_?id\b/i.test(hookSrc), false);
  assert.equal(/\bcollege_?id\b/i.test(utilSrc), false);
});
