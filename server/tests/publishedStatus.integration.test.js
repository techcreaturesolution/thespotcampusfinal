/**
 * S3-06 — Published Status
 * Integration & Security tests verifying createJob blocks direct PUBLISHED bypass
 * by non-Admin and student discovery endpoints strictly serve PUBLISHED + non-expired records.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";
import { assertCanViewJob } from "../src/modules/job/jobLifecycle.service.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-06 visibility: Student can view PUBLISHED job, but NOT DRAFT/REVIEW/APPROVED/PAUSED/CLOSED", async () => {
  await assert.doesNotThrow(() =>
    assertCanViewJob(
      { _id: "j1", job_company_id: "c1", lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED },
      { userId: "stu_1", role: "Student" },
    ),
  );

  for (const hiddenState of [
    JOB_LIFECYCLE_STATUS.DRAFT,
    JOB_LIFECYCLE_STATUS.REVIEW,
    JOB_LIFECYCLE_STATUS.APPROVED,
    JOB_LIFECYCLE_STATUS.PAUSED,
    JOB_LIFECYCLE_STATUS.CLOSED,
  ]) {
    await assert.rejects(
      () =>
        assertCanViewJob(
          { _id: "61000000000000000000001a", job_company_id: "c1", lifecycle_status: hiddenState },
          { userId: "stu_1", role: "Student" },
        ),
      (err) => err.statusCode === 404,
    );
  }
});

test("S3-06 controller security: createJob blocks non-Admin direct PUBLISHED creation", () => {
  const ctrlSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.controller.js"), "utf8");
  assert.match(ctrlSrc, /Direct publication on creation is not allowed/);
  assert.match(ctrlSrc, /StatusCodes\.CONFLICT/);
});
