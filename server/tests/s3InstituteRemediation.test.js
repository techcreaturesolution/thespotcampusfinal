/**
 * S3 FINAL REMEDIATION — Institute ID Migration & Legacy College ID Cleanup
 * Unit, Integration, Migration & Security Scan Tests
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

import {
  assertStudentInJobInstituteScope,
  doesJobMatchInstitute,
  resolveCanonicalStudentInstituteId,
  resolveCanonicalTpoInstituteId,
} from "../src/utils/instituteScope.js";
import {
  deriveJobBackfillUpdate,
  isAmbiguousLegacyInstituteMapping,
  up as runMigration011,
} from "../src/migrations/011_job_lifecycle_backfill.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import { createApplication } from "../src/modules/application/application.controller.js";
import { JOB_LIFECYCLE_STATUS } from "../src/utils/constants.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-Remediation instituteScope: prioritizes canonical institute_id and blocks cross-institute access", () => {
  const instA = String(new mongoose.Types.ObjectId());
  const instB = String(new mongoose.Types.ObjectId());

  // Canonical institute_id takes precedence over legacy college_id
  assert.equal(
    resolveCanonicalStudentInstituteId({ institute_id: instA, college_id: instB }),
    instA,
  );
  assert.equal(resolveCanonicalTpoInstituteId({ institute_id: instA, tpo_college_id: instB }), instA);

  const jobA = { _id: "j1", institute_id: instA };
  assert.equal(doesJobMatchInstitute(jobA, instA), true);
  assert.equal(doesJobMatchInstitute(jobA, instB), false);

  assert.equal(
    assertStudentInJobInstituteScope(jobA, { institute_id: instA }),
    instA,
  );
  assert.throws(
    () => assertStudentInJobInstituteScope(jobA, { institute_id: instB }),
    (err) => err.statusCode === 404,
  );
});

test("S3-Remediation application: createApplication blocks cross-institute student using canonical institute_id", async (t) => {
  const jobId = new mongoose.Types.ObjectId();
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const studentId = new mongoose.Types.ObjectId();

  const origJobFindById = tbl_jobpost.findById;
  const origStudentFindById = tbl_student.findById;
  t.after(() => {
    tbl_jobpost.findById = origJobFindById;
    tbl_student.findById = origStudentFindById;
  });

  tbl_jobpost.findById = async () => ({
    _id: jobId,
    institute_id: instA,
    lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    application_deadline: new Date(Date.now() + 86400_000),
  });
  tbl_student.findById = () => ({
    select: () => ({
      lean: async () => ({ _id: studentId, institute_id: instB, is_deleted: false }),
    }),
  });

  const res = {
    statusCode: 200,
    body: null,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this.body = b;
      return this;
    },
  };

  await createApplication(
    { params: { id: String(jobId) }, user: { userId: String(studentId), role: "Student" }, body: {} },
    res,
  );

  assert.equal(res.statusCode, 404);
});

test("S3-Remediation migration 011: deterministic single-college backfill, preserves valid institute_id, skips ambiguous, dry-run safe", async (t) => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();

  // Single approved_colleges entry derives institute_id deterministically
  const singleApproved = deriveJobBackfillUpdate({
    lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    lifecycle_version: 1,
    approved_colleges: [instA],
  });
  assert.equal(String(singleApproved.institute_id), String(instA));

  // Existing valid institute_id is never overwritten
  const alreadyValid = deriveJobBackfillUpdate({
    lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    lifecycle_version: 1,
    institute_id: instA,
    approved_colleges: [instB],
  });
  assert.equal(alreadyValid.institute_id, undefined);

  // Ambiguous multi-college job is flagged and untouched
  const ambiguousJob = {
    _id: new mongoose.Types.ObjectId(),
    lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
    lifecycle_version: 1,
    approved_colleges: [instA, instB],
  };
  assert.equal(isAmbiguousLegacyInstituteMapping(ambiguousJob), true);
  assert.equal(deriveJobBackfillUpdate(ambiguousJob).institute_id, undefined);

  // Dry-run performs zero writes
  const origFind = tbl_jobpost.find;
  const origUpdateOne = tbl_jobpost.updateOne;
  let writes = 0;
  t.after(() => {
    tbl_jobpost.find = origFind;
    tbl_jobpost.updateOne = origUpdateOne;
  });

  tbl_jobpost.find = () => ({
    lean: async () => [
      { _id: new mongoose.Types.ObjectId(), approved_colleges: [instA] },
      ambiguousJob,
    ],
  });
  tbl_jobpost.updateOne = async () => {
    writes += 1;
  };

  const drySummary = await runMigration011({ dryRun: true });
  assert.equal(drySummary.dryRun, true);
  assert.equal(drySummary.scanned, 2);
  assert.equal(drySummary.updated, 1);
  assert.equal(drySummary.skipped, 1);
  assert.equal(drySummary.ambiguous, 1);
  assert.equal(writes, 0);
});

test("S3-Remediation security scan: jobLifecycle.service.js and jobResumeConfig.service.js contain zero college_id", () => {
  const lifecycleSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/job/jobLifecycle.service.js"),
    "utf8",
  );
  const resumeConfigSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/resumeVersions/jobResumeConfig.service.js"),
    "utf8",
  );

  assert.equal(/\bcollege_id\b/.test(lifecycleSrc), false);
  assert.equal(/student\.college_id/.test(resumeConfigSrc), false);
  assert.match(resumeConfigSrc, /assertStudentInJobInstituteScope/);
});
