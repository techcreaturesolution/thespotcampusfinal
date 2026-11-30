import test from "node:test";
import assert from "node:assert/strict";
import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  getAvailableJobActions,
  getJobStatusBadgeMeta,
} from "../src/utils/jobLifecycle.js";

test("S3-07 CLOSED badge and post-closure ARCHIVE action work cleanly", () => {
  assert.equal(getJobStatusBadgeMeta(JOB_LIFECYCLE_STATUS.CLOSED).label, "Closed");

  const companyActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED },
    "Company",
  ).map((a) => a.action);
  assert.deepEqual(companyActions, [JOB_LIFECYCLE_ACTIONS.ARCHIVE]);

  const studentActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED },
    "Student",
  );
  assert.deepEqual(studentActions, []);
});
