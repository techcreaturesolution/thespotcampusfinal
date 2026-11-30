/**
 * S3-06 — Published Status
 * Unit tests for approval-gate enforcement before PUBLISHED, pause/resume transitions,
 * idempotent publish policy, mass assignment protection, and deadline checks.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  JOB_LIFECYCLE_TRANSITIONS,
  RECRUITER_PERMISSIONS,
} from "../src/utils/constants.js";
import {
  assertCanEditJobInState,
  isJobAcceptingApplications,
  JOB_ACTION_POLICY,
  sanitizeJobUpdatePayload,
} from "../src/modules/job/jobLifecycle.service.js";

test("S3-06 approval gate: only APPROVED and PAUSED can transition to PUBLISHED", () => {
  assert.ok(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.APPROVED].includes(
      JOB_LIFECYCLE_STATUS.PUBLISHED,
    ),
  );
  assert.ok(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.PAUSED].includes(
      JOB_LIFECYCLE_STATUS.PUBLISHED,
    ),
  );

  for (const blockedState of [
    JOB_LIFECYCLE_STATUS.DRAFT,
    JOB_LIFECYCLE_STATUS.REVIEW,
    JOB_LIFECYCLE_STATUS.CLOSED,
    JOB_LIFECYCLE_STATUS.EXPIRED,
    JOB_LIFECYCLE_STATUS.CANCELLED,
    JOB_LIFECYCLE_STATUS.ARCHIVED,
  ]) {
    assert.equal(
      JOB_LIFECYCLE_TRANSITIONS[blockedState].includes(JOB_LIFECYCLE_STATUS.PUBLISHED),
      false,
      `${blockedState} must NOT transition directly to PUBLISHED`,
    );
  }
});

test("S3-06 policy: PUBLISH requires PUBLISH_JOBS permission, blocks Student/TPO, and is idempotent", () => {
  const pubPolicy = JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.PUBLISH];
  assert.equal(pubPolicy.idempotent, true);
  assert.equal(pubPolicy.recruiterPermission, RECRUITER_PERMISSIONS.PUBLISH_JOBS);
  assert.equal(pubPolicy.allowedRoles.includes("Student"), false);
  assert.equal(pubPolicy.allowedRoles.includes("TPO"), false);
  assert.ok(pubPolicy.allowedRoles.includes("Admin"));
  assert.ok(pubPolicy.allowedRoles.includes("Company"));
  assert.ok(pubPolicy.allowedRoles.includes("Recruiter"));
});

test("S3-06 applications & deadline: PUBLISHED accepts applications only before deadline", () => {
  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
      application_deadline: new Date(Date.now() + 86400_000),
    }),
    true,
  );
  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
      application_deadline: new Date(Date.now() - 1000),
    }),
    false,
  );
});

test("S3-06 mass assignment & critical edit lock: blocks published_at/by tampering and post-publish critical edits", () => {
  const sanitized = sanitizeJobUpdatePayload({
    job_skills: "Node.js",
    published_at: new Date().toISOString(),
    published_by: "spoofed_user",
    lifecycle_status: "PUBLISHED",
  });
  assert.equal("published_at" in sanitized, false);
  assert.equal("published_by" in sanitized, false);
  assert.equal("lifecycle_status" in sanitized, false);

  assert.throws(
    () =>
      assertCanEditJobInState(
        { lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED, job_desc: "Original desc" },
        { role: "Company", userId: "c1" },
        { job_desc: "Changed desc without pause" },
      ),
    (err) => err.statusCode === 409,
  );
});
