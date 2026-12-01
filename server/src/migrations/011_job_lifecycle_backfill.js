/**
 * Migration 011 — S3-01 Job Lifecycle Backfill
 *
 * Idempotently backfills existing `tbl_jobpost` records with:
 * - `lifecycle_status` (mapped from legacy `job_status`: "0" -> CLOSED, "1" -> PUBLISHED)
 * - `lifecycle_version` (1 if missing)
 * - `institute_id` (from `job_college[0].job_college_id` when missing)
 * - `application_deadline` (parsed from legacy `job_reg_end_date` when valid)
 */

import tbl_jobpost from "../modules/job/job.model.js";
import { JOB_LIFECYCLE_STATUS, STATUS } from "../utils/constants.js";

export const id = "011_job_lifecycle_backfill";
export const description = "Backfill lifecycle_status, lifecycle_version, institute_id, and application_deadline on existing jobs";

export function isAmbiguousLegacyInstituteMapping(job) {
  if (!job || job.institute_id) return false;
  const jobCollegeCount = Array.isArray(job.job_college) ? job.job_college.length : 0;
  const approvedCount = Array.isArray(job.approved_colleges) ? job.approved_colleges.length : 0;
  return jobCollegeCount > 1 || (jobCollegeCount === 0 && approvedCount > 1);
}

export function deriveJobBackfillUpdate(job) {
  const updates = {};

  if (!job.lifecycle_status) {
    updates.lifecycle_status =
      job.job_status === STATUS.DEACTIVE
        ? JOB_LIFECYCLE_STATUS.CLOSED
        : JOB_LIFECYCLE_STATUS.PUBLISHED;
  }

  if (!job.lifecycle_version || job.lifecycle_version < 1) {
    updates.lifecycle_version = 1;
  }

  if (!job.institute_id) {
    const jobCollegeCount = Array.isArray(job.job_college) ? job.job_college.length : 0;
    const approvedCount = Array.isArray(job.approved_colleges) ? job.approved_colleges.length : 0;

    if (jobCollegeCount === 1 && job.job_college[0]?.job_college_id) {
      updates.institute_id = job.job_college[0].job_college_id;
    } else if (jobCollegeCount === 0 && approvedCount === 1 && job.approved_colleges[0]) {
      updates.institute_id = job.approved_colleges[0];
    }
  }

  if (!job.application_deadline && job.job_reg_end_date) {
    const parsed = new Date(job.job_reg_end_date);
    if (!Number.isNaN(parsed.getTime())) {
      updates.application_deadline = parsed;
    }
  }

  return updates;
}

export async function up({ dryRun = false } = {}) {
  const cursor = tbl_jobpost
    .find({
      $or: [
        { lifecycle_status: { $exists: false } },
        { lifecycle_status: null },
        { lifecycle_version: { $exists: false } },
        { institute_id: { $exists: false } },
        { institute_id: null },
      ],
    })
    .lean();

  let scanned = 0;
  let updated = 0;
  let skipped = 0;
  let ambiguous = 0;

  for (const job of await cursor) {
    scanned += 1;
    if (isAmbiguousLegacyInstituteMapping(job)) {
      ambiguous += 1;
    }
    const setFields = deriveJobBackfillUpdate(job);
    if (Object.keys(setFields).length === 0) {
      skipped += 1;
      continue;
    }

    if (!dryRun) {
      await tbl_jobpost.updateOne({ _id: job._id }, { $set: setFields });
    }
    updated += 1;
  }

  return { id, scanned, updated, skipped, ambiguous, dryRun };
}

export async function down() {
  // Non-destructive rollback: keeps existing job_status intact
  return { skipped: true, reason: "Non-destructive migration preserves existing jobs" };
}
