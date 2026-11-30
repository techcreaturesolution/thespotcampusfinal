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

test("S3-04 client REVIEW status maps legacy PENDING_APPROVAL and exposes Request Changes", () => {
  assert.equal(getEffectiveJobStatus({ lifecycle_status: "PENDING_APPROVAL" }), JOB_LIFECYCLE_STATUS.REVIEW);
  assert.equal(getJobStatusBadgeMeta(JOB_LIFECYCLE_STATUS.REVIEW).label, "Under Review");

  const tpoActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW },
    "TPO",
  ).map((a) => a.action);
  assert.deepEqual(tpoActions, [
    JOB_LIFECYCLE_ACTIONS.APPROVE,
    JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES,
    JOB_LIFECYCLE_ACTIONS.REJECT,
  ]);
});

test("S3-04 ManageJob locks Edit in REVIEW state and displays change_request_reason feedback", () => {
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/company/pages/ManageJob.jsx"), "utf8");
  assert.match(manageSrc, /effectiveStatus !== JOB_LIFECYCLE_STATUS\.REVIEW/);
  assert.match(manageSrc, /change_request_reason/);
});
