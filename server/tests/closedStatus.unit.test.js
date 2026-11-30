/**
 * S3-07 — Closed Status
 * Unit tests for CLOSED transitions, distinction from EXPIRED/CANCELLED/ARCHIVED,
 * closure reason taxonomy, application blocking, and mass assignment protection.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  JOB_CLOSURE_REASONS,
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

test("S3-07 transitions: PUBLISHED/PAUSED/EXPIRED -> CLOSED -> ARCHIVED; DRAFT/REVIEW/APPROVED/ARCHIVED -> CLOSED blocked", () => {
  assert.ok(JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.PUBLISHED].includes(JOB_LIFECYCLE_STATUS.CLOSED));
  assert.ok(JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.PAUSED].includes(JOB_LIFECYCLE_STATUS.CLOSED));
  assert.ok(JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.EXPIRED].includes(JOB_LIFECYCLE_STATUS.CLOSED));
  assert.deepEqual(JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.CLOSED], [JOB_LIFECYCLE_STATUS.ARCHIVED]);

  for (const state of [
    JOB_LIFECYCLE_STATUS.DRAFT,
    JOB_LIFECYCLE_STATUS.REVIEW,
    JOB_LIFECYCLE_STATUS.APPROVED,
    JOB_LIFECYCLE_STATUS.ARCHIVED,
  ]) {
    assert.equal(
      JOB_LIFECYCLE_TRANSITIONS[state].includes(JOB_LIFECYCLE_STATUS.CLOSED),
      false,
      `${state} must NOT transition directly to CLOSED`,
    );
  }
});

test("S3-07 distinct states: CLOSED, EXPIRED, CANCELLED, ARCHIVED remain distinct", () => {
  const states = new Set([
    JOB_LIFECYCLE_STATUS.CLOSED,
    JOB_LIFECYCLE_STATUS.EXPIRED,
    JOB_LIFECYCLE_STATUS.CANCELLED,
    JOB_LIFECYCLE_STATUS.ARCHIVED,
  ]);
  assert.equal(states.size, 4);
  assert.ok(JOB_CLOSURE_REASONS.POSITION_FILLED);
  assert.ok(JOB_CLOSURE_REASONS.HIRING_COMPLETED);
  assert.ok(JOB_CLOSURE_REASONS.ADMINISTRATIVE_ACTION);
});

test("S3-07 applications & editing: CLOSED blocks new applications and non-Admin edits", () => {
  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED,
      application_deadline: new Date(Date.now() + 86400_000),
    }),
    false,
  );

  assert.throws(
    () =>
      assertCanEditJobInState(
        { lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED },
        { role: "Company", userId: "c1" },
        { job_desc: "Attempted edit after closure" },
      ),
    (err) => err.statusCode === 409,
  );
});

test("S3-07 mass assignment & permissions: blocks closed_at/closed_by/closure_reason tampering and blocks Student close", () => {
  const sanitized = sanitizeJobUpdatePayload({
    job_desc: "Safe desc",
    closed_at: new Date().toISOString(),
    closed_by: "spoof_user",
    closure_reason: "forged",
    closure_reason_code: "OTHER",
    lifecycle_status: "CLOSED",
  });
  assert.equal("closed_at" in sanitized, false);
  assert.equal("closed_by" in sanitized, false);
  assert.equal("closure_reason" in sanitized, false);
  assert.equal("closure_reason_code" in sanitized, false);
  assert.equal("lifecycle_status" in sanitized, false);

  const closePolicy = JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.CLOSE];
  assert.equal(closePolicy.requiresReason, true);
  assert.equal(closePolicy.allowedRoles.includes("Student"), false);
});
