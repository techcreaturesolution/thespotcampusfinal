/**
 * S3-10 — Job Approval Workflow
 * Unit tests for approval state transitions, material edit detection,
 * mass assignment protection, and reviewer role policies.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  JOB_LIFECYCLE_TRANSITIONS,
} from "../src/utils/constants.js";
import {
  hasMaterialApprovalFieldChanges,
  JOB_ACTION_POLICY,
  sanitizeJobUpdatePayload,
} from "../src/modules/job/jobLifecycle.service.js";

test("S3-10 material changes: detects material edits vs non-material edits on APPROVED jobs", () => {
  const existingJob = {
    job_title: "Backend Engineer",
    job_desc: "Build Node.js APIs",
    job_type: "Full-Time",
    job_work_mode: "Hybrid",
    job_salary: "12 LPA",
    openings_count: 5,
    application_deadline: new Date("2026-12-30T23:59:59.999Z"),
  };

  assert.equal(hasMaterialApprovalFieldChanges(existingJob, { job_title: "Senior Backend Engineer" }), true);
  assert.equal(hasMaterialApprovalFieldChanges(existingJob, { openings_count: 10 }), true);
  assert.equal(
    hasMaterialApprovalFieldChanges(existingJob, {
      application_deadline: new Date("2027-01-15T23:59:59.999Z"),
    }),
    true,
  );
  assert.equal(
    hasMaterialApprovalFieldChanges(existingJob, {
      job_title: "Backend Engineer",
      custom_note: "Minor formatting note",
    }),
    false,
  );
});

test("S3-10 mass assignment: blocks institute_id, reviewed_version, approval & review metadata", () => {
  const cleaned = sanitizeJobUpdatePayload({
    job_title: "Updated Title",
    institute_id: "507f1f77bcf86cd799439099",
    reviewed_version: 99,
    approved_by: "attacker",
    approved_at: "2026-01-01",
    lifecycle_status: "APPROVED",
    review_decision: "APPROVED",
    $set: { lifecycle_status: "PUBLISHED" },
  });

  assert.equal(cleaned.job_title, "Updated Title");
  assert.equal(cleaned.institute_id, undefined);
  assert.equal(cleaned.reviewed_version, undefined);
  assert.equal(cleaned.approved_by, undefined);
  assert.equal(cleaned.approved_at, undefined);
  assert.equal(cleaned.lifecycle_status, undefined);
  assert.equal(cleaned.review_decision, undefined);
  assert.equal(cleaned.$set, undefined);
});

test("S3-10 workflow gates: publication requires APPROVED and negative paths require reason", () => {
  assert.equal(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.DRAFT].includes(JOB_LIFECYCLE_STATUS.PUBLISHED),
    false,
  );
  assert.equal(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.REVIEW].includes(JOB_LIFECYCLE_STATUS.PUBLISHED),
    false,
  );
  assert.equal(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.APPROVED].includes(JOB_LIFECYCLE_STATUS.PUBLISHED),
    true,
  );

  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.REJECT].requiresReason, true);
  assert.equal(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES].requiresReason, true);
  assert.deepEqual(JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.APPROVE].allowedRoles, [
    "Admin",
    "TPO",
    "College",
  ]);
});
