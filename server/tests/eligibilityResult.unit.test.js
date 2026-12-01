import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import EligibilityResult, {
  ELIGIBILITY_RESULT_STATUS,
} from "../src/modules/eligibility/eligibilityResult.model.js";
import {
  computeRulesHash,
  isStoredResultCurrent,
  buildPersistableResultDoc,
  markOpportunityEligibilityResultsStale,
} from "../src/modules/eligibility/eligibilityResult.service.js";
import { BadRequestError, UnauthorizedError } from "../src/errors/customErrors.js";

const origUpdateMany = EligibilityResult.updateMany;

afterEach(() => {
  EligibilityResult.updateMany = origUpdateMany;
});

describe("S4-13 EligibilityResult Model & Schema", () => {
  it("defines expected lifecycle statuses", () => {
    assert.deepEqual(ELIGIBILITY_RESULT_STATUS, {
      ELIGIBLE: "ELIGIBLE",
      INELIGIBLE: "INELIGIBLE",
      INCOMPLETE_PROFILE: "INCOMPLETE_PROFILE",
      STALE: "STALE",
      ERROR: "ERROR",
    });
  });

  it("declares unique compound index on (institute_id, opportunity_id, student_id) and query indexes", () => {
    const indexes = EligibilityResult.schema.indexes();
    const uniqueCompound = indexes.find(
      ([fields, opts]) =>
        fields.institute_id === 1 &&
        fields.opportunity_id === 1 &&
        fields.student_id === 1 &&
        opts?.unique === true,
    );
    assert.ok(uniqueCompound, "Expected unique compound index on institute_id, opportunity_id, student_id");

    const statusIndex = indexes.find(
      ([fields]) =>
        fields.institute_id === 1 && fields.opportunity_id === 1 && fields.status === 1,
    );
    assert.ok(statusIndex, "Expected query index on institute_id, opportunity_id, status");

    const eligibleIndex = indexes.find(
      ([fields]) =>
        fields.institute_id === 1 && fields.opportunity_id === 1 && fields.eligible === 1,
    );
    assert.ok(eligibleIndex, "Expected query index on institute_id, opportunity_id, eligible");

    const studentIndex = indexes.find(
      ([fields]) => fields.institute_id === 1 && fields.student_id === 1,
    );
    assert.ok(studentIndex, "Expected query index on institute_id, student_id");
  });
});

describe("S4-13 Rules Hash & Freshness Checks", () => {
  it("computeRulesHash is deterministic and sensitive to version, active flag, and rootGroup", () => {
    const ruleSetA = {
      active: true,
      ruleSetVersion: 1,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [{ ruleId: "r1", ruleType: "CGPA", operator: "GTE", value: 7.0 }],
        groups: [],
      },
    };
    const ruleSetASame = JSON.parse(JSON.stringify(ruleSetA));
    const ruleSetBVersion = { ...ruleSetA, ruleSetVersion: 2 };
    const ruleSetCInactive = { ...ruleSetA, active: false };
    const ruleSetDChangedRule = {
      ...ruleSetA,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [{ ruleId: "r1", ruleType: "CGPA", operator: "GTE", value: 8.0 }],
        groups: [],
      },
    };

    const hashA = computeRulesHash(ruleSetA);
    assert.equal(hashA.length, 64);
    assert.equal(hashA, computeRulesHash(ruleSetASame));
    assert.notEqual(hashA, computeRulesHash(ruleSetBVersion));
    assert.notEqual(hashA, computeRulesHash(ruleSetCInactive));
    assert.notEqual(hashA, computeRulesHash(ruleSetDChangedRule));
  });

  it("isStoredResultCurrent detects stale, version mismatch, hash mismatch, and current results", () => {
    const ruleSet = {
      active: true,
      ruleSetVersion: 3,
      rootGroup: { group_id: "root", logic: "AND", rules: [], groups: [] },
    };
    const hash = computeRulesHash(ruleSet);

    assert.equal(isStoredResultCurrent(null, ruleSet), false);
    assert.equal(
      isStoredResultCurrent(
        { is_stale: true, status: "ELIGIBLE", rules_version: 3, rules_hash: hash },
        ruleSet,
      ),
      false,
    );
    assert.equal(
      isStoredResultCurrent(
        { is_stale: false, status: "STALE", rules_version: 3, rules_hash: hash },
        ruleSet,
      ),
      false,
    );
    assert.equal(
      isStoredResultCurrent(
        { is_stale: false, status: "ELIGIBLE", rules_version: 2, rules_hash: hash },
        ruleSet,
      ),
      false,
    );
    assert.equal(
      isStoredResultCurrent(
        { is_stale: false, status: "ELIGIBLE", rules_version: 3, rules_hash: "wrong-hash" },
        ruleSet,
      ),
      false,
    );
    assert.equal(
      isStoredResultCurrent(
        { is_stale: false, status: "ELIGIBLE", rules_version: 3, rules_hash: hash },
        ruleSet,
      ),
      true,
    );
  });
});

describe("S4-13 buildPersistableResultDoc & Stale Invalidation", () => {
  const instId = new mongoose.Types.ObjectId();
  const oppId = new mongoose.Types.ObjectId();
  const stuId = new mongoose.Types.ObjectId();

  it("maps evaluatedRules, failure_reasons, and metadata cleanly for ineligible student", () => {
    const ruleSet = { active: true, ruleSetVersion: 2, rootGroup: { group_id: "root", logic: "AND", rules: [], groups: [] } };
    const evalResult = {
      eligible: false,
      evaluatedAt: "2026-12-01T10:00:00.000Z",
      evaluatedRules: [
        { ruleId: "r1", ruleType: "CGPA", operator: "GTE", outcome: "PASSED", reason: "" },
        { ruleId: "r2", ruleType: "ACTIVE_BACKLOG", operator: "LTE", outcome: "FAILED", reason: "Active backlogs 2 > 0" },
        { ruleId: "r3", ruleType: "PERCENTAGE_12TH", operator: "GTE", outcome: "MISSING_DATA", reason: "12th percentage missing" },
      ],
      failedRules: [{ reason: "Active backlogs 2 > 0" }],
      missingDataRules: [{ reason: "12th percentage missing" }],
      groupTree: { group_id: "root", logic: "AND", passed: false },
    };

    const doc = buildPersistableResultDoc({
      instituteId: instId,
      opportunityId: oppId,
      studentId: stuId,
      evalResult,
      ruleSet,
      studentInstituteId: instId,
    });

    assert.equal(doc.status, ELIGIBILITY_RESULT_STATUS.INELIGIBLE);
    assert.equal(doc.eligible, false);
    assert.equal(doc.rules_version, 2);
    assert.equal(doc.rules_hash, computeRulesHash(ruleSet));
    assert.equal(doc.is_stale, false);
    assert.equal(doc.conditions.length, 3);
    assert.equal(doc.conditions[0].result, "PASS");
    assert.equal(doc.conditions[1].result, "FAIL");
    assert.equal(doc.conditions[2].result, "MISSING_DATA");
    assert.deepEqual(doc.failure_reasons, [
      "Active backlogs 2 > 0",
      "12th percentage missing",
    ]);
  });

  it("clears failure_reasons when student is eligible", () => {
    const doc = buildPersistableResultDoc({
      instituteId: instId,
      opportunityId: oppId,
      studentId: stuId,
      evalResult: {
        eligible: true,
        evaluatedRules: [{ ruleId: "r1", ruleType: "CGPA", operator: "GTE", outcome: "PASSED" }],
        failedRules: [{ reason: "should be ignored" }],
      },
    });
    assert.equal(doc.status, ELIGIBILITY_RESULT_STATUS.ELIGIBLE);
    assert.equal(doc.eligible, true);
    assert.deepEqual(doc.failure_reasons, []);
  });

  it("throws BadRequestError when required identifiers are missing", () => {
    assert.throws(
      () => buildPersistableResultDoc({ opportunityId: oppId, studentId: null, evalResult: {} }),
      BadRequestError,
    );
  });

  it("throws UnauthorizedError on cross-institute student mismatch", () => {
    const otherInst = new mongoose.Types.ObjectId();
    assert.throws(
      () =>
        buildPersistableResultDoc({
          instituteId: instId,
          opportunityId: oppId,
          studentId: stuId,
          studentInstituteId: otherInst,
          evalResult: { eligible: true },
        }),
      UnauthorizedError,
    );
  });

  it("markOpportunityEligibilityResultsStale issues updateMany with STALE status and is_stale=true", async () => {
    let capturedFilter = null;
    let capturedUpdate = null;
    EligibilityResult.updateMany = async (filter, update) => {
      capturedFilter = filter;
      capturedUpdate = update;
      return { modifiedCount: 4 };
    };

    const res = await markOpportunityEligibilityResultsStale(oppId, instId);
    assert.deepEqual(capturedFilter, { opportunity_id: oppId, institute_id: instId });
    assert.deepEqual(capturedUpdate, {
      $set: { is_stale: true, status: ELIGIBILITY_RESULT_STATUS.STALE },
    });
    assert.equal(res.modifiedCount, 4);
  });
});
