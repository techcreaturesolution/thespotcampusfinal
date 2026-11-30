/**
 * Migration 012 — S3-04 Job Review Canonicalization
 *
 * Idempotently normalizes any legacy `PENDING_APPROVAL` lifecycle_status
 * records to the canonical `REVIEW` state without altering applications or history.
 */

import tbl_jobpost from "../modules/job/job.model.js";
import { JOB_LIFECYCLE_STATUS } from "../utils/constants.js";

export const id = "012_job_review_canonicalization";
export const description = "Canonicalize legacy PENDING_APPROVAL lifecycle_status to REVIEW";

export function normalizeLegacyReviewState(job) {
  if (job?.lifecycle_status === "PENDING_APPROVAL") {
    return { lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW };
  }
  return {};
}

export async function up({ dryRun = false } = {}) {
  const filter = { lifecycle_status: "PENDING_APPROVAL" };
  const matched = await tbl_jobpost.countDocuments(filter);
  if (!dryRun && matched > 0) {
    await tbl_jobpost.updateMany(filter, {
      $set: { lifecycle_status: JOB_LIFECYCLE_STATUS.REVIEW },
    });
  }
  return { matched, updated: dryRun ? 0 : matched, dryRun };
}

export async function down() {
  return { skipped: true, reason: "Non-destructive canonicalization" };
}
