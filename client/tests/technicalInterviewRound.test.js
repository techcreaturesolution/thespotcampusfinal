import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  INTERVIEW_FORMAT_OPTIONS,
  INTERVIEW_RECOMMENDATION_OPTIONS,
  validateTechnicalInterviewForm,
} from "../src/utils/technicalInterviewRound.js";

describe("S7-06 Client Technical Interview Helpers", () => {
  it("validates technical interview form, formats, and recommendations", () => {
    assert.equal(INTERVIEW_FORMAT_OPTIONS.length, 3);
    assert.equal(INTERVIEW_RECOMMENDATION_OPTIONS.length, 4);
    assert.equal(validateTechnicalInterviewForm({ title: "", duration_minutes: 45 }).valid, false);
    assert.equal(validateTechnicalInterviewForm({ title: "Tech", duration_minutes: 0 }).valid, false);
    assert.equal(
      validateTechnicalInterviewForm({ title: "SDE Tech Interview", duration_minutes: 45, total_marks: 100, passing_marks: 50 }).valid,
      true,
    );
  });
});
