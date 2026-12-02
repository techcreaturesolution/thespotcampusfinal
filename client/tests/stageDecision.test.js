import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DECISION_BADGE_META,
  formatExplanationChecks,
  mapStudentDecisionLabel,
} from "../src/utils/stageDecision.js";

describe("S7-12 Client Stage Decision Helpers", () => {
  it("maps candidate-visible labels safely based on publish state", () => {
    assert.equal(mapStudentDecisionLabel("PASS", false), "Under Evaluation");
    assert.equal(mapStudentDecisionLabel("PASS", true), "Passed");
    assert.equal(mapStudentDecisionLabel("FAIL", true), "Not Selected");
    assert.equal(mapStudentDecisionLabel("HOLD", true), "On Hold");
    assert.equal(mapStudentDecisionLabel("REVIEW_REQUIRED", true), "Review in Progress");
  });

  it("formats decision explanation checks with pass/fail markers", () => {
    const formatted = formatExplanationChecks([
      { code: "SCORE", label: "Overall >= 60", passed: true },
      { code: "CRIT", label: "Technical >= 50", passed: false },
    ]);
    assert.equal(formatted[0].icon, "✓");
    assert.equal(formatted[1].icon, "✗");
    assert.ok(DECISION_BADGE_META.PASS);
  });
});
