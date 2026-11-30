/**
 * S3-10 — Job Approval Workflow (Web Frontend Tests)
 */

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

test("S3-10 Web RBAC: REVIEW state exposes APPROVE/REQUEST_CHANGES/REJECT only to Admin/TPO/College", () => {
  const reviewJob = { _id: "j1", lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW, lifecycle_version: 2 };

  for (const reviewerRole of ["Admin", "TPO", "College"]) {
    const actions = getAvailableJobActions(reviewJob, reviewerRole).map((a) => a.action);
    assert.ok(actions.includes(JOB_LIFECYCLE_ACTIONS.APPROVE));
    assert.ok(actions.includes(JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES));
    assert.ok(actions.includes(JOB_LIFECYCLE_ACTIONS.REJECT));
  }

  for (const nonReviewerRole of ["Company", "Recruiter", "Student"]) {
    const actions = getAvailableJobActions(reviewJob, nonReviewerRole).map((a) => a.action);
    assert.equal(actions.includes(JOB_LIFECYCLE_ACTIONS.APPROVE), false);
    assert.equal(actions.includes(JOB_LIFECYCLE_ACTIONS.REQUEST_CHANGES), false);
    assert.equal(actions.includes(JOB_LIFECYCLE_ACTIONS.REJECT), false);
  }
});

test("S3-10 Web UI wiring: JobReviewActions and College/TPO ManageJob screens wire approval endpoints & version", () => {
  const reviewActionsSrc = fs.readFileSync(
    path.join(ROOT, "src/common/components/JobReviewActions.jsx"),
    "utf8",
  );
  const collegeManageSrc = fs.readFileSync(
    path.join(ROOT, "src/college/pages/ManageJob.jsx"),
    "utf8",
  );
  const tpoManageSrc = fs.readFileSync(
    path.join(ROOT, "src/tpo/pages/ManageJob.jsx"),
    "utf8",
  );

  assert.match(reviewActionsSrc, /approve-lifecycle/);
  assert.match(reviewActionsSrc, /request-changes/);
  assert.match(reviewActionsSrc, /expected_version:\s*job\.lifecycle_version/);
  assert.match(collegeManageSrc, /JobReviewActions/);
  assert.match(collegeManageSrc, /JobLifecycleModal/);
  assert.match(tpoManageSrc, /JobReviewActions/);
  assert.match(tpoManageSrc, /JobLifecycleModal/);
});
