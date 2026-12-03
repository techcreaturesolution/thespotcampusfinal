import test, { describe } from "node:test";
import assert from "node:assert/strict";
import {
  formatVerificationLabel,
  getVerificationStatusBadgeClass,
  VERIFICATION_STATUS_OPTIONS,
} from "../src/utils/placementRecord.js";

describe("S8-10 Client Placement Verification Helpers", () => {
  test("VERIFICATION_STATUS_OPTIONS and formatting helpers work cleanly", () => {
    assert.equal(VERIFICATION_STATUS_OPTIONS.length, 5);
    assert.equal(formatVerificationLabel({ verification_status: "VERIFIED" }), "Verified");
    assert.equal(
      formatVerificationLabel({ verification_status: "REQUIRES_CORRECTION" }),
      "Requires Correction",
    );
    assert.match(getVerificationStatusBadgeClass("VERIFIED"), /emerald/);
    assert.match(getVerificationStatusBadgeClass("REQUIRES_CORRECTION"), /amber/);
    assert.match(getVerificationStatusBadgeClass("REJECTED"), /rose/);
  });
});
