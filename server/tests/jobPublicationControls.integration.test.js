/**
 * S3-11 — Job Publication Controls
 * Integration & Security tests for Publish / Unpublish / Republish transitions,
 * direct detail API protection, cross-tenant IDOR isolation, and route wiring.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  assertCanViewJob,
  transitionJobStatus,
} from "../src/modules/job/jobLifecycle.service.js";
import {
  COMPANY_MASTER_STATUS,
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
} from "../src/utils/constants.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-11 transitions: Publish -> Unpublish -> Republish lifecycle with audit trail and invalid-state guards", async (t) => {
  const jobId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();

  const origFindJob = tbl_jobpost.findById;
  const origFindOneAndUpdate = tbl_jobpost.findOneAndUpdate;
  const origCompanyFindById = tbl_company.findById;
  const origAuditCreate = tbl_audit_log.create;

  const auditCalls = [];
  t.after(() => {
    tbl_jobpost.findById = origFindJob;
    tbl_jobpost.findOneAndUpdate = origFindOneAndUpdate;
    tbl_company.findById = origCompanyFindById;
    tbl_audit_log.create = origAuditCreate;
  });

  let currentJob = {
    _id: jobId,
    job_title: "Cloud Architect",
    job_desc: "Design scalable multi-region cloud infrastructure.",
    job_work_mode: "Remote",
    job_company_id: companyId,
    application_deadline: new Date(Date.now() + 7 * 86400_000),
    lifecycle_status: JOB_LIFECYCLE_STATUS.APPROVED,
    lifecycle_version: 2,
  };

  tbl_jobpost.findById = async () => currentJob;
  tbl_company.findById = () => ({
    lean: async () => ({ _id: companyId, lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE }),
  });
  tbl_audit_log.create = async (entry) => {
    auditCalls.push(entry);
    return entry;
  };
  tbl_jobpost.findOneAndUpdate = async (_filter, update) => {
    currentJob = {
      ...currentJob,
      ...update.$set,
      lifecycle_version: currentJob.lifecycle_version + 1,
    };
    return currentJob;
  };

  // 1. Cannot REPUBLISH directly from APPROVED
  await assert.rejects(
    () =>
      transitionJobStatus(String(jobId), null, { userId: String(adminId), role: "Admin" }, {
        action: JOB_LIFECYCLE_ACTIONS.REPUBLISH,
      }),
    (err) => err.statusCode === 409,
  );

  // 2. PUBLISH from APPROVED -> PUBLISHED
  const pubRes = await transitionJobStatus(
    String(jobId),
    null,
    { userId: String(adminId), role: "Admin" },
    { action: JOB_LIFECYCLE_ACTIONS.PUBLISH },
  );
  assert.equal(pubRes.newStatus, JOB_LIFECYCLE_STATUS.PUBLISHED);

  // 3. UNPUBLISH from PUBLISHED -> PAUSED
  const unpubRes = await transitionJobStatus(
    String(jobId),
    null,
    { userId: String(adminId), role: "Admin" },
    { action: JOB_LIFECYCLE_ACTIONS.UNPUBLISH, reason: "Temporarily paused for review" },
  );
  assert.equal(unpubRes.newStatus, JOB_LIFECYCLE_STATUS.PAUSED);

  // 4. Duplicate UNPUBLISH from PAUSED rejected (409)
  await assert.rejects(
    () =>
      transitionJobStatus(String(jobId), null, { userId: String(adminId), role: "Admin" }, {
        action: JOB_LIFECYCLE_ACTIONS.UNPUBLISH,
      }),
    (err) => err.statusCode === 409,
  );

  // 5. REPUBLISH from PAUSED -> PUBLISHED
  const repubRes = await transitionJobStatus(
    String(jobId),
    null,
    { userId: String(adminId), role: "Admin" },
    { action: JOB_LIFECYCLE_ACTIONS.REPUBLISH },
  );
  assert.equal(repubRes.newStatus, JOB_LIFECYCLE_STATUS.PUBLISHED);

  assert.deepEqual(
    auditCalls.map((a) => a.action),
    ["JOB_PUBLISHED", "JOB_UNPUBLISHED", "JOB_REPUBLISHED"],
  );
});

test("S3-11 direct detail IDOR & tenant isolation: blocks cross-institute Student and suspended company on PUBLISHED jobs", async () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();

  // Cross-institute student blocked even if job is PUBLISHED
  await assert.rejects(
    () =>
      assertCanViewJob(
        {
          _id: new mongoose.Types.ObjectId(),
          lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
          institute_id: instA,
          approved_colleges: [instA],
        },
        { userId: String(new mongoose.Types.ObjectId()), role: "Student", institute_id: String(instB) },
      ),
    (err) => err.statusCode === 404,
  );

  // Suspended company job hidden from Student even if lifecycle_status is PUBLISHED
  await assert.rejects(
    () =>
      assertCanViewJob(
        {
          _id: new mongoose.Types.ObjectId(),
          lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
          job_company_id: { lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED },
        },
        { userId: String(new mongoose.Types.ObjectId()), role: "Student" },
      ),
    (err) => err.statusCode === 404,
  );

  // Same-institute student with active company allowed
  await assert.doesNotThrow(() =>
    assertCanViewJob(
      {
        _id: new mongoose.Types.ObjectId(),
        lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        institute_id: instA,
        approved_colleges: [instA],
        job_company_id: { lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE },
      },
      { userId: String(new mongoose.Types.ObjectId()), role: "Student", institute_id: String(instA) },
    ),
  );
});

test("S3-11 routes & discovery wiring: unpublish/republish routes and isJobPubliclyDiscoverable wired", () => {
  const routeSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.route.js"), "utf8");
  const ctrlSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.controller.js"), "utf8");

  assert.match(routeSrc, /\/:id\/unpublish/);
  assert.match(routeSrc, /\/:id\/republish/);
  assert.match(ctrlSrc, /isJobPubliclyDiscoverable/);
});
