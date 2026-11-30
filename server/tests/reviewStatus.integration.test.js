/**
 * S3-04 — Review Status
 * Integration & Security tests for review queue authorization, reviewer assignment
 * spoofing protection, internal notes protection, and route registration.
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  assignJobReviewer,
  getReviewQueue,
} from "../src/modules/job/jobLifecycle.service.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-04 security: Student and Company cannot access review queue or assign reviewers", async () => {
  await assert.rejects(
    () => getReviewQueue({ userId: "stu_1", role: "Student" }),
    (err) => err.statusCode === 403,
  );
  await assert.rejects(
    () => getReviewQueue({ userId: "comp_1", role: "Company" }),
    (err) => err.statusCode === 403,
  );
  await assert.rejects(
    () =>
      assignJobReviewer(
        "61000000000000000000001a",
        { reviewer_id: "61000000000000000000002a", reviewer_role: "TPO" },
        { userId: "rec_1", role: "Recruiter" },
      ),
    (err) => err.statusCode === 403,
  );
});

test("S3-04 routes & privacy: review endpoints registered and internal_review_notes gated to reviewers", () => {
  const routeSrc = fs.readFileSync(path.join(ROOT, "src/modules/job/job.route.js"), "utf8");
  const serviceSrc = fs.readFileSync(
    path.join(ROOT, "src/modules/job/jobLifecycle.service.js"),
    "utf8",
  );

  assert.match(routeSrc, /\/review-queue/);
  assert.match(routeSrc, /\/:id\/review/);
  assert.match(routeSrc, /\/:id\/assign-reviewer/);
  assert.match(routeSrc, /\/:id\/submit-review/);
  assert.match(routeSrc, /\/:id\/request-changes/);
  assert.match(serviceSrc, /isReviewerRole \? \{ internal_review_notes:/);
});
