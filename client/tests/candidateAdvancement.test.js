import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ADVANCEMENT_STATUS_META,
  formatStudentAdvancementNextStep,
} from "../src/utils/candidateAdvancement.js";

describe("S7-13 Client Candidate Advancement Helpers", () => {
  it("formats student-safe advancement next steps accurately", () => {
    assert.equal(
      formatStudentAdvancementNextStep({
        status: "ADVANCED",
        to_round_number: 3,
        scheduling_required: true,
        is_terminal_selection: false,
      }),
      "Advanced to Round 3 (Interview scheduling pending)",
    );
    assert.equal(
      formatStudentAdvancementNextStep({
        status: "ADVANCED",
        is_terminal_selection: true,
      }),
      "Final selection confirmed",
    );
    assert.ok(ADVANCEMENT_STATUS_META.ADVANCED);
  });
});
