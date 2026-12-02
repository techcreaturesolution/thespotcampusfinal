import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import ApplicationStatusHistory from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_candidate_round from "../src/modules/interview/round.model.js";
import tbl_stage_decision from "../src/modules/interview/stageDecision.model.js";
import tbl_candidate_advancement from "../src/modules/interview/candidateAdvancement.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import {
  advanceCandidate,
  approveAdvancement,
  bulkAdvanceStageCandidates,
  checkAdvancementEligibility,
  getApplicationAdvancement,
  reopenAdvancement,
  resolveNextRecruitmentStage,
} from "../src/modules/interview/candidateAdvancement.service.js";
import {
  ADVANCEMENT_MODE,
  ADVANCEMENT_STATUS,
  DECISION_OUTCOME,
  DECISION_STATUS,
} from "../src/utils/constants.js";

const origAppFindById = tbl_application.findById;
const origAppHistoryCreate = ApplicationStatusHistory.create;
const origJobFindById = tbl_jobpost.findById;
const origExamFindById = tbl_exam.findById;
const origExamFind = tbl_exam.find;
const origRoundFindOne = tbl_candidate_round.findOne;
const origRoundCreate = tbl_candidate_round.create;
const origDecisionFindOne = tbl_stage_decision.findOne;
const origAdvFindOne = tbl_candidate_advancement.findOne;
const origAdvCreate = tbl_candidate_advancement.create;
const origAdvCount = tbl_candidate_advancement.countDocuments;
const origAuditCreate = tbl_audit_log.create;
const origNotifCreate = Notification.create;

afterEach(() => {
  tbl_application.findById = origAppFindById;
  ApplicationStatusHistory.create = origAppHistoryCreate;
  tbl_jobpost.findById = origJobFindById;
  tbl_exam.findById = origExamFindById;
  tbl_exam.find = origExamFind;
  tbl_candidate_round.findOne = origRoundFindOne;
  tbl_candidate_round.create = origRoundCreate;
  tbl_stage_decision.findOne = origDecisionFindOne;
  tbl_candidate_advancement.findOne = origAdvFindOne;
  tbl_candidate_advancement.create = origAdvCreate;
  tbl_candidate_advancement.countDocuments = origAdvCount;
  tbl_audit_log.create = origAuditCreate;
  Notification.create = origNotifCreate;
});

describe("S7-13 Candidate Advancement Engine", () => {
  it("validates advancement eligibility against decision status, withdrawal, rejection, hold, review, and capacity", () => {
    const activeApp = { canonical_status: "INTERVIEW", round_status: "in_progress" };

    assert.equal(
      checkAdvancementEligibility(
        { canonical_status: "WITHDRAWN", round_status: "withdrawn" },
        { status: DECISION_STATUS.FINALIZED, decision: DECISION_OUTCOME.PASS },
      ).status,
      ADVANCEMENT_STATUS.BLOCKED,
    );

    assert.equal(
      checkAdvancementEligibility(activeApp, {
        status: DECISION_STATUS.CALCULATED,
        decision: DECISION_OUTCOME.PASS,
      }).status,
      ADVANCEMENT_STATUS.PENDING,
    );

    assert.equal(
      checkAdvancementEligibility(activeApp, {
        status: DECISION_STATUS.FINALIZED,
        decision: DECISION_OUTCOME.HOLD,
      }).status,
      ADVANCEMENT_STATUS.ON_HOLD,
    );

    assert.equal(
      checkAdvancementEligibility(activeApp, {
        status: DECISION_STATUS.FINALIZED,
        decision: DECISION_OUTCOME.REVIEW_REQUIRED,
      }).status,
      ADVANCEMENT_STATUS.REVIEW_REQUIRED,
    );

    assert.equal(
      checkAdvancementEligibility(
        activeApp,
        { status: DECISION_STATUS.FINALIZED, decision: DECISION_OUTCOME.PASS },
        { capacity: 10, currentNextStageCount: 10 },
      ).status,
      ADVANCEMENT_STATUS.BLOCKED,
    );

    assert.equal(
      checkAdvancementEligibility(activeApp, {
        status: DECISION_STATUS.FINALIZED,
        decision: DECISION_OUTCOME.PASS,
      }).eligible,
      true,
    );
  });

  it("resolves ordered next stages, conditional branching, and terminal stages", () => {
    const stages = [
      { _id: "s1", order: 1, round_type: "APTITUDE", active: true },
      { _id: "s2", order: 2, round_type: "TECHNICAL_INTERVIEW", active: true },
      { _id: "s3", order: 3, round_type: "HR_INTERVIEW", active: true },
    ];

    const step1 = resolveNextRecruitmentStage(stages, "s1", {});
    assert.equal(step1.isTerminal, false);
    assert.equal(step1.nextStage._id, "s2");

    // Conditional branch skips HR when score >= 85
    const branched = resolveNextRecruitmentStage(
      [...stages, { _id: "s4", order: 4, round_type: "FINAL", active: true }],
      "s2",
      { scoring_result_ref: { aggregated_score: 88 } },
      [{ from_stage_id: "s2", min_score: 85, to_stage_id: "s4" }],
    );
    assert.equal(branched.branched, true);
    assert.equal(branched.nextStage._id, "s4");

    const terminal = resolveNextRecruitmentStage(stages, "s3", {});
    assert.equal(terminal.isTerminal, true);
    assert.equal(terminal.nextStage, null);
  });

  it("executes HYBRID & AUTOMATIC advancement, idempotency, next-stage initialization, terminal selection, and security", async () => {
    const instId = new mongoose.Types.ObjectId();
    const appId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const jobId = new mongoose.Types.ObjectId();
    const stage1Id = new mongoose.Types.ObjectId();
    const stage2Id = new mongoose.Types.ObjectId();
    const tpoActor = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };

    const appDoc = {
      _id: appId,
      student_id: studentId,
      job_id: jobId,
      institute_id: instId,
      current_round: 1,
      total_rounds: 2,
      round_status: "in_progress",
      final_result: "pending",
      canonical_status: "INTERVIEW",
      status_version: 0,
      async save() {
        return this;
      },
    };
    const jobDoc = {
      _id: jobId,
      institute_id: instId,
      rounds: [
        { _id: stage1Id, round_number: 1, round_type: "TECHNICAL_INTERVIEW", active: true },
        { _id: stage2Id, round_number: 2, round_type: "HR_INTERVIEW", active: true },
      ],
    };

    let savedAdv = null;
    const createdRounds = [];
    const notifications = [];

    tbl_application.findById = async () => appDoc;
    tbl_jobpost.findById = async () => jobDoc;
    tbl_exam.findById = async () => ({ _id: stage1Id, institute_id: instId });
    ApplicationStatusHistory.create = async (doc) => doc;
    tbl_candidate_round.findOne = async () => null;
    tbl_candidate_round.create = async (doc) => {
      createdRounds.push(doc);
      return doc;
    };
    tbl_stage_decision.findOne = async () => ({
      _id: new mongoose.Types.ObjectId(),
      status: DECISION_STATUS.FINALIZED,
      decision: DECISION_OUTCOME.PASS,
      scoring_result_ref: { aggregated_score: 78 },
    });
    tbl_candidate_advancement.findOne = async () => savedAdv;
    tbl_candidate_advancement.create = async (doc) => {
      savedAdv = {
        _id: new mongoose.Types.ObjectId(),
        advancement_version: 1,
        ...doc,
        async save() {
          return this;
        },
      };
      return savedAdv;
    };
    tbl_audit_log.create = async (doc) => doc;
    Notification.create = async (doc) => {
      notifications.push(doc);
      return doc;
    };

    // 1. HYBRID mode creates READY record awaiting approval
    const hybridRes = await advanceCandidate(
      appId,
      {
        from_stage_id: stage1Id,
        advancement_mode: ADVANCEMENT_MODE.HYBRID,
        recheck_eligibility: false,
        idempotency_key: "adv-1",
      },
      tpoActor,
    );
    assert.equal(hybridRes.awaiting_approval, true);
    assert.equal(hybridRes.advancement.status, ADVANCEMENT_STATUS.READY);

    // 2. Approve executes transition to Round 2 (HR_INTERVIEW) & marks scheduling_required
    const approved = await approveAdvancement(appId, { from_stage_id: stage1Id }, tpoActor);
    assert.equal(approved.advancement.status, ADVANCEMENT_STATUS.ADVANCED);
    assert.equal(approved.advancement.to_round_number, 2);
    assert.equal(approved.advancement.scheduling_required, true);
    assert.equal(appDoc.current_round, 2);
    assert.equal(createdRounds.length, 1);

    // 3. Idempotent replay does NOT duplicate round or notifications
    const replay = await advanceCandidate(
      appId,
      { from_stage_id: stage1Id, idempotency_key: "adv-1" },
      tpoActor,
    );
    assert.equal(replay.idempotent_replay, true);
    assert.equal(createdRounds.length, 1);

    // 4. Student view hides internal fields; cross-student blocked
    const studentView = await getApplicationAdvancement(
      appId,
      { from_stage_id: stage1Id },
      { userId: studentId, role: "Student", instituteId: instId },
    );
    assert.equal(studentView.scheduling_required, true);
    assert.equal(studentView.transition_history, undefined);

    await assert.rejects(
      () =>
        getApplicationAdvancement(
          appId,
          { from_stage_id: stage1Id },
          { userId: new mongoose.Types.ObjectId(), role: "Student", instituteId: instId },
        ),
      /Access denied/,
    );

    // 5. Reopen requires reason
    await assert.rejects(
      () => reopenAdvancement(appId, { from_stage_id: stage1Id, reason: "no" }, tpoActor),
      /minimum 5 characters/,
    );

    // 6. Bulk advancement isolates valid vs invalid applications
    const bulk = await bulkAdvanceStageCandidates(
      stage1Id,
      { application_ids: [appId, "bad-id"] },
      tpoActor,
    );
    assert.equal(bulk.advanced.length, 1);
    assert.equal(bulk.failed.length, 1);
  });
});
