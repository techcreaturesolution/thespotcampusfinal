import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ASSIGNMENT_STRATEGY_OPTIONS,
  validateManualAssignmentForm,
} from "../src/utils/evaluatorAssignment.js";

describe("S7-08 Client Evaluator Assignment Helpers", () => {
  it("validates evaluator assignment strategies and form rules", () => {
    assert.equal(ASSIGNMENT_STRATEGY_OPTIONS.length, 4);
    assert.equal(validateManualAssignmentForm({ evaluator_id: "" }).valid, false);
    assert.equal(validateManualAssignmentForm({ evaluator_id: "u1", max_capacity: 0 }).valid, false);
    assert.equal(validateManualAssignmentForm({ evaluator_id: "u1", max_capacity: 15 }).valid, true);
  });
});
