import test from "node:test";
import assert from "node:assert/strict";
import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  getAvailableJobActions,
  getJobStatusBadgeMeta,
} from "../src/utils/jobLifecycle.js";

test("S3-05 APPROVED status badge and Company PUBLISH action work cleanly", () => {
  assert.equal(getJobStatusBadgeMeta(JOB_LIFECYCLE_STATUS.APPROVED).label, "Approved");

  const companyActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.APPROVED },
    "Company",
  ).map((a) => a.action);
  assert.deepEqual(companyActions, [JOB_LIFECYCLE_ACTIONS.PUBLISH]);

  const studentActions = getAvailableJobActions(
    { lifecycle_status: JOB_LIFECYCLE_STATUS.APPROVED },
    "Student",
  );
  assert.deepEqual(studentActions, []);
});
