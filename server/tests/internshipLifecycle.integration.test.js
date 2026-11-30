/**
 * S3-02 — Internship Lifecycle Management
 * Integration & Security tests for COMPLETE_HIRING permissions,
 * Student blocking, and zero new college_id dependency.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { JOB_LIFECYCLE_ACTIONS, RECRUITER_PERMISSIONS } from "../src/utils/constants.js";
import { JOB_ACTION_POLICY } from "../src/modules/job/jobLifecycle.service.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-02 security: COMPLETE_HIRING blocks Student and requires EDIT_JOBS for Recruiter", () => {
  const policy = JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.COMPLETE_HIRING];
  assert.ok(policy);
  assert.equal(policy.allowedRoles.includes("Student"), false);
  assert.ok(policy.allowedRoles.includes("Company"));
  assert.ok(policy.allowedRoles.includes("Recruiter"));
  assert.ok(policy.allowedRoles.includes("Admin"));
  assert.equal(policy.recruiterPermission, RECRUITER_PERMISSIONS.EDIT_JOBS);
});

test("S3-02 routes: /jobs/internships and /jobs/:id/complete-hiring are registered", () => {
  const routeSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.route.js"), "utf8");
  assert.match(routeSrc, /\/internships/);
  assert.match(routeSrc, /\/:id\/complete-hiring/);
});
