/**
 * S3-04 — Review Status
 * Unit tests for REVIEW state consolidation, transition matrix,
 * editing lock during REVIEW, mass assignment protection, and migration 012.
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
  resolveEffectiveLifecycleStatus,
  sanitizeJobUpdatePayload,
} from "../src/modules/job/jobLifecycle.service.js";
import { normalizeLegacyReviewState } from "../src/migrations/012_job_review_canonicalization.js";

test("S3-04 state consolidation: REVIEW is canonical and maps legacy PENDING_APPROVAL", () => {
  assert.equal(JOB_LIFECYCLE_STATUS.REVIEW, "REVIEW");
  assert.equal("PENDING_APPROVAL" in JOB_LIFECYCLE_STATUS, false);
  assert.equal(
    resolveEffectiveLifecycleStatus({ lifecycle_status: "PENDING_APPROVAL" }),
    JOB_LIFECYCLE_STATUS.REVIEW,
  );
  assert.deepEqual(normalizeLegacyReviewState({ lifecycle_status: "PENDING_APPROVAL" }), {
    lifecycle_status: "REVIEW",
  });
  assert.deepEqual(normalizeLegacyReviewState({ lifecycle_status: "REVIEW" }), {});
});

test("S3-04 transitions: REVIEW allows APPROVED/DRAFT/CANCELLED and blocks direct PUBLISHED/CLOSED", () => {
  const allowed = JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.REVIEW];
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.APPROVED));
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.DRAFT));
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.CANCELLED));
  assert.equal(allowed.includes(JOB_LIFECYCLE_STATUS.PUBLISHED), false);
  assert.equal(allowed.includes(JOB_LIFECYCLE_STATUS.CLOSED), false);
});

test("S3-04 editing & applications: blocks creator editing and student applications during REVIEW", () => {
  assert.throws(
    () =>
      assertCanEditJobInState(
        { lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW },
        { role: "Company", userId: "c1" },
        { job_desc: "Attempted silent edit during review" },
      ),
    (err) => err.statusCode === 409,
  );

  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW,
      application_deadline: new Date(Date.now() + 86400_000),
    }),
    false,
  );
});

test("S3-04 mass assignment & action policy: blocks review field tampering and enforces reviewer roles", () => {
  const sanitized = sanitizeJobUpdatePayload({
    job_desc: "Safe desc",
    assigned_reviewer_id: "spoofed_id",
    review_decision: "APPROVED",
    internal_review_notes: "leaked",
    change_request_reason: "forged",
    review_history: [],
  });

  assert.equal("assigned_reviewer_id" in sanitized, false);
  assert.equal("review_decision" in sanitized, false);
  assert.equal("internal_review_notes" in sanitized, false);
  assert.equal("change_request_reason" in sanitized, false);
  assert.equal("review_history" in sanitized, false);

  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES].requiresReason, true);
  assert.equal(
    JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES].allowedRoles.includes("Company"),
    false,
  );
});
