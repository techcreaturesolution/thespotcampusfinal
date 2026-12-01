import { describe, it } from "node:test";
import assert from "node:assert/strict";

import EligibilityResult from "../src/modules/eligibility/eligibilityResult.model.js";
import {
  computeEffectiveEligibility,
  validateOverrideDecision,
  validateOverrideReason,
} from "../src/modules/eligibility/eligibilityOverride.service.js";
import { BadRequestError } from "../src/errors/customErrors.js";

describe("S4-15 Override Unit Tests — Validation, Effective Eligibility & Schema", () => {
  it("validateOverrideDecision accepts ELIGIBLE/INELIGIBLE and booleans, rejects invalid values", () => {
    assert.deepEqual(validateOverrideDecision("ELIGIBLE"), { eligible: true, status: "ELIGIBLE" });
    assert.deepEqual(validateOverrideDecision("ineligible"), { eligible: false, status: "INELIGIBLE" });
    assert.deepEqual(validateOverrideDecision(true), { eligible: true, status: "ELIGIBLE" });
    assert.deepEqual(validateOverrideDecision(false), { eligible: false, status: "INELIGIBLE" });

    assert.throws(() => validateOverrideDecision("MAYBE"), BadRequestError);
    assert.throws(() => validateOverrideDecision(""), BadRequestError);
    assert.throws(() => validateOverrideDecision(null), BadRequestError);
  });

  it("validateOverrideReason requires meaningful non-empty reason within length bounds", () => {
    assert.equal(
      validateOverrideReason("  Placement committee approved candidate exception.  "),
      "Placement committee approved candidate exception.",
    );

    assert.throws(() => validateOverrideReason(""), BadRequestError);
    assert.throws(() => validateOverrideReason("   "), BadRequestError);
    assert.throws(() => validateOverrideReason("ok"), BadRequestError);
    assert.throws(() => validateOverrideReason("yes"), BadRequestError);
    assert.throws(() => validateOverrideReason("admin"), BadRequestError);
    assert.throws(() => validateOverrideReason("override"), BadRequestError);
    assert.throws(() => validateOverrideReason("abcd"), BadRequestError);
    assert.throws(() => validateOverrideReason("a".repeat(501)), BadRequestError);
  });

  it("computeEffectiveEligibility preserves automatic_result & automatic_rejection_reasons across override directions", () => {
    const autoOnly = computeEffectiveEligibility({
      student_id: "stu-1",
      opportunity_id: "job-1",
      eligible: false,
      status: "INELIGIBLE",
      rejection_reasons: [{ condition_type: "CGPA", code: "CGPA_BELOW_REQUIRED", message: "CGPA low" }],
    });
    assert.equal(autoOnly.automatic_result.eligible, false);
    assert.equal(autoOnly.effective_result.eligible, false);
    assert.equal(autoOnly.override.active, false);
    assert.equal(autoOnly.effective_rejection_reasons.length, 1);

    const eligibleOverride = computeEffectiveEligibility({
      student_id: "stu-1",
      opportunity_id: "job-1",
      automatic_result: { eligible: false, status: "INELIGIBLE" },
      automatic_rejection_reasons: [
        { condition_type: "CGPA", code: "CGPA_BELOW_REQUIRED", message: "CGPA low" },
      ],
      override: {
        active: true,
        eligible: true,
        status: "ELIGIBLE",
        reason: "Placement committee approved exception",
        overridden_by: "admin-1",
        overridden_at: new Date("2026-12-01T10:00:00Z"),
      },
    });
    assert.equal(eligibleOverride.automatic_result.eligible, false);
    assert.equal(eligibleOverride.effective_result.eligible, true);
    assert.equal(eligibleOverride.effective_result.status, "ELIGIBLE");
    assert.deepEqual(eligibleOverride.effective_rejection_reasons, []);
    assert.equal(eligibleOverride.automatic_rejection_reasons.length, 1);

    const ineligibleOverride = computeEffectiveEligibility({
      student_id: "stu-1",
      opportunity_id: "job-1",
      automatic_result: { eligible: true, status: "ELIGIBLE" },
      automatic_rejection_reasons: [],
      override: {
        active: true,
        eligible: false,
        status: "INELIGIBLE",
        reason: "Disciplinary hold confirmed by placement office",
        overridden_by: "admin-1",
        overridden_at: new Date("2026-12-01T10:00:00Z"),
      },
    });
    assert.equal(ineligibleOverride.automatic_result.eligible, true);
    assert.equal(ineligibleOverride.effective_result.eligible, false);
    assert.equal(ineligibleOverride.effective_rejection_reasons[0].code, "MANUAL_OVERRIDE_INELIGIBLE");
  });

  it("declares active override query index on EligibilityResultSchema", () => {
    const indexes = EligibilityResult.schema.indexes();
    const overrideIdx = indexes.find(
      ([fields]) =>
        fields.institute_id === 1 &&
        fields.opportunity_id === 1 &&
        fields["override.active"] === 1,
    );
    assert.ok(overrideIdx, "Expected index on (institute_id, opportunity_id, override.active)");
  });
});
