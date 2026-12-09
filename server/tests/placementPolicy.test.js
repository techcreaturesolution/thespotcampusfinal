import assert from "node:assert/strict";
import test from "node:test";
import {
  deactivatePolicy,
  evaluateStudentAgainstPolicy,
  resolveInstituteScope,
} from "../src/modules/placementPolicy/placementPolicy.service.js";

test("resolveInstituteScope throws 403 when institute context is missing", () => {
  assert.throws(() => resolveInstituteScope({ _id: "u1" }), /missing institution context/i);
});

test("evaluateStudentAgainstPolicy marks missing evidence as PENDING_VERIFICATION instead of INELIGIBLE", () => {
  const policy = {
    _id: "p1",
    current_version: 1,
    applicability_scope: "INSTITUTION",
    eligibility_rules: { combinator: "AND", min_cgpa: 7.0, max_active_backlogs: 0 },
  };
  const result = evaluateStudentAgainstPolicy(policy, { cgpa: 7.5 });
  assert.equal(result.status, "PENDING_VERIFICATION");
  assert.deepEqual(result.missing_evidence, ["active_backlogs"]);
});

test("evaluateStudentAgainstPolicy supports OR combinator and deterministic ELIGIBLE/INELIGIBLE", () => {
  const policy = {
    _id: "p2",
    current_version: 2,
    applicability_scope: "DRIVE_SPECIFIC",
    eligibility_rules: { combinator: "OR", min_cgpa: 8.0, max_active_backlogs: 0 },
  };
  const eligible = evaluateStudentAgainstPolicy(policy, { cgpa: 7.0, active_backlogs: 0 });
  assert.equal(eligible.status, "ELIGIBLE");
  assert.equal(eligible.precedence_rank, 5);

  const ineligible = evaluateStudentAgainstPolicy(policy, { cgpa: 7.0, active_backlogs: 2 });
  assert.equal(ineligible.status, "INELIGIBLE");
});

test("deactivatePolicy requires a mandatory reason", async () => {
  await assert.rejects(
    () => deactivatePolicy({ user: { institute_id: "inst1" }, policyId: "p1", reason: "" }),
    /Deactivation reason is mandatory/i,
  );
});
