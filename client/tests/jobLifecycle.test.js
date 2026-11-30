import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  getAvailableJobActions,
  getEffectiveJobStatus,
  getJobStatusBadgeMeta,
} from "../src/utils/jobLifecycle.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-01 getEffectiveJobStatus maps legacy job_status and canonical lifecycle_status", () => {
  assert.equal(getEffectiveJobStatus({ job_status: "1" }), JOB_LIFECYCLE_STATUS.PUBLISHED);
  assert.equal(getEffectiveJobStatus({ job_status: "0" }), JOB_LIFECYCLE_STATUS.CLOSED);
  assert.equal(
    getEffectiveJobStatus({ lifecycle_status: JOB_LIFECYCLE_STATUS.PAUSED, job_status: "0" }),
    JOB_LIFECYCLE_STATUS.PAUSED,
  );
});

test("S3-01 getAvailableJobActions enforces role and state transitions", () => {
  const draftActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.DRAFT },
    "Company",
  ).map((a) => a.action);
  assert.ok(draftActions.includes(JOB_LIFECYCLE_ACTIONS.SUBMIT_REVIEW));
  assert.equal(draftActions.includes(JOB_LIFECYCLE_ACTIONS.PUBLISH), false);

  const studentActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED },
    "Student",
  );
  assert.deepEqual(studentActions, []);

  const tpoPendingActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW },
    "TPO",
  ).map((a) => a.action);
  assert.ok(tpoPendingActions.includes(JOB_LIFECYCLE_ACTIONS.APPROVE));
  assert.ok(tpoPendingActions.includes(JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES));

  const archivedActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.ARCHIVED },
    "Admin",
  );
  assert.deepEqual(archivedActions, []);
  assert.equal(getJobStatusBadgeMeta(JOB_LIFECYCLE_STATUS.ARCHIVED).label, "Archived");
});

test("S3-01 ManageJob, CreateJobModal, and JobLifecycleModal are wired cleanly without college_id", () => {
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/company/pages/ManageJob.jsx"), "utf8");
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src/company/components/JobLifecycleModal.jsx"),
    "utf8",
  );
  const createSrc = fs.readFileSync(
    path.join(ROOT, "src/company/components/CreateJobModal.jsx"),
    "utf8",
  );
  const utilSrc = fs.readFileSync(path.join(ROOT, "src/utils/jobLifecycle.js"), "utf8");

  assert.match(manageSrc, /JobLifecycleModal/);
  assert.match(manageSrc, /\/jobs\/\$\{job\._id\}\/lifecycle/);
  assert.match(modalSrc, /\/jobs\/\$\{jobId\}\/lifecycle/);
  assert.match(createSrc, /Save as Draft/);
  assert.equal(/\bcollege_?id\b/i.test(utilSrc), false);
  assert.equal(/\bcollege_?id\b/i.test(modalSrc), false);
});
