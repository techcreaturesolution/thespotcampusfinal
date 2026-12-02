import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import tbl_scoring_config from "../src/modules/interview/scoringConfig.model.js";
import tbl_scorecard from "../src/modules/interview/scorecard.model.js";
import tbl_evaluator_assignment from "../src/modules/interview/evaluatorAssignment.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  activateScoringConfig,
  aggregatePanelScores,
  calculateWeightedScorecard,
  createScoringConfig,
  finalizeScorecard,
  getSessionScorecards,
  reopenScorecard,
  saveOrSubmitScorecard,
  validateScoringCriteria,
} from "../src/modules/interview/interviewScoring.service.js";
import {
  SCORECARD_STATUS,
  SCORING_AGGREGATION_MODE,
  SCORING_CONFIG_STATUS,
  SCORING_OUTCOME,
  SCORING_SCALE_TYPE,
} from "../src/utils/constants.js";

const origExamFindById = tbl_exam.findById;
const origInterviewFindById = tbl_interview.findById;
const origConfigFindOne = tbl_scoring_config.findOne;
const origConfigFindById = tbl_scoring_config.findById;
const origConfigCreate = tbl_scoring_config.create;
const origConfigUpdateMany = tbl_scoring_config.updateMany;
const origScorecardFind = tbl_scorecard.find;
const origScorecardFindOne = tbl_scorecard.findOne;
const origScorecardFindById = tbl_scorecard.findById;
const origScorecardCreate = tbl_scorecard.create;
const origAssignFindOne = tbl_evaluator_assignment.findOne;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_exam.findById = origExamFindById;
  tbl_interview.findById = origInterviewFindById;
  tbl_scoring_config.findOne = origConfigFindOne;
  tbl_scoring_config.findById = origConfigFindById;
  tbl_scoring_config.create = origConfigCreate;
  tbl_scoring_config.updateMany = origConfigUpdateMany;
  tbl_scorecard.find = origScorecardFind;
  tbl_scorecard.findOne = origScorecardFindOne;
  tbl_scorecard.findById = origScorecardFindById;
  tbl_scorecard.create = origScorecardCreate;
  tbl_evaluator_assignment.findOne = origAssignFindOne;
  tbl_audit_log.create = origAuditCreate;
});

function sortChain(value) {
  return {
    sort() {
      return Promise.resolve(value);
    },
  };
}

describe("S7-11 Interview Scoring Engine", () => {
  it("validates scoring criteria weights and rejects invalid definitions", () => {
    const valid = validateScoringCriteria([
      { name: "Problem Solving", weight: 60, min_score: 0, max_score: 10 },
      { name: "Communication", weight: 40, min_score: 0, max_score: 10 },
    ]);
    assert.equal(valid.length, 2);

    assert.throws(
      () =>
        validateScoringCriteria([
          { name: "Problem Solving", weight: 50, min_score: 0, max_score: 10 },
          { name: "Communication", weight: 40, min_score: 0, max_score: 10 },
        ]),
      /100%/,
    );

    assert.throws(
      () =>
        validateScoringCriteria([
          { name: "Problem Solving", weight: 50, min_score: 0, max_score: 10 },
          { name: "problem solving", weight: 50, min_score: 0, max_score: 10 },
        ]),
      /Duplicate/,
    );
  });

  it("calculates weighted numeric and rating scores and enforces criterion thresholds", () => {
    const numericConfig = {
      scale_type: SCORING_SCALE_TYPE.NUMERIC,
      passing_threshold: 65,
      criteria: [
        { _id: "c1", name: "DSA", min_score: 0, max_score: 10, weight: 60, min_passing_pct: 50 },
        { _id: "c2", name: "System Design", min_score: 0, max_score: 10, weight: 40, min_passing_pct: 40 },
      ],
    };

    const passResult = calculateWeightedScorecard(numericConfig, [
      { criterion_id: "c1", score: 8, comment: "Solid" },
      { criterion_id: "c2", score: 7, comment: "Clear" },
    ]);
    assert.equal(passResult.calculated_score, 76);
    assert.equal(passResult.passing_result, SCORING_OUTCOME.PASS);

    // Overall is 64% if DSA=9 (54%) and SD=2.5 (10%) -> SD is 25% < min_passing_pct 40%
    const criterionFail = calculateWeightedScorecard(
      { ...numericConfig, passing_threshold: 50 },
      [
        { criterion_id: "c1", score: 9 },
        { criterion_id: "c2", score: 2.5 },
      ],
    );
    assert.equal(criterionFail.calculated_score, 64);
    assert.equal(criterionFail.passing_result, SCORING_OUTCOME.FAIL);

    const ratingConfig = {
      scale_type: SCORING_SCALE_TYPE.RATING,
      scale_min: 1,
      scale_max: 5,
      passing_threshold: 70,
      rating_map: { Poor: 1, Average: 3, Good: 4, Excellent: 5 },
      criteria: [{ _id: "r1", name: "Culture Fit", min_score: 1, max_score: 5, weight: 100 }],
    };
    const ratingResult = calculateWeightedScorecard(ratingConfig, [
      { criterion_id: "r1", raw_rating: "Excellent" },
    ]);
    assert.equal(ratingResult.calculated_score, 100);
    assert.equal(ratingResult.passing_result, SCORING_OUTCOME.PASS);
  });

  it("aggregates panel scores in AVERAGE and WEIGHTED modes and flags discrepancies", () => {
    const cards = [
      { status: SCORECARD_STATUS.SUBMITTED, calculated_score: 90, evaluator_weight: 2 },
      { status: SCORECARD_STATUS.FINALIZED, calculated_score: 50, evaluator_weight: 1 },
    ];

    const avgDiscrepancy = aggregatePanelScores(cards, {
      aggregation_mode: SCORING_AGGREGATION_MODE.AVERAGE,
      discrepancy_threshold: 25,
      passing_threshold: 60,
      minimum_required_evaluators: 2,
    });
    assert.equal(avgDiscrepancy.aggregated_score, 70);
    assert.equal(avgDiscrepancy.spread, 40);
    assert.equal(avgDiscrepancy.discrepancy_detected, true);
    assert.equal(avgDiscrepancy.outcome, SCORING_OUTCOME.REVIEW_REQUIRED);

    const weightedAligned = aggregatePanelScores(
      [
        { status: SCORECARD_STATUS.FINALIZED, calculated_score: 80, evaluator_weight: 3 },
        { status: SCORECARD_STATUS.FINALIZED, calculated_score: 60, evaluator_weight: 1 },
      ],
      {
        aggregation_mode: SCORING_AGGREGATION_MODE.WEIGHTED,
        discrepancy_threshold: 25,
        passing_threshold: 70,
        minimum_required_evaluators: 2,
      },
    );
    assert.equal(weightedAligned.aggregated_score, 75);
    assert.equal(weightedAligned.discrepancy_detected, false);
    assert.equal(weightedAligned.outcome, SCORING_OUTCOME.PASS);
  });

  it("manages versioned scoring config creation and activation", async () => {
    const examId = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const actor = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };

    tbl_exam.findById = async () => ({ _id: examId, institute_id: instId, exam_name: "Tech Round" });
    tbl_scoring_config.findOne = () => sortChain({ version: 2 });
    let archivedOld = false;
    tbl_scoring_config.updateMany = async () => {
      archivedOld = true;
      return { modifiedCount: 1 };
    };
    tbl_scoring_config.create = async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc });
    tbl_audit_log.create = async (doc) => doc;

    const created = await createScoringConfig(
      examId,
      {
        title: "Backend Rubric",
        activate: true,
        criteria: [{ name: "Coding", weight: 100, min_score: 0, max_score: 10 }],
      },
      actor,
    );
    assert.equal(created.version, 3);
    assert.equal(created.status, SCORING_CONFIG_STATUS.ACTIVE);
    assert.equal(archivedOld, true);

    const cfgId = new mongoose.Types.ObjectId();
    tbl_scoring_config.findById = async () => ({
      _id: cfgId,
      exam_id: examId,
      institute_id: instId,
      version: 4,
      status: SCORING_CONFIG_STATUS.DRAFT,
      async save() {
        return this;
      },
    });
    const activated = await activateScoringConfig(cfgId, actor);
    assert.equal(activated.status, SCORING_CONFIG_STATUS.ACTIVE);
  });

  it("supports scorecard draft/submit/finalize/reopen, idempotency, concurrency, and isolation", async () => {
    const instId = new mongoose.Types.ObjectId();
    const examId = new mongoose.Types.ObjectId();
    const sessionId = new mongoose.Types.ObjectId();
    const studentId = new mongoose.Types.ObjectId();
    const evalA = new mongoose.Types.ObjectId();
    const evalB = new mongoose.Types.ObjectId();
    const managerId = new mongoose.Types.ObjectId();
    const configId = new mongoose.Types.ObjectId();

    const sessionDoc = {
      _id: sessionId,
      exam_id: examId,
      institute_id: instId,
      student_id: studentId,
      interviewers: [{ user_id: evalA }, { user_id: evalB }],
      result_published: false,
      final_score: null,
      passed: null,
      async save() {
        return this;
      },
    };
    const activeConfig = {
      _id: configId,
      exam_id: examId,
      institute_id: instId,
      version: 1,
      status: SCORING_CONFIG_STATUS.ACTIVE,
      scale_type: SCORING_SCALE_TYPE.NUMERIC,
      passing_threshold: 60,
      discrepancy_threshold: 25,
      aggregation_mode: SCORING_AGGREGATION_MODE.AVERAGE,
      minimum_required_evaluators: 1,
      isolate_evaluator_scores: true,
      criteria: [{ _id: "c1", name: "Core", min_score: 0, max_score: 10, weight: 100 }],
    };

    const storedCards = [];
    tbl_interview.findById = async () => sessionDoc;
    tbl_scoring_config.findOne = () => sortChain(activeConfig);
    tbl_scoring_config.findById = async () => activeConfig;
    tbl_audit_log.create = async (doc) => doc;
    tbl_scorecard.findOne = async (query) => {
      if (query.idempotency_key) {
        return storedCards.find((c) => c.idempotency_key === query.idempotency_key) || null;
      }
      return (
        storedCards.find(
          (c) =>
            String(c.session_id) === String(query.session_id) &&
            String(c.evaluator_id) === String(query.evaluator_id),
        ) || null
      );
    };
    tbl_scorecard.create = async (doc) => {
      const saved = {
        _id: new mongoose.Types.ObjectId(),
        ...doc,
        async save() {
          return this;
        },
      };
      storedCards.push(saved);
      return saved;
    };
    tbl_scorecard.find = async () => storedCards;
    tbl_scorecard.findById = async (id) =>
      storedCards.find((c) => String(c._id) === String(id)) || null;

    // 1. Student blocked from submitting
    await assert.rejects(
      () =>
        saveOrSubmitScorecard(
          sessionId,
          { criterion_scores: [{ criterion_id: "c1", score: 10 }] },
          { userId: studentId, role: "Student", instituteId: instId },
        ),
      /Students cannot submit/,
    );

    // 2. Evaluator A submits with forged calculated_score -> server recalculates to 80
    const submitRes = await saveOrSubmitScorecard(
      sessionId,
      {
        criterion_scores: [{ criterion_id: "c1", score: 8 }],
        calculated_score: 100,
        submit: true,
        idempotency_key: "key-evalA-1",
      },
      { userId: evalA, role: "Evaluator", instituteId: instId },
    );
    assert.equal(submitRes.idempotent_replay, false);
    assert.equal(submitRes.scorecard.calculated_score, 80);
    assert.equal(submitRes.scorecard.status, SCORECARD_STATUS.SUBMITTED);

    // 3. Idempotent replay
    const replayRes = await saveOrSubmitScorecard(
      sessionId,
      {
        criterion_scores: [{ criterion_id: "c1", score: 2 }],
        submit: true,
        idempotency_key: "key-evalA-1",
      },
      { userId: evalA, role: "Evaluator", instituteId: instId },
    );
    assert.equal(replayRes.idempotent_replay, true);
    assert.equal(replayRes.scorecard.calculated_score, 80);

    // 4. Optimistic concurrency conflict
    await assert.rejects(
      () =>
        saveOrSubmitScorecard(
          sessionId,
          {
            criterion_scores: [{ criterion_id: "c1", score: 9 }],
            expected_version: 99,
          },
          { userId: evalA, role: "Evaluator", instituteId: instId },
        ),
      /version conflict/,
    );

    // 5. Evaluator B submits -> Evaluator A cannot see Evaluator B's scorecard (isolation)
    await saveOrSubmitScorecard(
      sessionId,
      { criterion_scores: [{ criterion_id: "c1", score: 7 }], submit: true },
      { userId: evalB, role: "Evaluator", instituteId: instId },
    );

    const isolatedView = await getSessionScorecards(sessionId, {
      userId: evalA,
      role: "Evaluator",
      instituteId: instId,
    });
    assert.equal(isolatedView.isolated, true);
    assert.equal(isolatedView.scorecards.length, 1);
    assert.equal(String(isolatedView.scorecards[0].evaluator_id), String(evalA));

    // 6. Manager sees both scorecards & finalizes Eval A -> updates sessionDoc
    const managerActor = { userId: managerId, role: "TPO", instituteId: instId };
    const managerView = await getSessionScorecards(sessionId, managerActor);
    assert.equal(managerView.isolated, false);
    assert.equal(managerView.scorecards.length, 2);
    assert.equal(managerView.aggregation.aggregated_score, 75);

    const finalized = await finalizeScorecard(submitRes.scorecard._id, {}, managerActor);
    assert.equal(finalized.scorecard.status, SCORECARD_STATUS.FINALIZED);
    assert.equal(sessionDoc.final_score, 75);
    assert.equal(sessionDoc.passed, true);

    // 7. Reopen requires reason and preserves score history
    await assert.rejects(
      () => reopenScorecard(submitRes.scorecard._id, { reason: "no" }, managerActor),
      /minimum 5 characters/,
    );
    const reopened = await reopenScorecard(
      submitRes.scorecard._id,
      { reason: "Evaluator requested rubric clarification" },
      managerActor,
    );
    assert.equal(reopened.status, SCORECARD_STATUS.IN_PROGRESS);
    assert.equal(reopened.score_history.some((h) => h.action === "REOPENED"), true);

    // 8. Student confidentiality when unpublished
    const studentView = await getSessionScorecards(sessionId, {
      userId: studentId,
      role: "Student",
      instituteId: instId,
    });
    assert.equal(studentView.final_score, null);
    assert.equal(studentView.scorecards.length, 0);

    // 9. Cross-tenant rejected
    await assert.rejects(
      () =>
        getSessionScorecards(sessionId, {
          userId: evalA,
          role: "Evaluator",
          instituteId: new mongoose.Types.ObjectId(),
        }),
      /Cross-tenant/,
    );
  });
});
