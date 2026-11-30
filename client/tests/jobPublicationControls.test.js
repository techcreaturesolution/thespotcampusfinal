/**
 * S3-11 — Job Publication Controls (Web Frontend Tests)
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  getAvailableJobActions,
} from "../src/utils/jobLifecycle.js";

test("S3-11 Web UI actions: PUBLISHED exposes Unpublish/Pause with confirmation, PAUSED exposes Republish/Resume", () => {
  const publishedJob = { _id: "j1", lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED };
  const pausedJob = { _id: "j2", lifecycle_status: JOB_LIFECYCLE_STATUS.PAUSED };

  const pubActions = getAvailableJobActions(publishedJob, "Company");
  const pauseAction = pubActions.find((a) => a.action === JOB_LIFECYCLE_ACTIONS.PAUSE);
  assert.ok(pauseAction);
  assert.ok(pauseAction.confirmMessage);
  assert.equal(pubActions.some((a) => a.action === JOB_LIFECYCLE_ACTIONS.PUBLISH), false);

  const pausedActions = getAvailableJobActions(pausedJob, "Company");
  const resumeAction = pausedActions.find((a) => a.action === JOB_LIFECYCLE_ACTIONS.RESUME);
  assert.ok(resumeAction);
  assert.match(resumeAction.label, /Republish/i);

  // Student and TPO do not get Company publication controls
  assert.equal(getAvailableJobActions(publishedJob, "Student").length, 0);
  assert.equal(
    getAvailableJobActions(pausedJob, "TPO").some((a) => a.action === JOB_LIFECYCLE_ACTIONS.RESUME),
    false,
  );
});
