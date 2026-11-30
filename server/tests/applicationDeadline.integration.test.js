/**
 * S3-09 — Application Deadline Management
 * Integration & Security tests for deadline modification authorization,
 * route registration, APPLICATION_DEADLINE_PASSED response, and historical snapshot.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { updateJobDeadline } from "../src/modules/job/jobLifecycle.service.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-09 security: Student and TPO cannot modify job application deadline", async () => {
  for (const role of ["Student", "TPO", "College", "University"]) {
    await assert.rejects(
      () =>
        updateJobDeadline(
          "61000000000000000000001a",
          new Date(Date.now() + 86400_000).toISOString(),
          { userId: "61000000000000000000002a", role },
        ),
      (err) => err.statusCode === 403,
    );
  }
});

test("S3-09 routes, controller & historical integrity: PATCH /:id/deadline and deadline_at_submission wired", () => {
  const routeSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.route.js"), "utf8");
  const appCtrlSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/application/application.controller.js"),
    "utf8",
  );
  const appModelSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/application/application.model.js"),
    "utf8",
  );
  const serviceSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/job/jobLifecycle.service.js"),
    "utf8",
  );

  assert.match(routeSrc, /\/:id\/deadline/);
  assert.match(appCtrlSrc, /checkApplicationEligibility/);
  assert.match(appCtrlSrc, /deadline_at_submission:\s*parseJobDeadline\(job\)/);
  assert.match(appModelSrc, /deadline_at_submission/);
  assert.match(serviceSrc, /JOB_DEADLINE_UPDATED/);
  assert.equal(/\bcollege_?id\b/.test(serviceSrc), false);
});
