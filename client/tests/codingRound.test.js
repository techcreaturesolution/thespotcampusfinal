import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CODING_LANGUAGE_OPTIONS,
  validateCodingConfigForm,
} from "../src/utils/codingRound.js";

describe("S7-04 Client Coding Round Helpers", () => {
  it("validates coding configuration form and supported languages", () => {
    assert.ok(CODING_LANGUAGE_OPTIONS.some((l) => l.value === "python"));
    assert.equal(validateCodingConfigForm({ title: "", duration_minutes: 60, allowed_languages: ["python"] }).valid, false);
    assert.equal(validateCodingConfigForm({ title: "Coding", duration_minutes: 60, allowed_languages: [] }).valid, false);
    assert.equal(
      validateCodingConfigForm({
        title: "DSA Round",
        duration_minutes: 90,
        allowed_languages: ["python", "cpp"],
        submission_limit_per_problem: 5,
      }).valid,
      true,
    );
  });
});
