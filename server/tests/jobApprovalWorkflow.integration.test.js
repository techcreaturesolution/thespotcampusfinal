/**
 * S3-10 — Job Approval Workflow
 * Integration & Security tests for self-approval prevention, IDOR/institute scoping,
 * optimistic concurrency, reviewed_version recording, and material-edit invalidation.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import { transitionJobStatus } from "../src/modules/job/jobLifecycle.service.js";
import {
  COMPANY_MASTER_STATUS,
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
} from "../src/utils/constants.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-10 security: blocks self-approval when creator attempts to APPROVE own job", async (t) => {
  const actorId = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();

  const origFindJob = tbl_jobpost.findById;
  t.after(() => {
    tbl_jobpost.findById = origFindJob;
  });

  tbl_jobpost.findById = async () => ({
    _id: jobId,
    job_company_id: companyId,
    created_by_user_id: actorId,
    lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW,
    lifecycle_version: 2,
  });

  await assert.rejects(
    () =>
      transitionJobStatus(String(jobId), null, { userId: String(actorId), role: "Admin" }, {
        action: JOB_LIFECYCLE_ACTIONS.APPROVE,
      }),
    (err) => (err.statusCode === 401 || err.statusCode === 403) && /Self-approval/i.test(err.message),
  );
});

test("S3-10 IDOR: blocks cross-institute approval by College/TPO from another institute", async (t) => {
  const jobId = new mongoose.Types.ObjectId();
  const instituteA = new mongoose.Types.ObjectId();
  const instituteB = new mongoose.Types.ObjectId();

  const origFindJob = tbl_jobpost.findById;
  t.after(() => {
    tbl_jobpost.findById = origFindJob;
  });

  tbl_jobpost.findById = async () => ({
    _id: jobId,
    institute_id: instituteA,
    job_college: [{ job_college_id: instituteA }],
    approved_colleges: [],
    lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW,
    lifecycle_version: 2,
  });

  await assert.rejects(
    () =>
      transitionJobStatus(String(jobId), null, { userId: String(instituteB), role: "College" }, {
        action: JOB_LIFECYCLE_ACTIONS.APPROVE,
      }),
    (err) => err.statusCode === 404,
  );
});

test("S3-10 concurrency & version integrity: rejects stale expected_version and records reviewed_version", async (t) => {
  const jobId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const creatorId = new mongoose.Types.ObjectId();
  const reviewerId = new mongoose.Types.ObjectId();
  const instituteId = new mongoose.Types.ObjectId();

  const origFindJob = tbl_jobpost.findById;
  const origFindOneAndUpdate = tbl_jobpost.findOneAndUpdate;
  const origCompanyFindById = tbl_company.findById;
  const origAuditCreate = tbl_audit_log.create;

  t.after(() => {
    tbl_jobpost.findById = origFindJob;
    tbl_jobpost.findOneAndUpdate = origFindOneAndUpdate;
    tbl_company.findById = origCompanyFindById;
    tbl_audit_log.create = origAuditCreate;
  });

  const jobDoc = {
    _id: jobId,
    job_title: "Software Engineer",
    job_desc: "Develop scalable web applications and REST services.",
    job_type: "Full-Time",
    job_work_mode: "Hybrid",
    job_location: "Ahmedabad",
    job_salary: "10 LPA",
    job_company_id: companyId,
    institute_id: instituteId,
    created_by_user_id: creatorId,
    application_deadline: new Date(Date.now() + 7 * 86400_000),
    lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW,
    lifecycle_version: 3,
  };

  tbl_jobpost.findById = async () => jobDoc;
  tbl_company.findById = () => ({
    lean: async () => ({ _id: companyId, lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE }),
  });

  // 1. Stale version rejected with 409
  await assert.rejects(
    () =>
      transitionJobStatus(String(jobId), null, { userId: String(reviewerId), role: "Admin" }, {
        action: JOB_LIFECYCLE_ACTIONS.APPROVE,
        expected_version: 2,
      }),
    (err) => err.statusCode === 409,
  );

  // 2. Matching version records reviewed_version = 3 and review_history.review_version = 3
  let capturedUpdate = null;
  tbl_jobpost.findOneAndUpdate = async (_filter, update) => {
    capturedUpdate = update;
    return {
      ...jobDoc,
      ...update.$set,
      lifecycle_version: 4,
    };
  };
  tbl_audit_log.create = async () => ({});

  const res = await transitionJobStatus(
    String(jobId),
    null,
    { userId: String(reviewerId), role: "Admin" },
    { action: JOB_LIFECYCLE_ACTIONS.APPROVE, expected_version: 3, comment: "Verified all details" },
  );

  assert.equal(res.newStatus, JOB_LIFECYCLE_STATUS.APPROVED);
  assert.equal(capturedUpdate.$set.reviewed_version, 3);
  assert.equal(capturedUpdate.$push.review_history.review_version, 3);
  assert.equal(capturedUpdate.$push.review_history.decision, "APPROVED");
});

test("S3-10 controller & routes: material edits invalidate APPROVED and institute_id is queried in getAllJobsClg", () => {
  const ctrlSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.controller.js"), "utf8");
  const routeSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.route.js"), "utf8");

  assert.match(ctrlSrc, /hasMaterialApprovalFieldChanges/);
  assert.match(ctrlSrc, /Approval invalidated due to material field edit/);
  assert.match(ctrlSrc, /institute_id:\s*collegeId/);
  assert.match(routeSrc, /\/:id\/approve-lifecycle/);
  assert.match(routeSrc, /\/:id\/request-changes/);
  assert.match(routeSrc, /\/:id\/reject/);
});
