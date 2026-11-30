import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  getAvailableJobActions,
  getJobStatusBadgeMeta,
} from "../src/utils/jobLifecycle.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-06 PUBLISHED UI actions expose PAUSE, COMPLETE_HIRING, CLOSE, CANCEL (and no PUBLISH)", () => {
  assert.equal(getJobStatusBadgeMeta(JOB_LIFECYCLE_STATUS.PUBLISHED).label, "Published");

  const actions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED },
    "Company",
  ).map((a) => a.action);

  assert.equal(actions.includes(JOB_LIFECYCLE_ACTIONS.PUBLISH), false);
  assert.ok(actions.includes(JOB_LIFECYCLE_ACTIONS.PAUSE));
  assert.ok(actions.includes(JOB_LIFECYCLE_ACTIONS.COMPLETE_HIRING));
  assert.ok(actions.includes(JOB_LIFECYCLE_ACTIONS.CLOSE));
  assert.ok(actions.includes(JOB_LIFECYCLE_ACTIONS.CANCEL));
});

test("S3-06 CreateJobModal creates Draft by default (no approval bypass)", () => {
  const createSrc = fs.readFileSync(
    path.join(ROOT, "src/company/components/CreateJobModal.jsx"),
    "utf8",
  );
  assert.match(createSrc, /requestedLifecycleStatus = "DRAFT"/);
  assert.match(createSrc, /Create Draft/);
});
