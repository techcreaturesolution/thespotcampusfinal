import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatHistoryTimestamp,
  getRoundEventBadge,
} from "../src/utils/roundHistory.js";

describe("S7-14 Client Round History Helpers", () => {
  it("returns accessible badges and timezone-safe formatted timestamps", () => {
    const adv = getRoundEventBadge("CANDIDATE_ADVANCED");
    assert.equal(adv.label, "Advanced");
    assert.equal(adv.symbol, "→");

    const fallback = getRoundEventBadge("UNKNOWN");
    assert.equal(fallback.label, "Event");

    assert.equal(formatHistoryTimestamp(null), "—");
    assert.notEqual(formatHistoryTimestamp("2026-12-02T10:30:00Z"), "—");
  });
});
