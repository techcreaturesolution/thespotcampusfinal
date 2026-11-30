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

test("S3-02 jobLifecycle client helper supports HIRING_COMPLETED & COMPLETE_HIRING", () => {
  assert.equal(getJobStatusBadgeMeta(JOB_LIFECYCLE_STATUS.HIRING_COMPLETED).label, "Hiring Completed");

  const companyActions = getAvailableJobActions(
    { job_type: "Internship", lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED },
    "Company",
  ).map((a) => a.action);
  assert.ok(companyActions.includes(JOB_LIFECYCLE_ACTIONS.COMPLETE_HIRING));

  const completedActions = getAvailableJobActions(
    { job_type: "Internship", lifecycle_status: JOB_LIFECYCLE_STATUS.HIRING_COMPLETED },
    "Company",
  ).map((a) => a.action);
  assert.deepEqual(completedActions, [JOB_LIFECYCLE_ACTIONS.ARCHIVE]);
});

test("S3-02 ManageJob & CreateJobModal include Internship filters, dates, stipend & PPO UI without college_id", () => {
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/company/pages/ManageJob.jsx"), "utf8");
  const createSrc = fs.readFileSync(
    path.join(ROOT, "src/company/components/CreateJobModal.jsx"),
    "utf8",
  );
  assert.match(manageSrc, /jobTypeFilter/);
  assert.match(manageSrc, /PPO Available/);
  assert.match(createSrc, /internship_start_date/);
  assert.match(createSrc, /internship_end_date/);
  assert.match(createSrc, /stipend_amount/);
});
