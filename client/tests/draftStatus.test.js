import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  getAvailableJobActions,
} from "../src/utils/jobLifecycle.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-03 Draft UI actions: DRAFT only exposes SUBMIT_APPROVAL and CANCEL (no direct PUBLISH bypass)", () => {
  const actions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.DRAFT },
    "Company",
  ).map((a) => a.action);

  assert.deepEqual(actions, [
    JOB_LIFECYCLE_ACTIONS.SUBMIT_REVIEW,
    JOB_LIFECYCLE_ACTIONS.CANCEL,
  ]);
});

test("S3-03 JobLifecycleModal fetches /jobs/:id/readiness for DRAFT jobs", () => {
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src/company/components/JobLifecycleModal.jsx"),
    "utf8",
  );
  assert.match(modalSrc, /\/jobs\/\$\{jobId\}\/readiness/);
  assert.match(modalSrc, /Draft Readiness:/);
});
