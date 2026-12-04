import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_assessment_integration_mapping, {
  ASSESSMENT_SOURCE_TYPE,
} from "../src/modules/examIntegration/examIntegration.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import tbl_test_series, {
  TEST_SERIES_STATUS,
  tbl_test_series_enrollment,
} from "../src/modules/testSeries/testSeries.model.js";
import tbl_practice_schedule, {
  PRACTICE_SCHEDULE_STATUS,
  tbl_practice_registration,
} from "../src/modules/scheduledPractice/scheduledPractice.model.js";
import tbl_mock_placement_campaign, {
  MOCK_CAMPAIGN_STATUS,
  tbl_mock_campaign_evaluation,
  tbl_mock_campaign_registration,
  tbl_mock_campaign_stage,
} from "../src/modules/mockCampaign/mockCampaign.model.js";
import tbl_assignment, {
  ASSIGNMENT_STATUS,
  ASSIGNMENT_TYPE,
} from "../src/modules/assignment/assignment.model.js";
import {
  getUnifiedAttemptResult,
  getUnifiedAttemptState,
  launchUnifiedAssessment,
  saveUnifiedAnswers,
  submitUnifiedAttempt,
} from "../src/modules/examIntegration/examIntegration.service.js";

const originals = {
  mapFindOne: tbl_assessment_integration_mapping.findOne,
  mapCreate: tbl_assessment_integration_mapping.create,
  attemptFindOne: TestAttempt.findOne,
  attemptFindById: TestAttempt.findById,
  attemptFind: TestAttempt.find,
  attemptCreate: TestAttempt.create,
  mockFindById: MockTest.findById,
  qFind: Question.find,
  seriesFindById: tbl_test_series.findById,
  enrollFindOne: tbl_test_series_enrollment.findOne,
  schedFindById: tbl_practice_schedule.findById,
  pracRegFindOne: tbl_practice_registration.findOne,
  campFindById: tbl_mock_placement_campaign.findById,
  campRegFindOne: tbl_mock_campaign_registration.findOne,
  campStageFindById: tbl_mock_campaign_stage.findById,
  campEvalCreate: tbl_mock_campaign_evaluation.create,
  assignFindById: tbl_assignment.findById,
};

afterEach(() => {
  tbl_assessment_integration_mapping.findOne = originals.mapFindOne;
  tbl_assessment_integration_mapping.create = originals.mapCreate;
  TestAttempt.findOne = originals.attemptFindOne;
  TestAttempt.findById = originals.attemptFindById;
  TestAttempt.find = originals.attemptFind;
  TestAttempt.create = originals.attemptCreate;
  MockTest.findById = originals.mockFindById;
  Question.find = originals.qFind;
  tbl_test_series.findById = originals.seriesFindById;
  tbl_test_series_enrollment.findOne = originals.enrollFindOne;
  tbl_practice_schedule.findById = originals.schedFindById;
  tbl_practice_registration.findOne = originals.pracRegFindOne;
  tbl_mock_placement_campaign.findById = originals.campFindById;
  tbl_mock_campaign_registration.findOne = originals.campRegFindOne;
  tbl_mock_campaign_stage.findById = originals.campStageFindById;
  tbl_mock_campaign_evaluation.create = originals.campEvalCreate;
  tbl_assignment.findById = originals.assignFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-12 Unified Exam Engine Integration Service", () => {
  test("launches TEST_SERIES, SCHEDULED_PRACTICE, MOCK_CAMPAIGN, and rejects subjective ASSIGNMENT", async () => {
    const stuId = oid();
    const mockId = oid();
    const q1 = oid();
    const stuActor = { userId: String(stuId), role: "Student" };

    await assert.rejects(
      () => launchUnifiedAssessment("SCHEDULED_PRACTICE", String(oid()), {}, { userId: String(oid()), role: "TPO" }),
      /Only students/i,
    );

    // 1. Subjective FILE_UPLOAD assignment rejected
    const assignId = oid();
    tbl_assignment.findById = async () => ({
      _id: assignId,
      assignment_type: ASSIGNMENT_TYPE.FILE_UPLOAD,
      status: ASSIGNMENT_STATUS.PUBLISHED,
      is_deleted: false,
    });
    await assert.rejects(
      () => launchUnifiedAssessment(ASSESSMENT_SOURCE_TYPE.ASSIGNMENT_OBJECTIVE, String(assignId), {}, stuActor),
      /Only objective MCQ\/MULTIPLE_SELECT/i,
    );

    // 2. Scheduled Practice launch through unified layer
    const schId = oid();
    const attId = oid();
    tbl_practice_schedule.findById = async () => ({
      _id: schId,
      mock_test_id: mockId,
      status: PRACTICE_SCHEDULE_STATUS.PUBLISHED,
      start_at: new Date("2026-12-10T10:00:00Z"),
      end_at: new Date("2026-12-10T12:00:00Z"),
      duration_minutes: 60,
      registration_required: false,
      is_deleted: false,
    });
    MockTest.findById = async () => ({ _id: mockId, duration_minutes: 60, questions: [q1] });
    TestAttempt.findOne = async () => null;
    TestAttempt.find = async () => [];
    Question.find = async () => [
      { _id: q1, question_text: "Q1", options: [{ _id: oid(), text: "A" }], correct_option_index: 0 },
    ];
    TestAttempt.create = async (d) => ({ _id: attId, ...d });
    tbl_assessment_integration_mapping.findOne = async () => null;
    let mappedDoc = null;
    tbl_assessment_integration_mapping.create = async (d) => {
      mappedDoc = { _id: oid(), ...d };
      return mappedDoc;
    };

    const schedLaunch = await launchUnifiedAssessment(
      ASSESSMENT_SOURCE_TYPE.SCHEDULED_PRACTICE,
      String(schId),
      {},
      stuActor,
      new Date("2026-12-10T10:30:00Z"),
    );
    assert.equal(schedLaunch.source_type, "SCHEDULED_PRACTICE");
    assert.equal(schedLaunch.questions.length, 1);
    assert.equal("correct_option_index" in schedLaunch.questions[0], false);
    assert.equal(String(mappedDoc.attempt_id), String(attId));

    // 3. Mock Campaign assessment stage launch
    const campId = oid();
    const stageId = oid();
    tbl_mock_placement_campaign.findById = async () => ({
      _id: campId,
      status: MOCK_CAMPAIGN_STATUS.ONGOING,
      is_deleted: false,
    });
    tbl_mock_campaign_registration.findOne = async () => ({ _id: oid(), status: "REGISTERED" });
    tbl_mock_campaign_stage.findById = async () => ({
      _id: stageId,
      campaign_id: campId,
      is_enabled: true,
      mock_test_id: mockId,
    });
    const campLaunch = await launchUnifiedAssessment(
      ASSESSMENT_SOURCE_TYPE.MOCK_CAMPAIGN,
      String(campId),
      { stage_id: String(stageId) },
      stuActor,
      new Date("2026-12-10T10:30:00Z"),
    );
    assert.equal(campLaunch.source_type, "MOCK_CAMPAIGN");
    assert.equal(campLaunch.questions.length, 1);

    // 4. Test Series launch
    const seriesId = oid();
    const testItemId = oid();
    tbl_test_series.findById = async () => ({
      _id: seriesId,
      status: TEST_SERIES_STATUS.PUBLISHED,
      unlock_mode: "ALL_IMMEDIATE",
      tests: [{ _id: testItemId, mock_test_id: mockId, sequence_order: 1 }],
      max_attempts_per_test: 2,
    });
    tbl_test_series_enrollment.findOne = async () => ({
      _id: oid(),
      status: "ENROLLED",
      save: async function () {
        return this;
      },
    });
    const seriesLaunch = await launchUnifiedAssessment(
      ASSESSMENT_SOURCE_TYPE.TEST_SERIES,
      String(seriesId),
      { test_item_id: String(testItemId) },
      stuActor,
    );
    assert.equal(seriesLaunch.source_type, "TEST_SERIES");
  });

  test("autosave, resume, server expiry auto-submit, negative marking, duplicate submit guard, IDOR, and resilient downstream sync work", async () => {
    const stuA = oid();
    const stuB = oid();
    const mockId = oid();
    const attId = oid();
    const q1 = oid();
    const q2 = oid();

    const startTime = new Date("2026-12-10T10:00:00Z");
    const attemptDoc = {
      _id: attId,
      student_id: stuA,
      mock_test_id: mockId,
      status: "in_progress",
      started_at: startTime,
      max_score: 4,
      answers: [
        { question_id: q1, selected_option: -1, time_spent_seconds: 0 },
        { question_id: q2, selected_option: -1, time_spent_seconds: 0 },
      ],
      save: async function () {
        return this;
      },
    };

    TestAttempt.findById = async () => attemptDoc;
    MockTest.findById = async () => ({
      _id: mockId,
      duration_minutes: 30,
      marks_per_question: 2,
      negative_marking: true,
      negative_mark_value: 0.5,
      passing_percentage: 50,
    });
    Question.find = async () => [
      { _id: q1, question_text: "Q1", options: [{ _id: oid(), text: "A" }], correct_option_index: 0 },
      { _id: q2, question_text: "Q2", options: [{ _id: oid(), text: "B" }], correct_option_index: 0 },
    ];

    // IDOR: Student B blocked
    await assert.rejects(
      () => getUnifiedAttemptState(String(attId), { userId: String(stuB), role: "Student" }),
      /another student/i,
    );

    // Resume after 10 mins -> 1200s remaining
    const resumed = await getUnifiedAttemptState(
      String(attId),
      { userId: String(stuA), role: "Student" },
      new Date("2026-12-10T10:10:00Z"),
    );
    assert.equal(resumed.remaining_seconds, 1200);
    assert.equal("correct_option_index" in resumed.questions[0], false);

    // Premature result blocked
    await assert.rejects(
      () => getUnifiedAttemptResult(String(attId), { userId: String(stuA), role: "Student" }),
      /not available until/i,
    );

    // Autosave within window
    const saved = await saveUnifiedAnswers(
      String(attId),
      [{ question_id: String(q1), selected_option: 0, time_spent_seconds: 25 }],
      { userId: String(stuA), role: "Student" },
      new Date("2026-12-10T10:15:00Z"),
    );
    assert.equal(saved.saved, true);
    assert.equal(attemptDoc.answers[0].selected_option, 0);

    // Downstream sync throws an error -> authoritative exam submission MUST STILL SUCCEED!
    const mapDoc = {
      source_type: ASSESSMENT_SOURCE_TYPE.MOCK_CAMPAIGN,
      source_id: oid(),
      sub_source_id: oid(),
      attempt_id: attId,
      save: async function () {
        return this;
      },
    };
    tbl_assessment_integration_mapping.findOne = async () => mapDoc;
    tbl_mock_campaign_evaluation.create = async () => {
      throw new Error("Simulated downstream campaign DB timeout");
    };

    // Expired autosave triggers auto-submit (1 right +2, 1 wrong -0.5 => 1.5 / 4 = 37.5% fail)
    const autoSub = await saveUnifiedAnswers(
      String(attId),
      [{ question_id: String(q2), selected_option: 1 }],
      { userId: String(stuA), role: "Student" },
      new Date("2026-12-10T10:40:00Z"), // 40m > 30m limit
    );
    assert.equal(autoSub.auto_submitted, true);
    assert.equal(autoSub.attempt.score, 1.5);
    assert.equal(autoSub.attempt.percentage, 37.5);
    assert.equal(autoSub.attempt.passed, false);
    assert.equal(autoSub.downstream_synced, false);
    assert.match(mapDoc.downstream_sync_error, /Simulated downstream/i);

    // Duplicate submission blocked
    await assert.rejects(
      () => submitUnifiedAttempt(String(attId), [], { userId: String(stuA), role: "Student" }),
      /already been submitted/i,
    );

    // Result available after submission
    const result = await getUnifiedAttemptResult(String(attId), { userId: String(stuA), role: "Student" });
    assert.equal(result.score, 1.5);
  });
});
