/**
 * S3-05 — Approved Status
 * Unit tests for APPROVED state transitions, critical-field editing locks,
 * non-public/non-applyable guarantees, and mass assignment protection.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  JOB_LIFECYCLE_TRANSITIONS,
} from "../src/utils/constants.js";
import {
  assertCanEditJobInState,
  isJobAcceptingApplications,
  JOB_ACTION_POLICY,
  sanitizeJobUpdatePayload,
} from "../src/modules/job/jobLifecycle.service.js";

test("S3-05 transitions: APPROVED only allows PUBLISHED/DRAFT/CANCELLED and blocks REVIEW/CLOSED/EXPIRED", () => {
  const allowed = JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.APPROVED];
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.PUBLISHED));
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.DRAFT));
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.CANCELLED));
  assert.equal(allowed.includes(JOB_LIFECYCLE_STATUS.REVIEW), false);
  assert.equal(allowed.includes(JOB_LIFECYCLE_STATUS.CLOSED), false);
  assert.equal(allowed.includes(JOB_LIFECYCLE_STATUS.EXPIRED), false);

  // DRAFT -> APPROVED bypass blocked
  assert.equal(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.DRAFT].includes(JOB_LIFECYCLE_STATUS.APPROVED),
    false,
  );
});

test("S3-05 applications: APPROVED does NOT accept student applications until PUBLISHED", () => {
  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.APPROVED,
      application_deadline: new Date(Date.now() + 86400_000),
    }),
    false,
  );
});

test("S3-05 editing lock: APPROVED blocks critical field changes by non-Admin", () => {
  assert.throws(
    () =>
      assertCanEditJobInState(
        { lifecycle_status: JOB_LIFECYCLE_STATUS.APPROVED, job_title: "Original Role" },
        { role: "Company", userId: "c1" },
        { job_title: "Altered Role" },
      ),
    (err) => err.statusCode === 409,
  );
});

test("S3-05 mass assignment & roles: blocks approved_at/approved_by tampering and restricts APPROVE", () => {
  const sanitized = sanitizeJobUpdatePayload({
    job_desc: "Safe desc",
    approved_by: "spoof_admin",
    approved_at: new Date().toISOString(),
    lifecycle_status: "APPROVED",
  });
  assert.equal("approved_by" in sanitized, false);
  assert.equal("approved_at" in sanitized, false);
  assert.equal("lifecycle_status" in sanitized, false);

  const approvePolicy = JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.APPROVE];
  assert.equal(approvePolicy.allowedRoles.includes("Student"), false);
  assert.equal(approvePolicy.allowedRoles.includes("Company"), false);
  assert.equal(approvePolicy.allowedRoles.includes("Recruiter"), false);
  assert.ok(approvePolicy.allowedRoles.includes("Admin"));
  assert.ok(approvePolicy.allowedRoles.includes("TPO"));
  assert.ok(approvePolicy.allowedRoles.includes("College"));
});
