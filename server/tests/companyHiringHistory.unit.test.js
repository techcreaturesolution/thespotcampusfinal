import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { HIRING_HISTORY_OUTCOMES, STATUS } from "../src/utils/constants.js";
import { validateHiringMetricsConsistency } from "../src/modules/companyHiringHistory/companyHiringHistory.model.js";
import { computeJobFunnelMetrics } from "../src/modules/companyHiringHistory/companyHiringHistory.service.js";

test("S2-07 Hiring outcome taxonomy excludes live OPEN status and restricts finalized outcomes", () => {
  const outcomes = Object.values(HIRING_HISTORY_OUTCOMES);
  assert.equal(outcomes.includes("OPEN"), false);
  assert.ok(outcomes.includes("COMPLETED"));
  assert.ok(outcomes.includes("FULFILLED"));
  assert.ok(outcomes.includes("PARTIALLY_FULFILLED"));
  assert.ok(outcomes.includes("CANCELLED"));
});

test("S2-07 validateHiringMetricsConsistency enforces funnel invariants and blocks contradictory counts", () => {
  const badJoined = validateHiringMetricsConsistency({
    openings_count: 10,
    applications_count: 50,
    selected_count: 10,
    offered_count: 10,
    joined_count: 25,
  });
  assert.equal(badJoined.valid, false);
  assert.match(badJoined.reason, /joined_count cannot exceed offered_count/);

  const badOffered = validateHiringMetricsConsistency({
    selected_count: 4,
    offered_count: 6,
    joined_count: 2,
  });
  assert.equal(badOffered.valid, false);

  const badNegative = validateHiringMetricsConsistency({ selected_count: -1 });
  assert.equal(badNegative.valid, false);

  const valid = validateHiringMetricsConsistency({
    openings_count: 10,
    applications_count: 40,
    shortlisted_count: 20,
    interviewed_count: 12,
    selected_count: 8,
    offered_count: 7,
    joined_count: 5,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized.joined_count, 5);
});

test("S2-07 computeJobFunnelMetrics accurately derives aggregate funnel counts from Job, Application, Round, Interview", () => {
  const s1 = new mongoose.Types.ObjectId();
  const s2 = new mongoose.Types.ObjectId();
  const s3 = new mongoose.Types.ObjectId();
  const s4 = new mongoose.Types.ObjectId();

  const metrics = computeJobFunnelMetrics({
    job: { job_noofposition: "3" },
    applications: [
      { student_id: s1, application_status: STATUS.ACTIVE, current_round: 2, final_result: "selected", student_decision: STATUS.ACTIVE },
      { student_id: s2, application_status: STATUS.ACTIVE, current_round: 2, final_result: "selected", student_decision: STATUS.DEACTIVE },
      { student_id: s3, application_status: STATUS.ACTIVE, current_round: 1, final_result: "rejected" },
      { student_id: s4, application_status: STATUS.DEACTIVE, current_round: 0, final_result: "pending" },
    ],
    candidateRounds: [{ student_id: s1 }, { student_id: s2 }, { student_id: s3 }],
    interviews: [{ student_id: s1 }, { student_id: s2 }],
  });

  assert.deepEqual(metrics, {
    openings_count: 3,
    applications_count: 4,
    shortlisted_count: 3,
    interviewed_count: 3,
    selected_count: 2,
    offered_count: 2,
    joined_count: 1,
  });
});
