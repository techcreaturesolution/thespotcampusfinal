import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  buildOverridePayload,
  canManageEligibilityOverrides,
  ELIGIBILITY_RESULT_META,
  formatEligibilityReasons,
  getEligibilityBadgeMeta,
  sanitizeStudentEligibilityDisplay,
} from "../src/utils/eligibilityOperations.js";
import { validateCgpaConditionInput } from "../src/utils/cgpaEligibility.js";
import { validateBatchConditionInput } from "../src/utils/batchEligibility.js";

const SRC_ROOT = path.resolve(import.meta.dirname, "../src");

describe("S4-12..S4-16 Client Eligibility Operations & UI Wiring", () => {
  it("S4-12/S4-13: wires single evaluation, bulk evaluation, double-submit guards, filters, pagination, and stale badges", () => {
    const pageSrc = fs.readFileSync(
      path.join(SRC_ROOT, "common/components/JobEligibilityOperationsPage.jsx"),
      "utf8",
    );
    assert.match(pageSrc, /\/jobs\/\$\{jobId\}\/eligibility\/evaluate/);
    assert.match(pageSrc, /\/jobs\/\$\{jobId\}\/eligibility\/evaluate-bulk/);
    assert.match(pageSrc, /\/jobs\/\$\{jobId\}\/eligibility\/results/);
    assert.match(pageSrc, /evaluatingSingle/);
    assert.match(pageSrc, /evaluatingBulk/);
    assert.match(pageSrc, /is_stale/);
    assert.match(pageSrc, /totalPages/);

    assert.equal(getEligibilityBadgeMeta("INCOMPLETE_PROFILE").label, "Incomplete Profile");
    assert.ok(ELIGIBILITY_RESULT_META.ELIGIBLE);
    assert.ok(ELIGIBILITY_RESULT_META.INELIGIBLE);
  });

  it("S4-14: formats backend rejection reasons and sanitizes student-facing eligibility output", () => {
    const rawBackendResult = {
      status: "INELIGIBLE",
      eligible: false,
      evaluated_at: "2026-12-02T10:00:00Z",
      rejection_reasons: ["CGPA requirement not met", "Missing skill: React"],
      missing_fields: ["cgpa"],
      internal_actor_id: "secret-admin-id",
      override_reason: "Internal only",
    };

    const parsed = formatEligibilityReasons(rawBackendResult);
    assert.deepEqual(parsed.reasons, ["CGPA requirement not met", "Missing skill: React"]);
    assert.deepEqual(parsed.missingFields, ["cgpa"]);

    const sanitized = sanitizeStudentEligibilityDisplay(rawBackendResult);
    assert.equal(sanitized.status, "INELIGIBLE");
    assert.equal(sanitized.eligible, false);
    assert.equal(sanitized.internal_actor_id, undefined);
    assert.equal(sanitized.override_reason, undefined);

    const cardSrc = fs.readFileSync(
      path.join(SRC_ROOT, "common/components/StudentEligibilityResultCard.jsx"),
      "utf8",
    );
    assert.match(cardSrc, /studentView/);
  });

  it("S4-15: enforces override role permissions, mandatory reason validation, confirmation, and revert wiring", () => {
    assert.equal(canManageEligibilityOverrides("TPO"), true);
    assert.equal(canManageEligibilityOverrides("College"), true);
    assert.equal(canManageEligibilityOverrides("Admin"), true);
    assert.equal(canManageEligibilityOverrides("Student"), false);

    assert.equal(buildOverridePayload({ decision: "ELIGIBLE", reason: "ok" }).valid, false);
    const valid = buildOverridePayload({
      decision: "ELIGIBLE",
      reason: "Approved by placement committee",
      comment: "Verified transcript",
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.payload.eligible, true);
    assert.equal(valid.payload.comment, "Verified transcript");

    const modalSrc = fs.readFileSync(
      path.join(SRC_ROOT, "common/components/EligibilityOverrideModal.jsx"),
      "utf8",
    );
    assert.match(modalSrc, /\/jobs\/\$\{jobId\}\/eligibility\/overrides\/\$\{studentId\}/);
    assert.match(modalSrc, /customFetch\.delete/);
    assert.match(modalSrc, /Automatic Result/);
    assert.match(modalSrc, /Manual Override/);
    assert.match(modalSrc, /Effective Result/);
  });

  it("S4-16: wires opportunity & student eligibility history timeline with pagination, filters, and empty/error states", () => {
    const histSrc = fs.readFileSync(
      path.join(SRC_ROOT, "common/components/EligibilityHistoryTimeline.jsx"),
      "utf8",
    );
    assert.match(histSrc, /\/jobs\/\$\{jobId\}\/eligibility\/history/);
    assert.match(histSrc, /No eligibility history events found/);
    assert.match(histSrc, /Retry/);
    assert.match(histSrc, /actor_role/);
    assert.match(histSrc, /rule_version/);
  });

  it("Regression: preserves S4-02..S4-11 rule builder helpers and App/ManageJob wiring", () => {
    assert.equal(validateCgpaConditionInput({ operator: "GTE", value: "7.5" }), null);
    assert.equal(validateBatchConditionInput({ operator: "IN", selectedBatches: ["2026"] }), null);

    const appSrc = fs.readFileSync(path.join(SRC_ROOT, "App.jsx"), "utf8");
    assert.match(appSrc, /jobs\/:id\/eligibility/);

    const manageJobSrc = fs.readFileSync(path.join(SRC_ROOT, "tpo/pages/ManageJob.jsx"), "utf8");
    assert.match(manageJobSrc, /\/dashboard\/jobs\/\$\{job\._id\}\/eligibility/);
  });
});
