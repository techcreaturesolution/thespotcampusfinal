import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { evaluateEligibilityRuleSet } from "../src/modules/eligibility/eligibilityRule.engine.js";
import { REJECTION_REASON_CODES } from "../src/modules/eligibility/rejectionReason.service.js";
import EligibilityResult from "../src/modules/eligibility/eligibilityResult.model.js";
import {
  persistEligibilityResult,
  getStoredEligibilityResult,
} from "../src/modules/eligibility/eligibilityResult.service.js";
import Job from "../src/modules/job/job.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import {
  getOpportunityEligibilityResults,
  getStudentOpportunityEligibilityResult,
} from "../src/modules/eligibility/eligibilityRule.service.js";
import { NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origFindOne = EligibilityResult.findOne;
const origFindOneAndUpdate = EligibilityResult.findOneAndUpdate;
const origJobFindById = Job.findById;
const origRuleSetFindOne = EligibilityRuleSet.findOne;

afterEach(() => {
  EligibilityResult.findOne = origFindOne;
  EligibilityResult.findOneAndUpdate = origFindOneAndUpdate;
  Job.findById = origJobFindById;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
});

describe("S4-14 Integration — S4-12 -> Rejection Reasons -> S4-13 Storage & Recalculation", () => {
  const instId = new mongoose.Types.ObjectId();
  const oppId = new mongoose.Types.ObjectId();
  const stuId = new mongoose.Types.ObjectId();

  it("persists structured rejection reasons and clears them on recalculation when student becomes eligible", async () => {
    const store = new Map();

    EligibilityResult.findOne = (filter) => {
      const key = `${filter.opportunity_id}:${filter.student_id}`;
      return {
        select: () => ({ lean: async () => store.get(key) || null }),
        lean: async () => store.get(key) || null,
      };
    };

    EligibilityResult.findOneAndUpdate = async (filter, update) => {
      const key = `${filter.opportunity_id}:${filter.student_id}`;
      const record = { _id: new mongoose.Types.ObjectId(), ...update.$set };
      store.set(key, record);
      return record;
    };

    const ruleSet = {
      active: true,
      ruleSetVersion: 1,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [{ rule_id: "r-cgpa", rule_type: "CGPA", operator: "GTE", value: 7.0 }],
        groups: [],
      },
    };

    // Step 1: Student has CGPA 6.5 -> INELIGIBLE
    const eval1 = evaluateEligibilityRuleSet(ruleSet, {
      studentId: String(stuId),
      institute: { id: String(instId) },
      academic: { cgpa: 6.5 },
    });
    assert.equal(eval1.eligible, false);
    assert.equal(eval1.rejection_reasons[0].code, REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED);

    await persistEligibilityResult({
      instituteId: instId,
      opportunityId: oppId,
      studentId: stuId,
      evalResult: eval1,
      ruleSet,
    });

    const stored1 = await getStoredEligibilityResult(oppId, stuId, {
      instituteId: instId,
      currentRuleSet: ruleSet,
    });
    assert.equal(stored1.eligible, false);
    assert.equal(stored1.rejection_reasons.length, 1);
    assert.equal(stored1.rejection_reasons[0].code, REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED);

    // Step 2: Student updates CGPA to 7.5 -> Recalculate -> ELIGIBLE, reasons cleared
    const eval2 = evaluateEligibilityRuleSet(ruleSet, {
      studentId: String(stuId),
      institute: { id: String(instId) },
      academic: { cgpa: 7.5 },
    });
    assert.equal(eval2.eligible, true);
    assert.deepEqual(eval2.rejection_reasons, []);

    await persistEligibilityResult({
      instituteId: instId,
      opportunityId: oppId,
      studentId: stuId,
      evalResult: eval2,
      ruleSet,
    });

    const stored2 = await getStoredEligibilityResult(oppId, stuId, {
      instituteId: instId,
      currentRuleSet: ruleSet,
    });
    assert.equal(stored2.eligible, true);
    assert.deepEqual(stored2.rejection_reasons, []);
    assert.deepEqual(stored2.failure_reasons, []);

    // Step 3: Rule updated to CGPA >= 8.0 -> Recalculate -> INELIGIBLE with new reason
    const ruleSetV2 = {
      active: true,
      ruleSetVersion: 2,
      rootGroup: {
        group_id: "root",
        logic: "AND",
        rules: [{ rule_id: "r-cgpa", rule_type: "CGPA", operator: "GTE", value: 8.0 }],
        groups: [],
      },
    };
    const eval3 = evaluateEligibilityRuleSet(ruleSetV2, {
      studentId: String(stuId),
      institute: { id: String(instId) },
      academic: { cgpa: 7.5 },
    });
    await persistEligibilityResult({
      instituteId: instId,
      opportunityId: oppId,
      studentId: stuId,
      evalResult: eval3,
      ruleSet: ruleSetV2,
    });

    const stored3 = await getStoredEligibilityResult(oppId, stuId, {
      instituteId: instId,
      currentRuleSet: ruleSetV2,
    });
    assert.equal(stored3.eligible, false);
    assert.equal(stored3.rejection_reasons[0].code, REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED);
    assert.equal(stored3.rejection_reasons[0].required_value, 8.0);
  });
});

describe("S4-14 Authorization & Student Privacy", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();

  it("allows Institute A user to read Institute A student rejection reasons and blocks Institute B", async () => {
    Job.findById = () => ({
      lean: async () => ({ _id: jobId, institute_id: instA }),
    });
    EligibilityRuleSet.findOne = () => ({ lean: async () => null });
    EligibilityResult.findOne = () => ({
      lean: async () => ({
        opportunity_id: jobId,
        student_id: stuA,
        institute_id: instA,
        eligible: false,
        status: "INELIGIBLE",
        rejection_reasons: [
          {
            condition_type: "CGPA",
            code: REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED,
            message: "CGPA (6.4) is below the required minimum (7).",
          },
        ],
      }),
    });

    const allowed = await getStudentOpportunityEligibilityResult(String(jobId), String(stuA), {
      role: "College",
      userId: String(instA),
      instituteId: String(instA),
    });
    assert.equal(allowed.rejection_reasons[0].code, REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED);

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

  it("blocks student from viewing another student's rejection reasons and sanitizes own view", async () => {
    Job.findById = () => ({
      lean: async () => ({ _id: jobId, institute_id: instA }),
    });
    EligibilityRuleSet.findOne = () => ({ lean: async () => null });
    EligibilityResult.findOne = () => ({
      lean: async () => ({
        opportunity_id: jobId,
        student_id: stuA,
        institute_id: instA,
        eligible: false,
        status: "INELIGIBLE",
        group_tree: { groupId: "root", rules: [{ ruleId: "internal-id" }] },
        conditions: [{ ruleId: "internal-id", condition: "CGPA", operator: "GTE", result: "FAIL" }],
        rejection_reasons: [
          {
            condition_type: "CGPA",
            code: REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED,
            message: "CGPA (6.4) is below the required minimum (7).",
          },
        ],
      }),
    });

    await assert.rejects(
      () =>
        getStudentOpportunityEligibilityResult(String(jobId), String(stuB), {
          role: "Student",
          userId: String(stuA),
          instituteId: String(instA),
        }),
      UnauthorizedError,
    );

    const ownView = await getStudentOpportunityEligibilityResult(String(jobId), String(stuA), {
      role: "Student",
      userId: String(stuA),
      instituteId: String(instA),
    });
    assert.equal("group_tree" in ownView, false);
    assert.equal("conditions" in ownView, false);
    assert.equal(ownView.rejection_reasons[0].code, REJECTION_REASON_CODES.CGPA_BELOW_REQUIRED);
  });
});
