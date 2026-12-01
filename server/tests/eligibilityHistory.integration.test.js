import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import EligibilityHistory, {
  ELIGIBILITY_HISTORY_EVENT_TYPES,
} from "../src/modules/eligibility/eligibilityHistory.model.js";
import EligibilityResult from "../src/modules/eligibility/eligibilityResult.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  getEligibilityHistory,
  getOpportunityEligibilityHistory,
  recordEligibilityHistoryEvent,
} from "../src/modules/eligibility/eligibilityHistory.service.js";
import {
  persistBulkEligibilityResults,
  persistEligibilityResult,
} from "../src/modules/eligibility/eligibilityResult.service.js";
import {
  createEligibilityOverride,
  revertEligibilityOverride,
} from "../src/modules/eligibility/eligibilityOverride.service.js";
import { up as runHistoryMigration } from "../src/migrations/014_eligibility_history_indexes.js";
import { NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origHistoryCreate = EligibilityHistory.create;
const origHistoryInsertMany = EligibilityHistory.insertMany;
const origHistoryFind = EligibilityHistory.find;
const origHistoryCount = EligibilityHistory.countDocuments;
const origHistorySyncIndexes = EligibilityHistory.syncIndexes;
const origResultFindOne = EligibilityResult.findOne;
const origResultFindOneAndUpdate = EligibilityResult.findOneAndUpdate;
const origResultBulkWrite = EligibilityResult.bulkWrite;
const origResultFind = EligibilityResult.find;
const origJobFindById = tbl_jobpost.findById;
const origStudentFindById = tbl_student.findById;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  EligibilityHistory.create = origHistoryCreate;
  EligibilityHistory.insertMany = origHistoryInsertMany;
  EligibilityHistory.find = origHistoryFind;
  EligibilityHistory.countDocuments = origHistoryCount;
  EligibilityHistory.syncIndexes = origHistorySyncIndexes;
  EligibilityResult.findOne = origResultFindOne;
  EligibilityResult.findOneAndUpdate = origResultFindOneAndUpdate;
  EligibilityResult.bulkWrite = origResultBulkWrite;
  EligibilityResult.find = origResultFind;
  tbl_jobpost.findById = origJobFindById;
  tbl_student.findById = origStudentFindById;
  tbl_audit_log.create = origAuditCreate;
});

describe("S4-16 Integration — Automatic, Bulk, Override History, Deduplication & Retrieval", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();
  const stuId1 = new mongoose.Types.ObjectId();
  const stuId2 = new mongoose.Types.ObjectId();

  it("records ELIGIBILITY_CALCULATED, ELIGIBILITY_RECALCULATED, ELIGIBILITY_RESULT_CHANGED, and override lifecycle events", async () => {
    const resultStore = new Map();
    const historyEvents = [];
    const seenKeys = new Set();

    EligibilityHistory.create = async (doc) => {
      if (doc.event_key) {
        const k = `${doc.institute_id}:${doc.event_key}`;
        if (seenKeys.has(k)) {
          const dupErr = new Error("Duplicate key");
          dupErr.code = 11000;
          throw dupErr;
        }
        seenKeys.add(k);
      }
      const saved = { _id: new mongoose.Types.ObjectId(), ...doc };
      historyEvents.push(saved);
      return saved;
    };

    EligibilityResult.findOne = (filter) => {
      const key = `${filter.opportunity_id}:${filter.student_id}`;
      const doc = resultStore.get(key) || null;
      return {
        select: () => ({ lean: async () => doc }),
        lean: async () => doc,
      };
    };

    EligibilityResult.findOneAndUpdate = async (filter, update) => {
      const key = `${filter.opportunity_id}:${filter.student_id}`;
      const existing = resultStore.get(key) || null;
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
      resultStore.set(key, next);
      return next;
    };

    tbl_jobpost.findById = () => ({ lean: async () => ({ _id: jobId, institute_id: instA }) });
    tbl_student.findById = () => ({ select: () => ({ lean: async () => ({ _id: stuId1, institute_id: instA }) }) });
    tbl_audit_log.create = async (p) => p;

    // 1. Initial calculation -> ELIGIBILITY_CALCULATED (SYSTEM)
    await persistEligibilityResult({
      instituteId: instA,
      opportunityId: jobId,
      studentId: stuId1,
      evalResult: {
        eligible: false,
        status: "INELIGIBLE",
        failedRules: [{ reason: "CGPA low" }],
        rejection_reasons: [{ condition_type: "CGPA", code: "CGPA_BELOW_REQUIRED", message: "CGPA low" }],
      },
      ruleSet: { active: true, ruleSetVersion: 1 },
    });
    assert.equal(historyEvents[0].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_CALCULATED);
    assert.equal(historyEvents[0].actor_type, "SYSTEM");

    // 2. No-change recalculation -> ELIGIBILITY_RECALCULATED (no false RESULT_CHANGED)
    await persistEligibilityResult({
      instituteId: instA,
      opportunityId: jobId,
      studentId: stuId1,
      evalResult: {
        eligible: false,
        status: "INELIGIBLE",
        failedRules: [{ reason: "CGPA low" }],
        rejection_reasons: [{ condition_type: "CGPA", code: "CGPA_BELOW_REQUIRED", message: "CGPA low" }],
      },
      ruleSet: { active: true, ruleSetVersion: 1 },
    });
    assert.equal(historyEvents[1].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_RECALCULATED);

    // 3. Result changed -> ELIGIBILITY_RESULT_CHANGED
    await persistEligibilityResult({
      instituteId: instA,
      opportunityId: jobId,
      studentId: stuId1,
      evalResult: { eligible: true, status: "ELIGIBLE", rejection_reasons: [] },
      ruleSet: { active: true, ruleSetVersion: 1 },
    });
    assert.equal(historyEvents[2].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_RESULT_CHANGED);
    assert.equal(historyEvents[2].previous_state.eligible, false);
    assert.equal(historyEvents[2].new_state.eligible, true);

    // 4. Manual override INELIGIBLE -> ELIGIBILITY_OVERRIDE_CREATED + EFFECTIVE_ELIGIBILITY_CHANGED (HUMAN)
    const adminActor = { role: "College", userId: String(instA), instituteId: String(instA) };
    await createEligibilityOverride({
      opportunityId: String(jobId),
      studentId: String(stuId1),
      decision: "INELIGIBLE",
      reason: "Disciplinary hold placed by committee",
      actor: adminActor,
    });
    assert.equal(historyEvents[3].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_CREATED);
    assert.equal(historyEvents[3].actor_type, "HUMAN");
    assert.equal(historyEvents[4].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.EFFECTIVE_ELIGIBILITY_CHANGED);

    // 5. Revert -> ELIGIBILITY_OVERRIDE_REVERTED + EFFECTIVE_ELIGIBILITY_CHANGED
    await revertEligibilityOverride({
      opportunityId: String(jobId),
      studentId: String(stuId1),
      reason: "Disciplinary hold cleared",
      actor: adminActor,
    });
    assert.equal(historyEvents[5].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_REVERTED);
    assert.equal(historyEvents[6].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.EFFECTIVE_ELIGIBILITY_CHANGED);

    // 6. Idempotent retry with same eventKey does not create duplicate event
    const beforeCount = historyEvents.length;
    await recordEligibilityHistoryEvent({
      instituteId: instA,
      opportunityId: jobId,
      studentId: stuId1,
      eventType: ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_REVERTED,
      newState: { eligible: true, status: "ELIGIBLE" },
      eventKey: `revert:${jobId}:${stuId1}:v1`,
    });
    await recordEligibilityHistoryEvent({
      instituteId: instA,
      opportunityId: jobId,
      studentId: stuId1,
      eventType: ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_OVERRIDE_REVERTED,
      newState: { eligible: true, status: "ELIGIBLE" },
      eventKey: `revert:${jobId}:${stuId1}:v1`,
    });
    assert.equal(historyEvents.length, beforeCount + 1);
  });

  it("records bulk eligibility history via single insertMany batch", async () => {
    let insertedDocs = null;
    EligibilityResult.find = () => ({ lean: async () => [] });
    EligibilityResult.bulkWrite = async () => ({ upsertedCount: 2, modifiedCount: 0, matchedCount: 0 });
    EligibilityHistory.insertMany = async (docs) => {
      insertedDocs = docs;
      return docs;
    };

    await persistBulkEligibilityResults({
      instituteId: instA,
      opportunityId: jobId,
      evaluations: [
        { student_id: stuId1, eligible: true, status: "ELIGIBLE" },
        { student_id: stuId2, eligible: false, status: "INELIGIBLE", failedRules: [{ reason: "Low CGPA" }] },
      ],
      ruleSet: { active: true, ruleSetVersion: 1 },
    });

    assert.equal(insertedDocs.length, 2);
    assert.equal(insertedDocs[0].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_CALCULATED);
    assert.equal(insertedDocs[1].event_type, ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_CALCULATED);
  });

  it("enforces pagination, filtering, institute isolation, student privacy, and migration", async () => {
    let capturedFilter = null;
    tbl_jobpost.findById = () => ({ lean: async () => ({ _id: jobId, institute_id: instA }) });

    EligibilityHistory.find = (filter) => {
      capturedFilter = filter;
      return {
        sort: () => ({
          skip: () => ({
            limit: () => ({
              lean: async () => [
                {
                  opportunity_id: jobId,
                  student_id: stuId1,
                  event_type: ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_CALCULATED,
                  change_source: "AUTOMATIC_CALCULATION",
                  new_state: { eligible: true, status: "ELIGIBLE" },
                  actor_type: "SYSTEM",
                  actor_id: null,
                  metadata: { internal: true },
                  performed_at: new Date(),
                },
              ],
            }),
          }),
        }),
      };
    };
    EligibilityHistory.countDocuments = async () => 1;

    // Institute B rejected
    await assert.rejects(
      () =>
        getOpportunityEligibilityHistory(
          String(jobId),
          { role: "College", userId: String(instB), instituteId: String(instB) },
          {},
        ),
      NotFoundError,
    );

    // Institute A allowed with filter + pagination
    const oppHist = await getOpportunityEligibilityHistory(
      String(jobId),
      { role: "College", userId: String(instA), instituteId: String(instA) },
      { event_type: "ELIGIBILITY_CALCULATED", page: 1, limit: 10 },
    );
    assert.equal(oppHist.total, 1);
    assert.equal(capturedFilter.event_type, "ELIGIBILITY_CALCULATED");
    assert.equal(String(capturedFilter.institute_id), String(instA));

    // Student B cannot view Student A history
    await assert.rejects(
      () =>
        getEligibilityHistory(String(jobId), String(stuId1), {
          role: "Student",
          userId: String(stuId2),
          instituteId: String(instA),
        }),
      UnauthorizedError,
    );

    // Student A can view own history (sanitized)
    const stuHist = await getEligibilityHistory(String(jobId), String(stuId1), {
      role: "Student",
      userId: String(stuId1),
      instituteId: String(instA),
    });
    assert.equal(stuHist.events.length, 1);
    assert.equal("metadata" in stuHist.events[0], false);

    // Migration 014 syncIndexes
    let synced = false;
    EligibilityHistory.syncIndexes = async () => {
      synced = true;
    };
    await runHistoryMigration();
    assert.equal(synced, true);
  });
});
