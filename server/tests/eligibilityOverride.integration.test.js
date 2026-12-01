import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import EligibilityResult from "../src/modules/eligibility/eligibilityResult.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  createEligibilityOverride,
  getEligibilityWithOverride,
  revertEligibilityOverride,
} from "../src/modules/eligibility/eligibilityOverride.service.js";
import { persistEligibilityResult } from "../src/modules/eligibility/eligibilityResult.service.js";
import { evaluateJobApplicationEligibility } from "../src/modules/eligibility/eligibilityRule.service.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../src/errors/customErrors.js";

const origResultFindOne = EligibilityResult.findOne;
const origResultFindOneAndUpdate = EligibilityResult.findOneAndUpdate;
const origJobFindById = tbl_jobpost.findById;
const origStudentFindById = tbl_student.findById;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  EligibilityResult.findOne = origResultFindOne;
  EligibilityResult.findOneAndUpdate = origResultFindOneAndUpdate;
  tbl_jobpost.findById = origJobFindById;
  tbl_student.findById = origStudentFindById;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  tbl_audit_log.create = origAuditCreate;
});

describe("S4-15 Override Integration — Authorization, Lifecycle, Recalculation, Concurrency & Downstream", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();
  const stuId = new mongoose.Types.ObjectId();
  const actorId = new mongoose.Types.ObjectId();

  function setupBasicMocks(store, { studentInst = instA } = {}) {
    tbl_jobpost.findById = () => ({
      lean: async () => ({ _id: jobId, institute_id: instA }),
    });
    tbl_student.findById = () => ({
      select: () => ({
        lean: async () => ({ _id: stuId, institute_id: studentInst }),
      }),
    });
    EligibilityRuleSet.findOne = () => ({
      lean: async () => null,
    });
    EligibilityResult.findOne = (filter) => {
      const key = `${filter.opportunity_id}:${filter.student_id}`;
      const doc = store.get(key) || null;
      return {
        select: () => ({ lean: async () => doc }),
        lean: async () => doc,
      };
    };
    EligibilityResult.findOneAndUpdate = async (filter, update) => {
      const key = `${filter.opportunity_id}:${filter.student_id}`;
      const existing = store.get(key) || null;
      if (
        filter["override.version"] !== undefined &&
        existing &&
        Number(existing.override?.version || 0) !== Number(filter["override.version"])
      ) {
        return null;
      }
      const next = {
        ...(existing || { _id: new mongoose.Types.ObjectId() }),
        ...(update.$set || {}),
      };
      if (update.$set && update.$set["override.active"] !== undefined) {
        next.override = {
          ...(existing?.override || {}),
          active: update.$set["override.active"],
          reverted_by: update.$set["override.reverted_by"],
          reverted_at: update.$set["override.reverted_at"],
          revert_reason: update.$set["override.revert_reason"],
          version: update.$set["override.version"],
        };
      }
      if (update.$push?.override_history) {
        next.override_history = [...(existing?.override_history || []), update.$push.override_history];
      }
      store.set(key, next);
      return next;
    };
  }

  it("blocks Student, unauthorized user without permission, cross-institute actor, cross-institute student, and tampered fields", async () => {
    const store = new Map();
    setupBasicMocks(store);

    await assert.rejects(
      () =>
        createEligibilityOverride({
          opportunityId: String(jobId),
          studentId: String(stuId),
          decision: "ELIGIBLE",
          reason: "Student trying to override",
          actor: { role: "Student", userId: String(stuId), instituteId: String(instA) },
        }),
      UnauthorizedError,
    );

    await assert.rejects(
      () =>
        createEligibilityOverride({
          opportunityId: String(jobId),
          studentId: String(stuId),
          decision: "ELIGIBLE",
          reason: "Placement staff without override permission",
          actor: {
            role: "TPO",
            userId: String(actorId),
            instituteId: String(instA),
            permissions: ["VIEW_ONLY"],
          },
        }),
      UnauthorizedError,
    );

    await assert.rejects(
      () =>
        createEligibilityOverride({
          opportunityId: String(jobId),
          studentId: String(stuId),
          decision: "ELIGIBLE",
          reason: "Cross-institute attempt",
          actor: { role: "College", userId: String(instB), instituteId: String(instB) },
        }),
      NotFoundError,
    );

    await assert.rejects(
      () =>
        createEligibilityOverride({
          opportunityId: String(jobId),
          studentId: String(stuId),
          decision: "ELIGIBLE",
          reason: "Valid reason for override",
          actor: { role: "College", userId: String(instA), instituteId: String(instA) },
          body: { overridden_by: String(actorId) },
        }),
      BadRequestError,
    );

    setupBasicMocks(store, { studentInst: instB });
    await assert.rejects(
      () =>
        createEligibilityOverride({
          opportunityId: String(jobId),
          studentId: String(stuId),
          decision: "ELIGIBLE",
          reason: "Cross-institute student check",
          actor: { role: "College", userId: String(instA), instituteId: String(instA) },
        }),
      UnauthorizedError,
    );
  });

  it("supports override creation, automatic preservation, audit logging, recalculation, and revert", async () => {
    const store = new Map();
    const key = `${jobId}:${stuId}`;
    store.set(key, {
      _id: new mongoose.Types.ObjectId(),
      institute_id: instA,
      opportunity_id: jobId,
      student_id: stuId,
      eligible: false,
      status: "INELIGIBLE",
      rules_version: 1,
      automatic_result: { eligible: false, status: "INELIGIBLE" },
      automatic_rejection_reasons: [
        { condition_type: "CGPA", code: "CGPA_BELOW_REQUIRED", message: "CGPA below 7.0" },
      ],
      rejection_reasons: [
        { condition_type: "CGPA", code: "CGPA_BELOW_REQUIRED", message: "CGPA below 7.0" },
      ],
      override: { active: false, version: 0 },
      override_history: [],
    });

    setupBasicMocks(store);
    const auditEvents = [];
    tbl_audit_log.create = async (payload) => {
      auditEvents.push(payload);
      return payload;
    };

    const actor = { role: "College", userId: String(instA), instituteId: String(instA) };

    // 1. Override INELIGIBLE -> ELIGIBLE
    const created = await createEligibilityOverride({
      opportunityId: String(jobId),
      studentId: String(stuId),
      decision: "ELIGIBLE",
      reason: "Placement committee approved candidate despite CGPA shortfall.",
      actor,
    });
    assert.equal(created.automatic_result.eligible, false);
    assert.equal(created.override.active, true);
    assert.equal(created.override.eligible, true);
    assert.equal(created.effective_result.eligible, true);
    assert.deepEqual(created.effective_rejection_reasons, []);
    assert.equal(created.automatic_rejection_reasons.length, 1);
    assert.equal(auditEvents[0].action, "ELIGIBILITY_OVERRIDE_CREATED");

    // 2. Automatic recalculation to ELIGIBLE preserves active override
    const recalced = await persistEligibilityResult({
      instituteId: instA,
      opportunityId: jobId,
      studentId: stuId,
      evalResult: { eligible: true, status: "ELIGIBLE", rejection_reasons: [] },
      ruleSet: { active: true, ruleSetVersion: 1 },
    });
    assert.equal(recalced.automatic_result.eligible, true);
    assert.equal(recalced.override.active, true);
    assert.equal(recalced.effective_result.eligible, true);

    // 3. Update override to INELIGIBLE (tests both directions + single active override)
    const updated = await createEligibilityOverride({
      opportunityId: String(jobId),
      studentId: String(stuId),
      decision: "INELIGIBLE",
      reason: "Candidate withdrew consent from this drive.",
      actor,
    });
    assert.equal(updated.override.active, true);
    assert.equal(updated.effective_result.eligible, false);
    assert.equal(updated.override_history.length, 2);
    assert.equal(auditEvents[1].action, "ELIGIBILITY_OVERRIDE_UPDATED");

    // 4. Revert override restores automatic result & preserves full history
    const reverted = await revertEligibilityOverride({
      opportunityId: String(jobId),
      studentId: String(stuId),
      reason: "Reverting manual hold after confirmation.",
      actor,
    });
    assert.equal(reverted.override.active, false);
    assert.equal(reverted.effective_result.eligible, true);
    assert.equal(reverted.override_history.length, 3);
    assert.equal(reverted.override_history[2].action, "REVERTED");
    assert.equal(auditEvents[2].action, "ELIGIBILITY_OVERRIDE_REVERTED");

    const fetched = await getEligibilityWithOverride(String(jobId), String(stuId), actor);
    assert.equal(fetched.override.active, false);
    assert.equal(fetched.effective_result.eligible, true);
  });

  it("detects concurrent override modification via optimistic version check", async () => {
    const store = new Map();
    const key = `${jobId}:${stuId}`;
    store.set(key, {
      _id: new mongoose.Types.ObjectId(),
      institute_id: instA,
      opportunity_id: jobId,
      student_id: stuId,
      eligible: false,
      status: "INELIGIBLE",
      override: { active: false, version: 1 },
      override_history: [],
    });

    setupBasicMocks(store);
    // Simulate concurrent bump between read and write
    EligibilityResult.findOneAndUpdate = async () => null;

    await assert.rejects(
      () =>
        createEligibilityOverride({
          opportunityId: String(jobId),
          studentId: String(stuId),
          decision: "ELIGIBLE",
          reason: "Concurrent admin override attempt",
          actor: { role: "College", userId: String(instA), instituteId: String(instA) },
        }),
      ConflictError,
    );
  });

  it("downstream evaluateJobApplicationEligibility respects active ELIGIBLE and INELIGIBLE overrides", async () => {
    EligibilityRuleSet.findOne = () => ({
      lean: async () => null,
    });

    EligibilityResult.findOne = () => ({
      lean: async () => ({
        override: {
          active: true,
          eligible: false,
          status: "INELIGIBLE",
          reason: "Manually marked ineligible",
        },
      }),
    });

    const blocked = await evaluateJobApplicationEligibility({ _id: jobId, institute_id: instA }, stuId);
    assert.equal(blocked.eligible, false);
    assert.equal(blocked.effective_result.eligible, false);

    EligibilityResult.findOne = () => ({
      lean: async () => ({
        override: {
          active: true,
          eligible: true,
          status: "ELIGIBLE",
          reason: "Manually approved exception",
        },
      }),
    });

    const allowed = await evaluateJobApplicationEligibility({ _id: jobId, institute_id: instA }, stuId);
    assert.equal(allowed.eligible, true);
    assert.equal(allowed.effective_result.eligible, true);
  });
});
