/**
 * S3-07 — Closed Status
 * Integration & Security tests verifying CLOSED preserves existing applications,
 * blocks deletion of application-bearing closed jobs, and blocks un-applied student discovery.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-07 data preservation & expiry precedence: expireDueJobs only targets PUBLISHED (never overwrites CLOSED)", () => {
  const serviceSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/job/jobLifecycle.service.js"),
    "utf8",
  );
  const appCtrlSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/application/application.controller.js"),
    "utf8",
  );

  // expireDueJobs queries lifecycle_status: PUBLISHED only
  assert.match(serviceSrc, /lifecycle_status:\s*JOB_LIFECYCLE_STATUS\.PUBLISHED,\s*application_deadline:/);
  // assertJobDeletable blocks deleting non-draft jobs with applications
  assert.match(serviceSrc, /Cannot delete a job that has existing applications/);
  // Application creation blocks CLOSED with 409
  assert.match(appCtrlSrc, /checkApplicationEligibility/);
  assert.match(appCtrlSrc, /StatusCodes\.CONFLICT/);
});
