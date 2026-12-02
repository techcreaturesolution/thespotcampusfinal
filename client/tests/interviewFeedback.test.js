import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  FEEDBACK_RECOMMENDATION_OPTIONS,
  validateFeedbackForm,
} from "../src/utils/interviewFeedback.js";

describe("S7-10 Client Interview Feedback Helpers", () => {
  it("validates required feedback fields, ratings, and recommendations", () => {
    assert.equal(FEEDBACK_RECOMMENDATION_OPTIONS.length, 4);
    assert.equal(validateFeedbackForm({ strengths: "", overall_comments: "Good" }).valid, false);
    assert.equal(
      validateFeedbackForm({
        strengths: "Clear",
        overall_comments: "Good",
        category_ratings: [{ category: "TECH", rating: 6, max_rating: 5 }],
      }).valid,
      false,
    );
    assert.equal(
      validateFeedbackForm({
        strengths: "Clear",
        overall_comments: "Good",
        category_ratings: [{ category: "TECH", rating: 4, max_rating: 5 }],
      }).valid,
      true,
    );
  });
});
