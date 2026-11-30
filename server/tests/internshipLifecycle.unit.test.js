/**
 * S3-02 — Internship Lifecycle Management
 * Unit tests for internship date validation, zero-openings guard, HIRING_COMPLETED
 * state transitions, stipend validation, and application blocking.
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  COMPANY_MASTER_STATUS,
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  JOB_LIFECYCLE_TRANSITIONS,
  JOB_TYPE,
  STIPEND_FREQUENCY,
} from "../src/utils/constants.js";
import {
  isJobAcceptingApplications,
  validateInternshipDatesAndDetails,
  validateJobForPublish,
} from "../src/modules/job/jobLifecycle.service.js";

test("S3-02 constants: HIRING_COMPLETED and STIPEND_FREQUENCY are defined cleanly", () => {
  assert.equal(JOB_LIFECYCLE_STATUS.HIRING_COMPLETED, "HIRING_COMPLETED");
  assert.equal(JOB_LIFECYCLE_ACTIONS.COMPLETE_HIRING, "COMPLETE_HIRING");
  assert.ok(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.PUBLISHED].includes(
      JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
    ),
  );
  assert.deepEqual(
    JOB_LIFECYCLE_TRANSITIONS[JOB_LIFECYCLE_STATUS.HIRING_COMPLETED],
    [JOB_LIFECYCLE_STATUS.ARCHIVED],
  );
  assert.equal(STIPEND_FREQUENCY.MONTHLY, "MONTHLY");
});

test("S3-02 date validation: enforces deadline <= start_date < end_date for internships", () => {
  const now = Date.now();
  const validInternship = {
    job_type: JOB_TYPE.INTERNSHIP,
    application_deadline: new Date(now + 5 * 86400_000),
    internship_start_date: new Date(now + 10 * 86400_000),
    internship_end_date: new Date(now + 100 * 86400_000),
    stipend_amount: 15000,
    openings_count: 3,
  };

  assert.doesNotThrow(() =>
    validateInternshipDatesAndDetails(validInternship, { strictPublish: true }),
  );

  // Start date >= End date
  assert.throws(
    () =>
      validateInternshipDatesAndDetails({
        ...validInternship,
        internship_start_date: new Date(now + 100 * 86400_000),
        internship_end_date: new Date(now + 10 * 86400_000),
      }),
    (err) => err.statusCode === 400,
  );

  // Deadline after start date
  assert.throws(
    () =>
      validateInternshipDatesAndDetails({
        ...validInternship,
        application_deadline: new Date(now + 20 * 86400_000),
        internship_start_date: new Date(now + 10 * 86400_000),
      }),
    (err) => err.statusCode === 400,
  );

  // Negative stipend
  assert.throws(
    () =>
      validateInternshipDatesAndDetails({
        ...validInternship,
        stipend_amount: -500,
      }),
    (err) => err.statusCode === 400,
  );
});

test("S3-02 publish guard: blocks publishing internship with zero openings", () => {
  const now = Date.now();
  const internship = {
    job_type: JOB_TYPE.INTERNSHIP,
    job_title: "Summer Software Intern",
    job_desc: "Work on backend microservices and automated tests.",
    job_work_mode: "Hybrid",
    application_deadline: new Date(now + 5 * 86400_000),
    internship_start_date: new Date(now + 10 * 86400_000),
    internship_end_date: new Date(now + 70 * 86400_000),
    openings_count: 0,
  };
  const activeCompany = { lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE };

  assert.throws(
    () => validateJobForPublish(internship, activeCompany),
    (err) => err.statusCode === 400,
  );

  assert.doesNotThrow(() =>
    validateJobForPublish({ ...internship, openings_count: 2 }, activeCompany),
  );
});

test("S3-02 application integration: HIRING_COMPLETED blocks new student applications", () => {
  assert.equal(
    isJobAcceptingApplications({
      job_type: JOB_TYPE.INTERNSHIP,
      lifecycle_status: JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
      application_deadline: new Date(Date.now() + 86400_000),
    }),
    false,
  );
});
