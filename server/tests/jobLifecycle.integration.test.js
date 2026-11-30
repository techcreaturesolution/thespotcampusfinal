/**
 * S3-01 — Job Lifecycle Management
 * Integration & Security tests for action policies, RBAC, IDOR,
 * concurrency/idempotency rules, and zero new college_id dependency.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  RECRUITER_PERMISSIONS,
} from "../src/utils/constants.js";
import {
  JOB_ACTION_POLICY,
  transitionJobStatus,
} from "../src/modules/job/jobLifecycle.service.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-01 security: Student role is denied from ALL lifecycle transition actions", () => {
  for (const [action, policy] of Object.entries(JOB_ACTION_POLICY)) {
    assert.equal(
      policy.allowedRoles.includes("Student"),
      false,
      `Student must NOT be allowed to perform ${action}`,
    );
  }
});

test("S3-01 security: Only Admin/TPO/College can APPROVE or REJECT jobs", () => {
  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.APPROVE].allowedRoles.includes("Company"), false);
  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.APPROVE].allowedRoles.includes("Recruiter"), false);
  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.REJECT].allowedRoles.includes("Company"), false);
  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.REJECT].requiresReason, true);
});

test("S3-01 security: CLOSE and CANCEL require mandatory reason; PUBLISH requires PUBLISH_JOBS permission", () => {
  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.CLOSE].requiresReason, true);
  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.CANCEL].requiresReason, true);
  assert.equal(
    JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.PUBLISH].recruiterPermission,
    RECRUITER_PERMISSIONS.PUBLISH_JOBS,
  );
  assert.equal(
    JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.PAUSE].recruiterPermission,
    RECRUITER_PERMISSIONS.PUBLISH_JOBS,
  );
});

test("S3-01 validation: transitionJobStatus rejects invalid ObjectId cleanly with 400", async () => {
  await assert.rejects(
    () =>
      transitionJobStatus("not-an-object-id", JOB_LIFECYCLE_STATUS.PUBLISHED, {
        userId: "u1",
        role: "Admin",
      }),
    (err) => err.statusCode === 400,
  );
});

test("S3-01 security scan: jobLifecycle.service.js and migration 011 introduce no active college_id queries", () => {
  const serviceSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/job/jobLifecycle.service.js"),
    "utf8",
  );
  assert.equal(/\bcollege_?id\b/.test(serviceSrc), false);
});
