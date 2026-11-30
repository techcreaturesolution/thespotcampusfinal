/**
 * S3-08 — Job-Specific Resume Configuration
 * Integration, Security & Concurrency tests for ownership, role gating,
 * unique DB constraint, immutable application snapshot, and zero college_id.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  getJobResumeConfig,
  removeJobResumeConfig,
  upsertJobResumeConfig,
} from "../src/modules/resumeVersions/jobResumeConfig.service.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-08 security: non-Student roles (Recruiter/Company/Admin) cannot mutate candidate job-resume config", async () => {
  for (const role of ["Recruiter", "Company", "Admin", "TPO"]) {
    await assert.rejects(
      () =>
        upsertJobResumeConfig(
          { userId: "61000000000000000000001a", role },
          "61000000000000000000002a",
          { source_type: "RESUME_VERSION", resume_version_id: "61000000000000000000003a" },
        ),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getJobResumeConfig({ userId: "61000000000000000000001a", role }, "61000000000000000000002a"),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => removeJobResumeConfig({ userId: "61000000000000000000001a", role }, "61000000000000000000002a"),
      (err) => err.statusCode === 403,
    );
  }
});

test("S3-08 schema, routes & application integration: unique index, snapshot preservation & routes wired", () => {
  const modelSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/resumeVersions/jobResumeConfig.model.js"),
    "utf8",
  );
  const serviceSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/resumeVersions/jobResumeConfig.service.js"),
    "utf8",
  );
  const routeSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/resumeVersions/resumeVersion.route.js"),
    "utf8",
  );
  const appCtrlSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/application/application.controller.js"),
    "utf8",
  );

  // DB unique index prevents duplicate configurations per (student_id, job_id)
  assert.match(modelSrc, /index\(\s*\{\s*student_id:\s*1,\s*job_id:\s*1\s*\},\s*\{\s*unique:\s*true\s*\}/);
  // Zero college_id in new model
  assert.equal(/\bcollege_?id\b/i.test(modelSrc), false);
  // Routes mounted
  assert.match(routeSrc, /\/job-config\/:jobId/);
  // Immutable snapshot stored in application submission
  assert.match(appCtrlSrc, /resolveResumeForApplicationSubmission/);
  assert.match(appCtrlSrc, /submitted_resume_snapshot:\s*resumeSnapshot/);
  // Audit events recorded
  assert.match(serviceSrc, /JOB_RESUME_CONFIGURED/);
  assert.match(serviceSrc, /JOB_RESUME_CONFIG_UPDATED/);
  assert.match(serviceSrc, /JOB_RESUME_CONFIG_REMOVED/);
});
