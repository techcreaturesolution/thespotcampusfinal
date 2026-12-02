import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  SCHEDULING_STRATEGY_OPTIONS,
  validateScheduleForm,
} from "../src/utils/interviewScheduling.js";

describe("S7-09 Client Interview Scheduling Helpers", () => {
  it("validates scheduling strategies and schedule form inputs", () => {
    assert.equal(SCHEDULING_STRATEGY_OPTIONS.length, 3);
    assert.equal(validateScheduleForm({ student_id: "", scheduled_at: "2026-12-20T10:00:00Z" }).valid, false);
    assert.equal(validateScheduleForm({ student_id: "s1", scheduled_at: "" }).valid, false);
    assert.equal(
      validateScheduleForm({ student_id: "s1", scheduled_at: "2026-12-20T10:00:00Z", duration_minutes: 30 }).valid,
      true,
    );
  });
});
