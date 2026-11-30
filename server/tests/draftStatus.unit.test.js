/**
 * S3-03 — Draft Status
 * Unit tests for DRAFT state transitions, completeness/readiness calculation,
 * submission blocking on incomplete drafts, and application blocking.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  COMPANY_MASTER_STATUS,
  JOB_LIFECYCLE_STATUS,
  JOB_LIFECYCLE_TRANSITIONS,
  JOB_TYPE,
} from "../src/utils/constants.js";
import {
  computeJobDraftReadiness,
  isJobAcceptingApplications,
  validateJobForSubmission,
} from "../src/modules/job/jobLifecycle.service.js";

test("S3-03 transitions: DRAFT blocks direct transition to PUBLISHED, CLOSED, or EXPIRED", () => {
  const allowed = JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.DRAFT];
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.REVIEW));
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.CANCELLED));
  assert.ok(allowed.includes(JOB_LIFECYCLE_STATUS.ARCHIVED));
  assert.equal(allowed.includes(JOB_LIFECYCLE_STATUS.PUBLISHED), false);
  assert.equal(allowed.includes(JOB_LIFECYCLE_STATUS.CLOSED), false);
  assert.equal(allowed.includes(JOB_LIFECYCLE_STATUS.EXPIRED), false);
});

test("S3-03 readiness: computeJobDraftReadiness accurately reports missing fields and completeness %", () => {
  const incomplete = {
    job_title: "QA",
    job_desc: "short",
    job_type: JOB_TYPE.FULL_TIME,
  };
  const r1 = computeJobDraftReadiness(incomplete);
  assert.equal(r1.ready, false);
  assert.ok(r1.completenessPercent < 100);
  assert.ok(r1.missingFields.includes("job_title"));
  assert.ok(r1.missingFields.includes("job_desc"));
  assert.ok(r1.missingFields.includes("job_work_mode"));

  const complete = {
    job_title: "Backend Engineer",
    job_desc: "Build resilient distributed APIs and services.",
    job_work_mode: "Remote",
    job_type: JOB_TYPE.FULL_TIME,
  };
  const r2 = computeJobDraftReadiness(complete);
  assert.equal(r2.ready, true);
  assert.equal(r2.completenessPercent, 100);
  assert.deepEqual(r2.missingFields, []);
});

test("S3-03 submission: validateJobForSubmission rejects incomplete draft with 422", () => {
  const activeCompany = { lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE };
  assert.throws(
    () =>
      validateJobForSubmission(
        { job_title: "Draft Title", job_desc: "", job_work_mode: "Remote", job_type: "Full-Time" },
        activeCompany,
      ),
    (err) => err.statusCode === 422 && err.code === "DRAFT_INCOMPLETE",
  );
});

test("S3-03 application guard: DRAFT jobs and internships never accept applications", () => {
  assert.equal(
    isJobAcceptingApplications({
      job_type: JOB_TYPE.FULL_TIME,
      lifecycle_status: JOB_LIFECYCLE_STATUS.DRAFT,
      application_deadline: new Date(Date.now() + 86400_000),
    }),
    false,
  );
  assert.equal(
    isJobAcceptingApplications({
      job_type: JOB_TYPE.INTERNSHIP,
      lifecycle_status: JOB_LIFECYCLE_STATUS.DRAFT,
      application_deadline: new Date(Date.now() + 86400_000),
    }),
    false,
  );
});
