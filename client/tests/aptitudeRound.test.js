import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  APTITUDE_VISIBILITY_OPTIONS,
  formatRemainingSeconds,
  validateAptitudeConfigForm,
} from "../src/utils/aptitudeRound.js";

describe("S7-02 Client Aptitude Round Helpers", () => {
  it("validates aptitude configuration rules accurately", () => {
    assert.equal(APTITUDE_VISIBILITY_OPTIONS.length, 4);
    assert.equal(validateAptitudeConfigForm({ title: "  ", duration_minutes: 30 }).valid, false);
    assert.equal(validateAptitudeConfigForm({ title: "Aptitude", duration_minutes: 0 }).valid, false);
    assert.equal(
      validateAptitudeConfigForm({ title: "Aptitude", duration_minutes: 45, total_marks: 20, passing_marks: 25 }).valid,
      false,
    );
    assert.equal(
      validateAptitudeConfigForm({
        title: "Aptitude",
        duration_minutes: 45,
        total_marks: 50,
        passing_marks: 20,
        max_attempts: 1,
      }).valid,
      true,
    );
  });

  it("formats countdown timer deterministically", () => {
    assert.equal(formatRemainingSeconds(125), "02:05");
    assert.equal(formatRemainingSeconds(-10), "00:00");
  });
});
