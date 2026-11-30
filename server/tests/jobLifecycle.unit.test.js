/**
 * S3-01 — Job Lifecycle Management
 * Unit tests for state machine, editing rules, publish validation, expiration,
 * mass assignment protection, and migration 011 backfill helper.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  JOB_LIFECYCLE_TRANSITIONS,
  COMPANY_MASTER_STATUS,
  STATUS,
} from "../src/utils/constants.js";

import {
  assertCanEditJobInState,
  isJobAcceptingApplications,
  parseJobDeadline,
  resolveActionPolicy,
  resolveEffectiveLifecycleStatus,
  sanitizeJobUpdatePayload,
  syncLegacyJobStatus,
  validateJobForPublish,
} from "../src/modules/job/jobLifecycle.service.js";

import { deriveJobBackfillUpdate } from "../src/migrations/011_job_lifecycle_backfill.js";

test("S3-01 state machine: defines all canonical lifecycle states and terminal ARCHIVED", () => {
  assert.deepEqual(JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.ARCHIVED], []);
  assert.ok(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.DRAFT].includes(
      JOB_LIFECYCLE_STATUS.REVIEW,
    ),
  );
  assert.ok(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.REVIEW].includes(
      JOB_LIFECYCLE_STATUS.APPROVED,
    ),
  );
  assert.ok(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.PUBLISHED].includes(
      JOB_LIFECYCLE_STATUS.PAUSED,
    ),
  );
  assert.ok(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.PAUSED].includes(
      JOB_LIFECYCLE_STATUS.PUBLISHED,
    ),
  );
  assert.ok(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.PUBLISHED].includes(
      JOB_LIFECYCLE_STATUS.EXPIRED,
    ),
  );
});

test("S3-01 compatibility: resolveEffectiveLifecycleStatus & syncLegacyJobStatus map legacy job_status", () => {
  assert.equal(
    resolveEffectiveLifecycleStatus({ job_status: STATUS.ACTIVE }),
    JOB_LIFECYCLE_STATUS.PUBLISHED,
  );
  assert.equal(
    resolveEffectiveLifecycleStatus({ job_status: STATUS.DEACTIVE }),
    JOB_LIFECYCLE_STATUS.CLOSED,
  );
  assert.equal(
    resolveEffectiveLifecycleStatus({ lifecycle_status: JOB_LIFECYCLE_STATUS.PAUSED, job_status: "0" }),
    JOB_LIFECYCLE_STATUS.PAUSED,
  );
  assert.equal(syncLegacyJobStatus(JOB_LIFECYCLE_STATUS.PUBLISHED), STATUS.ACTIVE);
  assert.equal(syncLegacyJobStatus(JOB_LIFECYCLE_STATUS.PAUSED), STATUS.DEACTIVE);
  assert.equal(syncLegacyJobStatus(JOB_LIFECYCLE_STATUS.CLOSED), STATUS.DEACTIVE);
});

test("S3-01 applications & expiration: blocks applications when paused/closed/expired or past deadline", () => {
  const future = new Date(Date.now() + 86400_000);
  const past = new Date(Date.now() - 86400_000);

  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
      application_deadline: future,
    }),
    true,
  );
  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
      application_deadline: past,
    }),
    false,
  );
  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.PAUSED,
      application_deadline: future,
    }),
    false,
  );
  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.DRAFT,
      application_deadline: future,
    }),
    false,
  );
  assert.equal(
    isJobAcceptingApplications({
      lifecycle_status: JOB_LIFECYCLE_STATUS.EXPIRED,
    }),
    false,
  );
  assert.ok(parseJobDeadline({ job_reg_end_date: future.toISOString() }) instanceof Date);
});

test("S3-01 publish validation: enforces active company, required fields, and future deadline", () => {
  const validJob = {
    job_title: "Backend Engineer",
    job_desc: "Build scalable Node.js APIs and services.",
    job_work_mode: "Remote",
    application_deadline: new Date(Date.now() + 86400_000),
  };
  const activeCompany = { lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE };

  assert.doesNotThrow(() => validateJobForPublish(validJob, activeCompany));

  assert.throws(
    () => validateJobForPublish(validJob, { lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED }),
    (err) => err.statusCode === 400,
  );
  assert.throws(
    () => validateJobForPublish({ ...validJob, job_title: "Hi" }, activeCompany),
    (err) => err.statusCode === 400,
  );
  assert.throws(
    () =>
      validateJobForPublish(
        { ...validJob, application_deadline: new Date(Date.now() - 1000) },
        activeCompany,
      ),
    (err) => err.statusCode === 400,
  );
});

test("S3-01 editing rules: enforces state restrictions and protects immutable fields", () => {
  const companyActor = { role: "Company", userId: "u1" };
  const adminActor = { role: "Admin", userId: "a1" };

  assert.throws(
    () =>
      assertCanEditJobInState(
        { lifecycle_status: JOB_LIFECYCLE_STATUS.ARCHIVED },
        adminActor,
        { job_desc: "Attempt edit" },
      ),
    (err) => err.statusCode === 409,
  );

  assert.throws(
    () =>
      assertCanEditJobInState(
        { lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED },
        companyActor,
        { job_desc: "Attempt edit" },
      ),
    (err) => err.statusCode === 409,
  );

  assert.doesNotThrow(() =>
    assertCanEditJobInState(
      { lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED },
      adminActor,
      { job_desc: "Admin correction" },
    ),
  );

  assert.throws(
    () =>
      assertCanEditJobInState(
        { lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED, job_title: "Old Title" },
        companyActor,
        { job_title: "New Title" },
      ),
    (err) => err.statusCode === 409,
  );

  const sanitized = sanitizeJobUpdatePayload({
    job_desc: "Updated description",
    lifecycle_status: "PUBLISHED",
    lifecycle_version: 99,
    job_company_id: "evil_company",
    $set: { job_status: "1" },
  });
  assert.equal(sanitized.job_desc, "Updated description");
  assert.equal("lifecycle_status" in sanitized, false);
  assert.equal("lifecycle_version" in sanitized, false);
  assert.equal("job_company_id" in sanitized, false);
  assert.equal("$set" in sanitized, false);
});

test("S3-01 action policy resolver: distinguishes PUBLISH vs RESUME from PAUSED", () => {
  const res = resolveActionPolicy(null, JOB_LIFECYCLE_STATUS.PUBLISHED, JOB_LIFECYCLE_STATUS.PAUSED);
  assert.equal(res.action, JOB_LIFECYCLE_ACTIONS.RESUME);

  const pub = resolveActionPolicy(null, JOB_LIFECYCLE_STATUS.PUBLISHED, JOB_LIFECYCLE_STATUS.DRAFT);
  assert.equal(pub.action, JOB_LIFECYCLE_ACTIONS.PUBLISH);
});

test("S3-01 migration 011: deriveJobBackfillUpdate is idempotent and preserves legacy data", () => {
  const legacyOpen = {
    _id: "j1",
    job_status: "1",
    job_college: [{ job_college_id: "inst_1" }],
    job_reg_end_date: "2027-01-15",
  };
  const upd = deriveJobBackfillUpdate(legacyOpen);
  assert.equal(upd.lifecycle_status, JOB_LIFECYCLE_STATUS.PUBLISHED);
  assert.equal(upd.lifecycle_version, 1);
  assert.equal(upd.institute_id, "inst_1");
  assert.ok(upd.application_deadline instanceof Date);

  const alreadyMigrated = {
    _id: "j2",
    job_status: "0",
    lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED,
    lifecycle_version: 2,
    institute_id: "inst_1",
    application_deadline: new Date("2027-01-15"),
  };
  assert.deepEqual(deriveJobBackfillUpdate(alreadyMigrated), {});
});
