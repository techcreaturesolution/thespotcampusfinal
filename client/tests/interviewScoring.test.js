import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeWeightedPreview,
  SCORING_OUTCOME_META,
  validateCriteriaWeights,
} from "../src/utils/interviewScoring.js";

describe("S7-11 Client Interview Scoring Helpers", () => {
  it("validates criteria weights sum to 100%", () => {
    assert.equal(
      validateCriteriaWeights([{ weight: 60 }, { weight: 40 }]).valid,
      true,
    );
    assert.equal(
      validateCriteriaWeights([{ weight: 50 }, { weight: 30 }]).valid,
      false,
    );
  });

  it("computes live weighted preview for numeric and rating criteria", () => {
    const criteria = [
      { _id: "c1", min_score: 0, max_score: 10, weight: 70, min_passing_pct: 50 },
      { _id: "c2", min_score: 0, max_score: 10, weight: 30, min_passing_pct: 40 },
    ];
    const preview = computeWeightedPreview(
      criteria,
      { c1: { score: 8 }, c2: { score: 6 } },
      { passing_threshold: 65 },
    );
    assert.equal(preview.calculatedScore, 74);
    assert.equal(preview.passingResult, "PASS");
    assert.ok(SCORING_OUTCOME_META[preview.passingResult]);
  });
});
