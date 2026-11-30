/**
 * S3-11 — Job Publication Controls
 * Unit tests for centralized public discovery eligibility, Unpublish/Republish policies,
 * company active status gating, and deadline integration.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  COMPANY_MASTER_STATUS,
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  RECRUITER_PERMISSIONS,
} from "../src/utils/constants.js";
import {
  isJobPubliclyDiscoverable,
  JOB_ACTION_POLICY,
  validateJobForPublish,
} from "../src/modules/job/jobLifecycle.service.js";

test("S3-11 discovery: isJobPubliclyDiscoverable enforces PUBLISHED, future deadline, and ACTIVE company", () => {
  const now = new Date("2026-11-30T12:00:00.000Z");
  const futureDeadline = new Date("2026-12-10T23:59:59.999Z");
  const pastDeadline = new Date("2026-11-29T23:59:59.999Z");

  assert.equal(
    isJobPubliclyDiscoverable(
      {
        lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        application_deadline: futureDeadline,
        job_company_id: { lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE },
      },
      now,
    ),
    true,
  );

  for (const nonPublicState of [
    JOB_LIFECYCLE_STATUS.DRAFT,
    JOB_LIFECYCLE_STATUS.REVIEW,
    JOB_LIFECYCLE_STATUS.APPROVED,
    JOB_LIFECYCLE_STATUS.PAUSED,
    JOB_LIFECYCLE_STATUS.CLOSED,
    JOB_LIFECYCLE_STATUS.EXPIRED,
    JOB_LIFECYCLE_STATUS.CANCELLED,
    JOB_LIFECYCLE_STATUS.ARCHIVED,
  ]) {
    assert.equal(
      isJobPubliclyDiscoverable(
        {
          lifecycle_status: nonPublicState,
          application_deadline: futureDeadline,
        },
        now,
      ),
      false,
      `${nonPublicState} must NOT be publicly discoverable`,
    );
  }

  assert.equal(
    isJobPubliclyDiscoverable(
      {
        lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        application_deadline: pastDeadline,
      },
      now,
    ),
    false,
  );

  assert.equal(
    isJobPubliclyDiscoverable(
      {
        lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        application_deadline: futureDeadline,
        job_company_id: { lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED },
      },
      now,
    ),
    false,
  );
});

test("S3-11 policies: UNPUBLISH and REPUBLISH enforce PUBLISH_JOBS permission and non-idempotent state guards", () => {
  const unpub = JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.UNPUBLISH];
  const repub = JOB_ACTION_POLICY[JOB_LIFECYCLE_ACTIONS.REPUBLISH];

  assert.equal(unpub.targetStatus, JOB_LIFECYCLE_STATUS.PAUSED);
  assert.equal(unpub.idempotent, false);
  assert.equal(unpub.recruiterPermission, RECRUITER_PERMISSIONS.PUBLISH_JOBS);
  assert.equal(unpub.auditAction, "JOB_UNPUBLISHED");

  assert.equal(repub.targetStatus, JOB_LIFECYCLE_STATUS.PUBLISHED);
  assert.equal(repub.idempotent, false);
  assert.deepEqual(repub.requiredFromStates, [JOB_LIFECYCLE_STATUS.PAUSED]);
  assert.equal(repub.recruiterPermission, RECRUITER_PERMISSIONS.PUBLISH_JOBS);
  assert.equal(repub.auditAction, "JOB_REPUBLISHED");
});

test("S3-11 eligibility: validateJobForPublish rejects expired deadline and inactive company", () => {
  const now = new Date("2026-11-30T12:00:00.000Z");
  const validJob = {
    job_title: "Platform Engineer",
    job_desc: "Build reliable distributed backend systems.",
    job_work_mode: "Hybrid",
    application_deadline: new Date("2026-12-05T23:59:59.999Z"),
  };

  assert.throws(
    () =>
      validateJobForPublish(
        validJob,
        { lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED },
        now,
      ),
    (err) => err.statusCode === 400,
  );

  assert.throws(
    () =>
      validateJobForPublish(
        { ...validJob, application_deadline: new Date("2026-11-20T23:59:59.999Z") },
        { lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE },
        now,
      ),
    (err) => err.statusCode === 400,
  );
});
