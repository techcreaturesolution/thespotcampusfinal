import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ROUND_TYPE_OPTIONS,
  INTERVIEW_MODE_OPTIONS,
  normalizeRoundDraft,
  validateRoundDraft,
  moveRoundInList,
} from "../src/utils/roundConfig.js";

describe("S7-01 Client Round Configuration Helpers", () => {
  it("provides controlled round type and interview mode options", () => {
    assert.ok(ROUND_TYPE_OPTIONS.some((o) => o.value === "technical_interview"));
    assert.ok(ROUND_TYPE_OPTIONS.some((o) => o.value === "screening"));
    assert.ok(INTERVIEW_MODE_OPTIONS.some((o) => o.value === "video_conference"));
  });

  it("normalizes and validates round drafts accurately", () => {
    const invalid = validateRoundDraft({ round_name: "   ", round_type: "mcq" });
    assert.equal(invalid.valid, false);

    const badDuration = validateRoundDraft({ round_name: "Tech", round_type: "mcq", duration_minutes: 5000 });
    assert.equal(badDuration.valid, false);

    const valid = validateRoundDraft({
      round_name: "  System Design  ",
      round_type: "TECHNICAL_INTERVIEW",
      duration_minutes: "75",
      interview_mode: "VIDEO_CONFERENCE",
      is_eliminatory: true,
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.data.round_name, "System Design");
    assert.equal(valid.data.round_type, "technical_interview");
    assert.equal(valid.data.duration_minutes, 75);
    assert.equal(valid.data.interview_mode, "video_conference");

    const normalized = normalizeRoundDraft({ round_name: "HR" });
    assert.equal(normalized.duration_minutes, 60);
    assert.equal(normalized.active, true);
  });

  it("reorders rounds deterministically and renumbers sequences", () => {
    const list = [
      { _id: "r1", round_number: 1, round_name: "Aptitude" },
      { _id: "r2", round_number: 2, round_name: "Technical" },
      { _id: "r3", round_number: 3, round_name: "HR" },
    ];
    const movedUp = moveRoundInList(list, 2, "up");
    assert.deepEqual(
      movedUp.map((r) => [r._id, r.round_number]),
      [
        ["r1", 1],
        ["r3", 2],
        ["r2", 3],
      ],
    );
    const unchanged = moveRoundInList(list, 0, "up");
    assert.equal(unchanged, list);
  });
});
