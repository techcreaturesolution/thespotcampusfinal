import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import EligibilityResult, {
  ELIGIBILITY_RESULT_STATUS,
} from "../src/modules/eligibility/eligibilityResult.model.js";
import {
  persistEligibilityResult,
  persistBulkEligibilityResults,
  getStoredEligibilityResult,
  getStoredEligibilityResults,
  computeRulesHash,
} from "../src/modules/eligibility/eligibilityResult.service.js";
import Job from "../src/modules/job/job.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import Student from "../src/modules/student/student.model.js";
import {
  getOpportunityEligibilityResults,
  getStudentOpportunityEligibilityResult,
} from "../src/modules/eligibility/eligibilityRule.service.js";
import { up as runIndexMigration } from "../src/migrations/013_eligibility_result_indexes.js";
import { NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origFindOne = EligibilityResult.findOne;
const origFindOneAndUpdate = EligibilityResult.findOneAndUpdate;
const origBulkWrite = EligibilityResult.bulkWrite;
const origFind = EligibilityResult.find;
const origCountDocuments = EligibilityResult.countDocuments;
const origSyncIndexes = EligibilityResult.syncIndexes;
const origJobFindById = Job.findById;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origStudentFindOne = Student.findOne;

afterEach(() => {
  EligibilityResult.findOne = origFindOne;
  EligibilityResult.findOneAndUpdate = origFindOneAndUpdate;
  EligibilityResult.bulkWrite = origBulkWrite;
  EligibilityResult.find = origFind;
  EligibilityResult.countDocuments = origCountDocuments;
  EligibilityResult.syncIndexes = origSyncIndexes;
  Job.findById = origJobFindById;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  Student.findOne = origStudentFindOne;
});

describe("S4-13 Persistence & BulkWrite Integration", () => {
  const instId = new mongoose.Types.ObjectId();
  const oppId = new mongoose.Types.ObjectId();
  const stuId1 = new mongoose.Types.ObjectId();
  const stuId2 = new mongoose.Types.ObjectId();

  it("persistEligibilityResult upserts by (institute_id, opportunity_id, student_id) and handles Eligible <-> Ineligible recalculation", async () => {
    const store = new Map();

    EligibilityResult.findOne = (filter) => ({
      select: () => ({
        lean: async () => store.get(`${filter.opportunity_id}:${filter.student_id}`) || null,
      }),
    });

    EligibilityResult.findOneAndUpdate = async (filter, update, opts) => {
      assert.equal(opts.upsert, true);
      assert.equal(opts.new, true);
      const key = `${filter.opportunity_id}:${filter.student_id}`;
      const record = { _id: new mongoose.Types.ObjectId(), ...update.$set };
      store.set(key, record);
      return record;
    };

    const ruleSet = { active: true, ruleSetVersion: 1, rootGroup: { group_id: "root", logic: "AND", rules: [], groups: [] } };

    const first = await persistEligibilityResult({
      instituteId: instId,
      opportunityId: oppId,
      studentId: stuId1,
      evalResult: { eligible: false, failedRules: [{ reason: "CGPA below 7" }] },
      ruleSet,
    });
    assert.equal(first.status, ELIGIBILITY_RESULT_STATUS.INELIGIBLE);
    assert.equal(first.eligible, false);

    const second = await persistEligibilityResult({
      instituteId: instId,
      opportunityId: oppId,
      studentId: stuId1,
      evalResult: { eligible: true },
      ruleSet,
    });
    assert.equal(second.status, ELIGIBILITY_RESULT_STATUS.ELIGIBLE);
    assert.equal(second.eligible, true);
    assert.deepEqual(second.failure_reasons, []);
    assert.equal(store.size, 1);
  });

  it("persistBulkEligibilityResults batches upserts via bulkWrite without per-student round trips", async () => {
    let capturedOps = null;
    let capturedOpts = null;

    EligibilityResult.bulkWrite = async (ops, opts) => {
      capturedOps = ops;
      capturedOpts = opts;
      return { upsertedCount: ops.length, modifiedCount: 0, matchedCount: 0 };
    };

    const emptyRes = await persistBulkEligibilityResults({
      instituteId: instId,
      opportunityId: oppId,
      evaluations: [],
    });
    assert.equal(emptyRes.upsertedCount, 0);
    assert.equal(capturedOps, null);

    const bulkRes = await persistBulkEligibilityResults({
      instituteId: instId,
      opportunityId: oppId,
      evaluations: [
        { student_id: stuId1, eligible: true },
        { student_id: stuId2, eligible: false, failedRules: [{ reason: "Backlog > 0" }] },
      ],
      ruleSet: { active: true, ruleSetVersion: 2, rootGroup: { group_id: "root", logic: "AND", rules: [], groups: [] } },
    });

    assert.equal(bulkRes.upsertedCount, 2);
    assert.equal(capturedOpts.ordered, false);
    assert.equal(capturedOps.length, 2);
    assert.equal(capturedOps[0].updateOne.upsert, true);
    assert.equal(capturedOps[0].updateOne.filter.student_id, stuId1);
    assert.equal(capturedOps[1].updateOne.update.$set.status, ELIGIBILITY_RESULT_STATUS.INELIGIBLE);
  });

  it("getStoredEligibilityResult and getStoredEligibilityResults annotate is_current", async () => {
    const ruleSet = { active: true, ruleSetVersion: 2, rootGroup: { group_id: "root", logic: "AND", rules: [], groups: [] } };
    const currentHash = computeRulesHash(ruleSet);

    EligibilityResult.findOne = () => ({
      lean: async () => ({
        opportunity_id: oppId,
        student_id: stuId1,
        status: ELIGIBILITY_RESULT_STATUS.ELIGIBLE,
        eligible: true,
        rules_version: 2,
        rules_hash: currentHash,
        is_stale: false,
      }),
    });

    const single = await getStoredEligibilityResult(oppId, stuId1, {
      instituteId: instId,
      currentRuleSet: ruleSet,
    });
    assert.equal(single.is_current, true);

    EligibilityResult.find = () => ({
      sort: () => ({
        skip: () => ({
          limit: () => ({
            lean: async () => [
              {
                student_id: stuId1,
                status: ELIGIBILITY_RESULT_STATUS.ELIGIBLE,
                eligible: true,
                rules_version: 2,
                rules_hash: currentHash,
                is_stale: false,
              },
              {
                student_id: stuId2,
                status: ELIGIBILITY_RESULT_STATUS.STALE,
                eligible: false,
                rules_version: 1,
                rules_hash: "old-hash",
                is_stale: true,
              },
            ],
          }),
        }),
      }),
    });
    EligibilityResult.countDocuments = async () => 2;

    const list = await getStoredEligibilityResults(oppId, {
      instituteId: instId,
      currentRuleSet: ruleSet,
    });
    assert.equal(list.total, 2);
    assert.equal(list.results[0].is_current, true);
    assert.equal(list.results[1].is_current, false);
  });
});

describe("S4-13 Service Authorization, Institute Isolation & Migration", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();
  const stuId1 = new mongoose.Types.ObjectId();
  const stuId2 = new mongoose.Types.ObjectId();

  it("blocks cross-institute access on getOpportunityEligibilityResults", async () => {
    Job.findById = () => ({
      lean: async () => ({ _id: jobId, institute_id: instA }),
    });

    await assert.rejects(
      () =>
        getOpportunityEligibilityResults(
          String(jobId),
          { role: "College", userId: String(instB), instituteId: String(instB) },
          {},
        ),
      NotFoundError,
    );
  });

  it("enforces student self-only access on getStudentOpportunityEligibilityResult", async () => {
    Job.findById = () => ({
      lean: async () => ({ _id: jobId, institute_id: instA }),
    });

    await assert.rejects(
      () =>
        getStudentOpportunityEligibilityResult(
          String(jobId),
          String(stuId2),
          { role: "Student", userId: String(stuId1), instituteId: String(instA) },
        ),
      UnauthorizedError,
    );
  });

  it("migration 013_eligibility_result_indexes calls syncIndexes", async () => {
    let called = false;
    EligibilityResult.syncIndexes = async () => {
      called = true;
    };
    await runIndexMigration();
    assert.equal(called, true);
  });
});
