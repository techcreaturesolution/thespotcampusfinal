import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  HR_RECOMMENDATION_OPTIONS,
  validateTechnicalInterviewForm,
} from "../src/utils/technicalInterviewRound.js";

describe("S7-07 Client HR Interview Helpers", () => {
  it("exposes HR recommendation options and validates HR interview config", () => {
    assert.equal(HR_RECOMMENDATION_OPTIONS.length, 4);
    assert.equal(
      validateTechnicalInterviewForm({
        title: "HR Interview Round",
        duration_minutes: 30,
        total_marks: 100,
        passing_marks: 60,
      }).valid,
      true,
    );
  });
});
