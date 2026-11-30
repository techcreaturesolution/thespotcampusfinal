/**
 * S3-09 — Application Deadline Management
 * Unit tests for exact millisecond boundary (currentTime < deadline),
 * UTC/IST timezone normalization, date-only normalization, and eligibility codes.
 */

import test from "node:test";
import assert from "node:assert/strict";

import { JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";
import {
  checkApplicationEligibility,
  parseJobDeadline,
} from "../src/modules/job/jobLifecycle.service.js";

test("S3-09 boundary: exclusive boundary (1ms before allowed, exact/1ms after rejected with APPLICATION_DEADLINE_PASSED)", () => {
  const deadlineMs = Date.UTC(2026, 10, 30, 18, 29, 59, 999);
  const deadline = new Date(deadlineMs);
  const job = {
    lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    application_deadline: deadline,
  };

  // 1ms before deadline -> eligible
  const before = checkApplicationEligibility(job, new Date(deadlineMs - 1));
  assert.equal(before.eligible, true);

  // Exact deadline -> rejected
  const exact = checkApplicationEligibility(job, new Date(deadlineMs));
  assert.equal(exact.eligible, false);
  assert.equal(exact.code, "APPLICATION_DEADLINE_PASSED");

  // 1ms after deadline -> rejected
  const after = checkApplicationEligibility(job, new Date(deadlineMs + 1));
  assert.equal(after.eligible, false);
  assert.equal(after.code, "APPLICATION_DEADLINE_PASSED");
});

test("S3-09 timezone: IST (+05:30) and UTC inputs resolve to the exact same absolute instant", () => {
  const istDeadline = parseJobDeadline("2026-11-30T23:59:59.000+05:30");
  const utcDeadline = parseJobDeadline("2026-11-30T18:29:59.000Z");

  assert.ok(istDeadline instanceof Date);
  assert.ok(utcDeadline instanceof Date);
  assert.equal(istDeadline.getTime(), utcDeadline.getTime());

  const dateOnly = parseJobDeadline("2026-11-30");
  assert.equal(dateOnly.toISOString(), "2026-11-30T23:59:59.999Z");
  assert.equal(parseJobDeadline("invalid-date-str"), null);
});

test("S3-09 closed vs expired distinction: CLOSED returns APPLICATIONS_CLOSED even if deadline is future", () => {
  const res = checkApplicationEligibility({
    lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED,
    application_deadline: new Date(Date.now() + 86400_000),
  });
  assert.equal(res.eligible, false);
  assert.equal(res.code, "APPLICATIONS_CLOSED");
});
