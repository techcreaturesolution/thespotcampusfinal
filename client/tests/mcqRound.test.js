import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ROUND_TYPE_OPTIONS } from "../src/utils/roundConfig.js";
import { validateAptitudeConfigForm } from "../src/utils/aptitudeRound.js";

describe("S7-03 Client MCQ Round Support", () => {
  it("exposes MCQ round type and validates MCQ test config", () => {
    assert.ok(ROUND_TYPE_OPTIONS.some((o) => o.value === "mcq"));
    assert.equal(
      validateAptitudeConfigForm({
        title: "CS Fundamentals MCQ",
        duration_minutes: 30,
        total_marks: 40,
        passing_marks: 20,
        max_attempts: 1,
      }).valid,
      true,
    );
  });
});
