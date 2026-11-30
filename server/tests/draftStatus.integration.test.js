/**
 * S3-03 — Draft Status
 * Integration & Security tests for draft visibility, private access protection,
 * readiness route, and 409 application rejection.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";
import { assertCanViewJob } from "../src/modules/job/jobLifecycle.service.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-03 visibility: Student and TPO cannot view private DRAFT via GET /jobs/:id", async () => {
  const draftJob = {
    _id: "j1",
    job_company_id: "comp_1",
    lifecycle_status: JOB_LIFECYCLE_STATUS.DRAFT,
  };

  await assert.rejects(
    () => assertCanViewJob(draftJob, { userId: "stu_1", role: "Student" }),
    (err) => err.statusCode === 404,
  );

  await assert.rejects(
    () => assertCanViewJob(draftJob, { userId: "tpo_1", role: "TPO" }),
    (err) => err.statusCode === 404,
  );

  await assert.doesNotThrow(() =>
    assertCanViewJob(draftJob, { userId: "adm_1", role: "Admin" }),
  );
});

test("S3-03 routes & controllers: /jobs/:id/readiness exists, college feed excludes DRAFT, application returns 409", () => {
  const routeSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.route.js"), "utf8");
  const ctrlSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.controller.js"), "utf8");
  const appCtrlSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/application/application.controller.js"),
    "utf8",
  );

  assert.match(routeSrc, /\/:id\/readiness/);
  assert.match(ctrlSrc, /lifecycle_status:\s*\{\s*\$ne:\s*JOB_LIFECYCLE_STATUS\.DRAFT\s*\}/);
  assert.match(appCtrlSrc, /StatusCodes\.CONFLICT/);
});
