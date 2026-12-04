import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_test_series, {
  TEST_SERIES_STATUS,
  TEST_SERIES_UNLOCK_MODE,
  tbl_test_series_enrollment,
} from "../src/modules/testSeries/testSeries.model.js";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import {
  addTestToSeries,
  bulkEnrollStudentsInSeries,
  createTestSeries,
  deleteDraftTestSeries,
  enrollStudentInSeries,
  evaluateSeriesTestStates,
  getSeriesAnalytics,
  reorderSeriesTests,
  startSeriesTest,
  transitionTestSeriesStatus,
} from "../src/modules/testSeries/testSeries.service.js";

const originals = {
  seriesFindOne: tbl_test_series.findOne,
  seriesCreate: tbl_test_series.create,
  seriesFindById: tbl_test_series.findById,
  enrollFindOne: tbl_test_series_enrollment.findOne,
  enrollCreate: tbl_test_series_enrollment.create,
  enrollFind: tbl_test_series_enrollment.find,
  enrollCount: tbl_test_series_enrollment.countDocuments,
  mockFindById: MockTest.findById,
  questionFind: Question.find,
  attemptFind: TestAttempt.find,
  attemptFindOne: TestAttempt.findOne,
  attemptCreate: TestAttempt.create,
  studentFindById: tbl_student.findById,
  studentFind: tbl_student.find,
  tpoFindById: tbl_tpo.findById,
  notifCreate: tbl_notification.create,
};

afterEach(() => {
  tbl_test_series.findOne = originals.seriesFindOne;
  tbl_test_series.create = originals.seriesCreate;
  tbl_test_series.findById = originals.seriesFindById;
  tbl_test_series_enrollment.findOne = originals.enrollFindOne;
  tbl_test_series_enrollment.create = originals.enrollCreate;
  tbl_test_series_enrollment.find = originals.enrollFind;
  tbl_test_series_enrollment.countDocuments = originals.enrollCount;
  MockTest.findById = originals.mockFindById;
  Question.find = originals.questionFind;
  TestAttempt.find = originals.attemptFind;
  TestAttempt.findOne = originals.attemptFindOne;
  TestAttempt.create = originals.attemptCreate;
  tbl_student.findById = originals.studentFindById;
  tbl_student.find = originals.studentFind;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_notification.create = originals.notifCreate;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-02 Test Series Management", () => {
  test("1. Creation, duplicate series_code prevention, test assignment, duplicate test prevention, reordering, and publish safeguard", async () => {
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const tpoActor = { userId: String(tpoId), role: "TPO" };

    // Duplicate series_code rejected (409)
    tbl_test_series.findOne = async () => ({ _id: oid(), series_code: "TS-2026" });
    await assert.rejects(
      () => createTestSeries({ title: "Series A", series_code: "TS-2026" }, tpoActor),
      (err) => err.statusCode === 409,
    );

    // Create succeeds
    tbl_test_series.findOne = async () => null;
    tbl_test_series.create = async (doc) => ({ _id: oid(), ...doc });
    const created = await createTestSeries({ title: "Placement Prep", series_code: "ts-2026" }, tpoActor);
    assert.equal(created.series_code, "TS-2026");
    assert.equal(created.status, TEST_SERIES_STATUS.DRAFT);

    // Add tests, prevent duplicate mock_test_id, and reorder
    const mt1 = oid();
    const mt2 = oid();
    const item1Id = oid();
    const item2Id = oid();
    const seriesDoc = {
      _id: created._id,
      institute_id: instId,
      title: "Placement Prep",
      series_code: "TS-2026",
      status: TEST_SERIES_STATUS.DRAFT,
      max_attempts: 1,
      tests: [],
      async save() {
        return this;
      },
    };
    seriesDoc.tests.push = function (item) {
      const id = this.length === 0 ? item1Id : item2Id;
      return Array.prototype.push.call(this, { _id: id, ...item });
    };

    tbl_test_series.findById = async () => seriesDoc;
    MockTest.findById = async (id) => ({ _id: id, duration_minutes: 30, total_questions: 10, marks_per_question: 1 });

    await addTestToSeries(seriesDoc._id, { mock_test_id: mt1 }, tpoActor);
    await addTestToSeries(seriesDoc._id, { mock_test_id: mt2 }, tpoActor);
    assert.equal(seriesDoc.tests.length, 2);

    // Duplicate test rejected
    await assert.rejects(
      () => addTestToSeries(seriesDoc._id, { mock_test_id: mt1 }, tpoActor),
      (err) => err.statusCode === 409,
    );

    // Reorder
    await reorderSeriesTests(seriesDoc._id, [item2Id, item1Id], tpoActor);
    assert.equal(String(seriesDoc.tests[0]._id), String(item2Id));
    assert.equal(seriesDoc.tests[0].sequence, 1);

    // Publish
    await transitionTestSeriesStatus(seriesDoc._id, TEST_SERIES_STATUS.PUBLISHED, tpoActor);
    assert.equal(seriesDoc.status, TEST_SERIES_STATUS.PUBLISHED);

    // Cannot delete published series with enrollments
    tbl_test_series_enrollment.countDocuments = async () => 3;
    await assert.rejects(
      () => deleteDraftTestSeries(seriesDoc._id, tpoActor),
      (err) => err.statusCode === 409,
    );
  });

  test("2. Sequential, PREVIOUS_PASSED, DATE_BASED unlocking, attempt limits, and progress calculation", async () => {
    const mt1 = oid();
    const mt2 = oid();
    const mt3 = oid();
    const futureDate = new Date(Date.now() + 86400 * 1000);

    const series = {
      _id: oid(),
      passing_percentage: 50,
      max_attempts: 1,
      unlock_mode: TEST_SERIES_UNLOCK_MODE.PREVIOUS_PASSED,
      tests: [
        { _id: oid(), sequence: 1, mock_test_id: mt1, max_attempts: 1, is_active: true },
        { _id: oid(), sequence: 2, mock_test_id: mt2, max_attempts: 1, is_active: true },
        { _id: oid(), sequence: 3, mock_test_id: mt3, max_attempts: 1, unlock_mode: TEST_SERIES_UNLOCK_MODE.DATE_BASED, available_from: futureDate, is_active: true },
      ],
    };

    // Attempt 1 failed (30/100 < 50%) -> Test 2 remains locked!
    const failedAttempts = [
      { mock_test_id: mt1, status: "completed", score: 30, max_score: 100, time_taken_seconds: 600 },
    ];
    const evalFail = evaluateSeriesTestStates(series, failedAttempts);
    assert.equal(evalFail.tests[0].is_unlocked, true);
    assert.equal(evalFail.tests[0].can_start, false); // max_attempts=1 reached
    assert.equal(evalFail.tests[1].is_unlocked, false); // locked because prev not passed
    assert.equal(evalFail.tests[2].is_unlocked, false); // locked because future date
    assert.equal(evalFail.progress.testsCompleted, 1);
    assert.equal(evalFail.progress.testsFailed, 1);

    // Attempt 1 passed (80/100 >= 50%) -> Test 2 unlocks!
    const passedAttempts = [
      { mock_test_id: mt1, status: "completed", score: 80, max_score: 100, time_taken_seconds: 500 },
    ];
    const evalPass = evaluateSeriesTestStates(series, passedAttempts);
    assert.equal(evalPass.tests[1].is_unlocked, true);
    assert.equal(evalPass.tests[1].can_start, true);
    assert.equal(evalPass.progress.testsPassed, 1);
    assert.equal(evalPass.progress.completionPercentage, 33.33);
  });

  test("3. Enrollment, eligibility validation, duplicate prevention, bulk enrollment, startSeriesTest delegation, and analytics", async () => {
    const instId = oid();
    const tpoId = oid();
    const deptEligible = oid();
    const deptOther = oid();
    const stu1 = oid();
    const stu2 = oid();
    const mt1 = oid();
    const q1 = oid();
    const item1 = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const tpoActor = { userId: String(tpoId), role: "TPO" };
    const stuActor = { userId: String(stu1), role: "Student" };

    const series = {
      _id: oid(),
      institute_id: instId,
      title: "DSA Series",
      series_code: "DSA-1",
      status: TEST_SERIES_STATUS.PUBLISHED,
      unlock_mode: TEST_SERIES_UNLOCK_MODE.ALL_IMMEDIATE,
      max_attempts: 1,
      passing_percentage: 40,
      settings: { allow_self_enrollment: true, eligible_department_ids: [deptEligible] },
      tests: [{ _id: item1, sequence: 1, mock_test_id: mt1, max_attempts: 1, is_active: true }],
    };
    tbl_test_series.findById = async () => series;
    tbl_test_series_enrollment.findOne = async () => null;
    tbl_test_series_enrollment.create = async (d) => ({ _id: oid(), ...d });
    tbl_notification.create = async () => ({});

    // Ineligible student rejected
    tbl_student.findById = async () => ({ _id: stu2, branch_id: deptOther });
    await assert.rejects(
      () => enrollStudentInSeries(series._id, null, { userId: String(stu2), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    // Eligible student enrolls
    tbl_student.findById = async () => ({ _id: stu1, institute_id: instId, branch_id: deptEligible });
    const enrolled = await enrollStudentInSeries(series._id, null, stuActor);
    assert.equal(enrolled.enrollment_source, "SELF");

    // Duplicate enrollment blocked
    tbl_test_series_enrollment.findOne = async () => enrolled;
    await assert.rejects(
      () => enrollStudentInSeries(series._id, null, stuActor),
      (err) => err.statusCode === 409,
    );

    // Student cannot call Manager createTestSeries
    await assert.rejects(
      () => createTestSeries({ title: "Hack", series_code: "HACK" }, stuActor),
      (err) => err.statusCode === 403,
    );

    // Bulk enroll
    tbl_student.find = async () => [
      { _id: stu1, branch_id: deptEligible },
      { _id: stu2, branch_id: deptOther },
    ];
    tbl_test_series_enrollment.findOne = async () => null;
    const bulkRes = await bulkEnrollStudentsInSeries(series._id, { department_id: deptEligible }, tpoActor);
    assert.equal(bulkRes.enrolledCount, 1);
    assert.equal(bulkRes.skippedCount, 1);

    // startSeriesTest delegates to MockTest/TestAttempt and sanitizes answers
    tbl_test_series_enrollment.findOne = async () => ({
      _id: oid(),
      status: "ENROLLED",
      async save() {},
    });
    TestAttempt.find = async () => [];
    TestAttempt.findOne = async () => null;
    MockTest.findById = async () => ({
      _id: mt1,
      duration_minutes: 20,
      marks_per_question: 2,
      questions: [q1],
    });
    Question.find = async () => [
      { _id: q1, question_text: "Q1", correct_option_index: 0, explanation: "ans", options: [{ _id: oid(), text: "A" }] },
    ];
    TestAttempt.create = async (doc) => ({ _id: oid(), ...doc });

    const started = await startSeriesTest(series._id, item1, stuActor);
    assert.equal(started.questions[0].correct_option_index, undefined);
    assert.equal(started.remaining_seconds, 1200);

    // Series Analytics
    tbl_test_series_enrollment.find = async () => [{ student_id: stu1 }];
    TestAttempt.find = async () => [
      { student_id: stu1, mock_test_id: mt1, status: "completed", score: 2, max_score: 2, time_taken_seconds: 100 },
    ];
    const analytics = await getSeriesAnalytics(series._id, tpoActor);
    assert.equal(analytics.total_enrolled, 1);
    assert.equal(analytics.completed_students, 1);
    assert.equal(analytics.completion_rate, 100);
    assert.equal(analytics.test_wise[0].pass_percentage, 100);
  });
});
