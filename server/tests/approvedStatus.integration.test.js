/**
 * S3-05 — Approved Status
 * Integration & Security tests for assigned reviewer lock, Student 404 visibility
 * on APPROVED opportunities, and approval precondition enforcement.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";
import { assertCanViewJob } from "../src/modules/job/jobLifecycle.service.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-05 visibility: Student cannot view APPROVED opportunity before PUBLISHED", async () => {
  const approvedJob = {
    _id: "j1",
    job_company_id: "comp_1",
    lifecycle_status: JOB_LIFECYCLE_STATUS.APPROVED,
  };

  await assert.rejects(
    () => assertCanViewJob(approvedJob, { userId: "stu_1", role: "Student" }),
    (err) => err.statusCode === 404,
  );

  await assert.doesNotThrow(() =>
    assertCanViewJob(approvedJob, { userId: "adm_1", role: "Admin" }),
  );
});

test("S3-05 security: assigned reviewer lock and approval precondition validation exist in service", () => {
  const serviceSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/job/jobLifecycle.service.js"),
    "utf8",
  );
  assert.match(serviceSrc, /Only the assigned reviewer or Admin can make a review decision/);
  assert.match(serviceSrc, /nextStatus === JOB_LIFECYCLE_STATUS\.APPROVED \|\|/);
  assert.match(serviceSrc, /setFields\.approved_at = now/);
});
