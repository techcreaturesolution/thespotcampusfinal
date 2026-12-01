import { describe, it } from "node:test";
import assert from "node:assert/strict";

import EligibilityHistory, {
  ELIGIBILITY_CHANGE_SOURCE,
  ELIGIBILITY_HISTORY_EVENT_TYPES,
} from "../src/modules/eligibility/eligibilityHistory.model.js";
import {
  buildStateSnapshot,
  classifyCalculationTransition,
  sanitizeHistoryEntryForStudent,
  sanitizeHistoryMetadata,
} from "../src/modules/eligibility/eligibilityHistory.service.js";

describe("S4-16 EligibilityHistory Unit Tests — Transitions, Immutability, Privacy & Indexes", () => {
  it("classifies initial calculation, result changes, no-change recalculation, rejection reason changes, and rule changes", () => {
    const baseIneligible = {
      eligible: false,
      status: "INELIGIBLE",
      rules_version: 1,
      rules_hash: "h1",
      automatic_result: { eligible: false, status: "INELIGIBLE" },
      effective_result: { eligible: false, status: "INELIGIBLE" },
      rejection_reasons: [{ condition_type: "CGPA", code: "CGPA_BELOW_REQUIRED", message: "Low CGPA" }],
    };

    const initial = classifyCalculationTransition(null, baseIneligible);
    assert.equal(initial.event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_CALCULATED);
    assert.equal(initial.change_source, ELIGIBILITY_CHANGE_SOURCE.AUTOMATIC_CALCULATION);
    assert.equal(initial.previous_state, null);
    assert.deepEqual(initial.new_state.rejection_reason_codes, ["CGPA_BELOW_REQUIRED"]);

    const noChange = classifyCalculationTransition(baseIneligible, baseIneligible);
    assert.equal(noChange.event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_RECALCULATED);
    assert.equal(noChange.change_source, ELIGIBILITY_CHANGE_SOURCE.SYSTEM_RECALCULATION);

    const reasonAdded = classifyCalculationTransition(baseIneligible, {
      ...baseIneligible,
      rejection_reasons: [
        { condition_type: "CGPA", code: "CGPA_BELOW_REQUIRED", message: "Low CGPA" },
        { condition_type: "ACTIVE_BACKLOG", code: "ACTIVE_BACKLOG_EXCEEDED", message: "Backlogs" },
      ],
    });
    assert.equal(reasonAdded.event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.REJECTION_REASONS_CHANGED);
    assert.deepEqual(reasonAdded.previous_state.rejection_reason_codes, ["CGPA_BELOW_REQUIRED"]);
    assert.deepEqual(reasonAdded.new_state.rejection_reason_codes, [
      "CGPA_BELOW_REQUIRED",
      "ACTIVE_BACKLOG_EXCEEDED",
    ]);

    const becameEligible = classifyCalculationTransition(baseIneligible, {
      eligible: true,
      status: "ELIGIBLE",
      rules_version: 1,
      rules_hash: "h1",
      automatic_result: { eligible: true, status: "ELIGIBLE" },
      effective_result: { eligible: true, status: "ELIGIBLE" },
      rejection_reasons: [],
    });
    assert.equal(becameEligible.event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_RESULT_CHANGED);
    assert.equal(becameEligible.change_source, ELIGIBILITY_CHANGE_SOURCE.STUDENT_DATA_CHANGE);

    const ruleChangeBecameIneligible = classifyCalculationTransition(
      {
        eligible: true,
        status: "ELIGIBLE",
        rules_version: 1,
        rules_hash: "h1",
        rejection_reasons: [],
      },
      {
        ...baseIneligible,
        rules_version: 2,
        rules_hash: "h2",
      },
    );
    assert.equal(
      ruleChangeBecameIneligible.event_type,
      ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_RESULT_CHANGED,
    );
    assert.equal(
      ruleChangeBecameIneligible.change_source,
      ELIGIBILITY_CHANGE_SOURCE.ELIGIBILITY_RULE_CHANGE,
    );
  });

  it("sanitizes sensitive metadata and student-facing history entries", () => {
    const cleanMeta = sanitizeHistoryMetadata({
      token: "secret-jwt",
      password: "pw",
      authorization: "Bearer xyz",
      request_id: "req-123",
    });
    assert.deepEqual(cleanMeta, { request_id: "req-123" });

    const studentSafe = sanitizeHistoryEntryForStudent({
      opportunity_id: "job-1",
      student_id: "stu-1",
      event_type: ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_CREATED,
      change_source: ELIGIBILITY_CHANGE_SOURCE.MANUAL_OVERRIDE,
      previous_state: buildStateSnapshot({ eligible: false, status: "INELIGIBLE" }),
      new_state: buildStateSnapshot({ eligible: true, status: "ELIGIBLE" }),
      rules_version: 2,
      reason: "Approved by committee",
      actor_type: "HUMAN",
      actor_id: "internal-admin-id",
      metadata: { internal: true },
      performed_at: new Date("2026-12-01T10:00:00Z"),
    });
    assert.equal("actor_id" in studentSafe, false);
    assert.equal("metadata" in studentSafe, false);
    assert.equal(studentSafe.event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_CREATED);
  });

  it("declares immutability middleware and required compound/idempotency indexes", async () => {
    await assert.rejects(() => EligibilityHistory.updateOne({}, { reason: "tamper" }), /immutable/i);
    await assert.rejects(() => EligibilityHistory.deleteMany({}), /immutable/i);
    await assert.rejects(() => EligibilityHistory.findOneAndUpdate({}, { reason: "tamper" }), /immutable/i);

    const indexes = EligibilityHistory.schema.indexes();
    const stuIdx = indexes.find(
      ([f]) => f.institute_id === 1 && f.opportunity_id === 1 && f.student_id === 1 && f.performed_at === -1,
    );
    const evtIdx = indexes.find(
      ([f]) => f.institute_id === 1 && f.opportunity_id === 1 && f.event_type === 1 && f.performed_at === -1,
    );
    const allStuIdx = indexes.find(
      ([f]) => f.institute_id === 1 && f.student_id === 1 && f.performed_at === -1,
    );
    const keyIdx = indexes.find(
      ([f, o]) => f.institute_id === 1 && f.event_key === 1 && o?.unique === true,
    );
    assert.ok(stuIdx, "Expected (institute_id, opportunity_id, student_id, performed_at) index");
    assert.ok(evtIdx, "Expected (institute_id, opportunity_id, event_type, performed_at) index");
    assert.ok(allStuIdx, "Expected (institute_id, student_id, performed_at) index");
    assert.ok(keyIdx, "Expected unique partial index on (institute_id, event_key)");
  });
});
