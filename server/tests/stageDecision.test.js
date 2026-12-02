import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_application from "../src/modules/application/application.model.js";
import ApplicationStatusHistory from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import tbl_scoring_config from "../src/modules/interview/scoringConfig.model.js";
import tbl_scorecard from "../src/modules/interview/scorecard.model.js";
import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
import tbl_decision_config from "../src/modules/interview/decisionConfig.model.js";
import tbl_stage_decision from "../src/modules/interview/stageDecision.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import {
  approveStageDecision,
  bulkCalculateStageDecisions,
  calculateStageDecision,
  evaluateDecisionRules,
  finalizeStageDecision,
  getApplicationDecision,
  getApplicationDecisionHistory,
  getStageDecisionsDashboard,
  overrideStageDecision,
  reopenStageDecision,
} from "../src/modules/interview/stageDecision.service.js";
import {
  DECISION_MODE,
  DECISION_OUTCOME,
  DECISION_SOURCE,
  DECISION_STATUS,
  FEEDBACK_STATUS,
  SCORECARD_STATUS,
} from "../src/utils/constants.js";

const origAppFindById = tbl_application.findById;
const origAppHistoryCreate = ApplicationStatusHistory.create;
const origExamFindById = tbl_exam.findById;
const origInterviewFindById = tbl_interview.findById;
const origInterviewFindOne = tbl_interview.findOne;
const origScoringConfigFindOne = tbl_scoring_config.findOne;
const origScorecardFind = tbl_scorecard.find;
const origFeedbackFind = tbl_interview_feedback.find;
const origDecisionConfigFindOne = tbl_decision_config.findOne;
const origDecisionFindOne = tbl_stage_decision.findOne;
const origDecisionFind = tbl_stage_decision.find;
const origDecisionCreate = tbl_stage_decision.create;
const origAuditCreate = tbl_audit_log.create;
const origNotifCreate = Notification.create;

afterEach(() => {
  tbl_application.findById = origAppFindById;
  ApplicationStatusHistory.create = origAppHistoryCreate;
  tbl_exam.findById = origExamFindById;
  tbl_interview.findById = origInterviewFindById;
  tbl_interview.findOne = origInterviewFindOne;
  tbl_scoring_config.findOne = origScoringConfigFindOne;
  tbl_scorecard.find = origScorecardFind;
  tbl_interview_feedback.find = origFeedbackFind;
  tbl_decision_config.findOne = origDecisionConfigFindOne;
  tbl_stage_decision.findOne = origDecisionFindOne;
  tbl_stage_decision.find = origDecisionFind;
  tbl_stage_decision.create = origDecisionCreate;
  tbl_audit_log.create = origAuditCreate;
  Notification.create = origNotifCreate;
});

function sortChain(value) {
  return {
    sort() {
      return Promise.resolve(value);
    },
  };
}

describe("S7-12 Pass/Fail Decision Engine", () => {
  it("keeps decision PENDING when preconditions (interview, evaluators, feedback) are incomplete", () => {
    const incompleteInterview = evaluateDecisionRules(
      { interview_completed: false, attendance_status: "PENDING", evaluator_count: 0 },
      { passing_score: 60 },
    );
    assert.equal(incompleteInterview.decision, DECISION_OUTCOME.PENDING);
    assert.equal(incompleteInterview.status, DECISION_STATUS.PENDING);

    const missingFeedback = evaluateDecisionRules(
      {
        interview_completed: true,
        attendance_status: "PRESENT",
        evaluator_count: 1,
        aggregated_score: 82,
        feedback_completed: false,
      },
      { passing_score: 60, require_feedback_completion: true },
    );
    assert.equal(missingFeedback.decision, DECISION_OUTCOME.PENDING);
  });

  it("enforces attendance rules, threshold bands, criterion rules, and AND/OR trees", () => {
    const absentRes = evaluateDecisionRules(
      { interview_completed: true, attendance_status: "ABSENT", evaluator_count: 0 },
      { fail_on_absent: true },
    );
    assert.equal(absentRes.decision, DECISION_OUTCOME.FAIL);

    const noShowRes = evaluateDecisionRules(
      { interview_completed: true, attendance_status: "NO_SHOW", evaluator_count: 0 },
      { review_on_no_show: true },
    );
    assert.equal(noShowRes.decision, DECISION_OUTCOME.REVIEW_REQUIRED);

    const bandReview = evaluateDecisionRules(
      { interview_completed: true, attendance_status: "PRESENT", evaluator_count: 1, aggregated_score: 55 },
      { passing_score: 60, review_band_min: 50 },
    );
    assert.equal(bandReview.decision, DECISION_OUTCOME.REVIEW_REQUIRED);

    const criterionFail = evaluateDecisionRules(
      {
        interview_completed: true,
        attendance_status: "PRESENT",
        evaluator_count: 1,
        aggregated_score: 82,
        criterion_pct_map: { "technical knowledge": 35 },
      },
      {
        passing_score: 60,
        criterion_rules: [{ criterion_name: "Technical Knowledge", min_pct: 50, required: true }],
      },
    );
    assert.equal(criterionFail.decision, DECISION_OUTCOME.FAIL);

    const orPass = evaluateDecisionRules(
      {
        interview_completed: true,
        attendance_status: "PRESENT",
        evaluator_count: 1,
        aggregated_score: 62,
        strongly_recommend_count: 1,
        criterion_pct_map: { technical: 45 },
      },
      {
        passing_score: 60,
        rule_tree: {
          logic: "OR",
          groups: [
            {
              logic: "AND",
              rules: [
                { field: "overall_score", operator: ">=", value: 70 },
                { field: "criterion:technical", operator: ">=", value: 60 },
              ],
            },
          ],
          rules: [{ field: "strongly_recommend_count", operator: ">=", value: 1 }],
        },
      },
    );
    assert.equal(orPass.decision, DECISION_OUTCOME.PASS);
  });

  it("supports HYBRID and MANUAL decision modes", () => {
    const hybridRes = evaluateDecisionRules(
      { interview_completed: true, attendance_status: "PRESENT", evaluator_count: 1, aggregated_score: 78 },
      { decision_mode: DECISION_MODE.HYBRID, passing_score: 60 },
    );
    assert.equal(hybridRes.recommended_decision, DECISION_OUTCOME.PASS);
    assert.equal(hybridRes.decision_source, DECISION_SOURCE.HYBRID);

    const manualRes = evaluateDecisionRules(
      { interview_completed: true, attendance_status: "PRESENT", evaluator_count: 1, aggregated_score: 78 },
      { decision_mode: DECISION_MODE.MANUAL, passing_score: 60 },
    );
    assert.equal(manualRes.decision, DECISION_OUTCOME.MANUAL_DECISION);
    assert.equal(manualRes.status, DECISION_STATUS.PENDING);
  });

  it("runs complete E2E scoring -> decision -> finalization -> stage progression & enforces security", async () => {
    const instId = new mongoose.Types.ObjectId();
    const appId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const examId = new mongoose.Types.ObjectId();
    const interviewId = new mongoose.Types.ObjectId();
    const tpoId = new mongoose.Types.ObjectId();
    const tpoActor = { userId: tpoId, role: "TPO", instituteId: instId };

    const appDoc = {
      _id: appId,
      student_id: studentId,
      institute_id: instId,
      placement_drive_id: new mongoose.Types.ObjectId(),
      current_round: 1,
      total_rounds: 3,
      round_status: "in_progress",
      final_result: "pending",
      canonical_status: "INTERVIEW",
      status_version: 0,
      async save() {
        return this;
      },
    };
    const interviewDoc = {
      _id: interviewId,
      application_id: appId,
      exam_id: examId,
      institute_id: instId,
      attendance_status: "PRESENT",
      session_lifecycle: "COMPLETED",
      passed: null,
      result_published: false,
      async save() {
        return this;
      },
    };
    const decisionCfg = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: examId,
      institute_id: instId,
      version: 2,
      decision_mode: DECISION_MODE.HYBRID,
      passing_score: 65,
      require_attendance: true,
      require_feedback_completion: true,
      minimum_evaluators: 1,
      criterion_rules: [{ criterion_name: "Problem Solving", min_pct: 50, required: true }],
    };

    let savedDecision = null;
    const historyRows = [];
    const notifications = [];

    tbl_application.findById = async () => appDoc;
    ApplicationStatusHistory.create = async (doc) => {
      historyRows.push(doc);
      return doc;
    };
    tbl_exam.findById = async () => ({ _id: examId, institute_id: instId });
    tbl_interview.findOne = async () => interviewDoc;
    tbl_interview.findById = async () => interviewDoc;
    tbl_decision_config.findOne = () => sortChain(decisionCfg);
    tbl_scoring_config.findOne = () => sortChain({ passing_threshold: 65, discrepancy_threshold: 25 });
    tbl_scorecard.find = async () => [
      {
        _id: new mongoose.Types.ObjectId(),
        status: SCORECARD_STATUS.SUBMITTED,
        calculated_score: 76,
        recommendation: "RECOMMEND",
        criterion_scores: [
          { criterion_name_snapshot: "Problem Solving", score: 8, minimum_score: 0, maximum_score: 10 },
        ],
      },
    ];
    tbl_interview_feedback.find = async () => [{ status: FEEDBACK_STATUS.SUBMITTED }];
    tbl_audit_log.create = async (doc) => doc;
    Notification.create = async (doc) => {
      notifications.push(doc);
      return doc;
    };
    tbl_stage_decision.findOne = async () => savedDecision;
    tbl_stage_decision.find = async () => (savedDecision ? [savedDecision] : []);
    tbl_stage_decision.create = async (doc) => {
      savedDecision = {
        _id: new mongoose.Types.ObjectId(),
        decision_version: 1,
        ...doc,
        async save() {
          return this;
        },
      };
      return savedDecision;
    };

    // 1. Calculate decision (server-side; client forged fields ignored)
    const calcRes = await calculateStageDecision(
      appId,
      { exam_id: examId, decision: "FAIL", score: 10, idempotency_key: "calc-1" },
      tpoActor,
    );
    assert.equal(calcRes.decision.decision, DECISION_OUTCOME.PASS);
    assert.equal(calcRes.decision.scoring_result_ref.aggregated_score, 76);
    assert.equal(calcRes.decision.decision_config_version, 2);

    // 2. Idempotent replay
    const replayRes = await calculateStageDecision(
      appId,
      { exam_id: examId, idempotency_key: "calc-1" },
      tpoActor,
    );
    assert.equal(replayRes.idempotent_replay, true);

    // 3. Approve & Finalize (progresses round 1 -> 2 and publishes to student)
    await approveStageDecision(appId, { exam_id: examId }, tpoActor);
    const finRes = await finalizeStageDecision(
      appId,
      { exam_id: examId, publish_to_student: true },
      tpoActor,
    );
    assert.equal(finRes.decision.status, DECISION_STATUS.FINALIZED);
    assert.equal(appDoc.current_round, 2);
    assert.equal(appDoc.round_status, "in_progress");
    assert.equal(interviewDoc.passed, true);
    assert.equal(interviewDoc.result_published, true);
    assert.equal(historyRows.length, 1);

    // 4. Finalized decision cannot be overwritten via override until reopened
    await assert.rejects(
      () =>
        overrideStageDecision(
          appId,
          { exam_id: examId, decision: "FAIL", reason: "Trying direct overwrite" },
          tpoActor,
        ),
      /finalized and locked/,
    );

    // 5. Reopen -> Override by TPO succeeds with audit trail
    const reopened = await reopenStageDecision(
      appId,
      { exam_id: examId, reason: "Panel noticed calculation exception" },
      tpoActor,
    );
    assert.equal(reopened.status, DECISION_STATUS.REVIEW_REQUIRED);

    const overridden = await overrideStageDecision(
      appId,
      { exam_id: examId, decision: DECISION_OUTCOME.HOLD, reason: "Holding for second panel check" },
      tpoActor,
    );
    assert.equal(overridden.decision, DECISION_OUTCOME.HOLD);
    assert.equal(overridden.overridden, true);

    // 6. Security: Evaluator cannot override; Student cannot see internal history or other students
    await assert.rejects(
      () =>
        overrideStageDecision(
          appId,
          { exam_id: examId, decision: "PASS", reason: "Unauthorized attempt" },
          { userId: new mongoose.Types.ObjectId(), role: "Evaluator", instituteId: instId },
        ),
      /Only authorized/,
    );

    await assert.rejects(
      () =>
        getApplicationDecisionHistory(
          appId,
          { exam_id: examId },
          { userId: studentId, role: "Student", instituteId: instId },
        ),
      /restricted/,
    );

    const studentDecision = await getApplicationDecision(
      appId,
      { exam_id: examId },
      { userId: studentId, role: "Student", instituteId: instId },
    );
    assert.equal(studentDecision.candidate_status, "Under Evaluation");
    assert.equal(studentDecision.explanation, undefined);

    // 7. Cross-tenant blocked
    await assert.rejects(
      () =>
        getStageDecisionsDashboard(
          examId,
          {},
          { userId: tpoId, role: "TPO", instituteId: new mongoose.Types.ObjectId() },
        ),
      /Cross-tenant|Access denied|mismatch|permission|institute/i,
    );

    // 8. Bulk calculate reports succeeded/failed cleanly
    const bulkRes = await bulkCalculateStageDecisions(
      examId,
      { application_ids: [appId, "invalid-id"] },
      tpoActor,
    );
    assert.equal(bulkRes.succeeded.length, 1);
    assert.equal(bulkRes.failed.length, 1);
  });
});
