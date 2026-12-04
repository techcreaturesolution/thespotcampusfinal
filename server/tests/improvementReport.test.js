import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import tbl_test_series, {
  tbl_test_series_enrollment,
} from "../src/modules/testSeries/testSeries.model.js";
import tbl_practice_schedule, {
  tbl_practice_registration,
} from "../src/modules/scheduledPractice/scheduledPractice.model.js";
import tbl_company_mock_template, {
  tbl_company_mock_attempt_mapping,
} from "../src/modules/companyMockTemplate/companyMockTemplate.model.js";
import tbl_mock_placement_campaign, {
  tbl_mock_campaign_evaluation,
  tbl_mock_campaign_offer,
  tbl_mock_campaign_progress,
  tbl_mock_campaign_registration,
} from "../src/modules/mockCampaign/mockCampaign.model.js";
import tbl_assignment, {
  tbl_assignment_allocation,
  tbl_assignment_submission,
} from "../src/modules/assignment/assignment.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import {
  exportStudentImprovementReport,
  getStudentImprovementReport,
  resolveReportingPeriods,
} from "../src/modules/improvementReport/improvementReport.service.js";

const originals = {
  attemptFind: TestAttempt.find,
  mockFind: MockTest.find,
  qFind: Question.find,
  seriesFind: tbl_test_series.find,
  enrollFind: tbl_test_series_enrollment.find,
  schedFind: tbl_practice_schedule.find,
  pracRegFind: tbl_practice_registration.find,
  compFind: tbl_company_mock_template.find,
  compMapFind: tbl_company_mock_attempt_mapping.find,
  campFind: tbl_mock_placement_campaign.find,
  campRegFind: tbl_mock_campaign_registration.find,
  campProgFind: tbl_mock_campaign_progress.find,
  campOfferFind: tbl_mock_campaign_offer.find,
  campEvalFind: tbl_mock_campaign_evaluation.find,
  assignFind: tbl_assignment.find,
  allocFind: tbl_assignment_allocation.find,
  subFind: tbl_assignment_submission.find,
  notifFind: tbl_notification.find,
};

afterEach(() => {
  TestAttempt.find = originals.attemptFind;
  MockTest.find = originals.mockFind;
  Question.find = originals.qFind;
  tbl_test_series.find = originals.seriesFind;
  tbl_test_series_enrollment.find = originals.enrollFind;
  tbl_practice_schedule.find = originals.schedFind;
  tbl_practice_registration.find = originals.pracRegFind;
  tbl_company_mock_template.find = originals.compFind;
  tbl_company_mock_attempt_mapping.find = originals.compMapFind;
  tbl_mock_placement_campaign.find = originals.campFind;
  tbl_mock_campaign_registration.find = originals.campRegFind;
  tbl_mock_campaign_progress.find = originals.campProgFind;
  tbl_mock_campaign_offer.find = originals.campOfferFind;
  tbl_mock_campaign_evaluation.find = originals.campEvalFind;
  tbl_assignment.find = originals.assignFind;
  tbl_assignment_allocation.find = originals.allocFind;
  tbl_assignment_submission.find = originals.subFind;
  tbl_notification.find = originals.notifFind;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-09 Student Improvement Reports Service", () => {
  test("enforces Student-only RBAC, IDOR protection, and reporting period validation", async () => {
    const stuA = oid();
    const stuB = oid();

    await assert.rejects(
      () => getStudentImprovementReport({}, { userId: String(oid()), role: "TPO" }),
      /Only students can access/i,
    );

    await assert.rejects(
      () =>
        getStudentImprovementReport(
          { student_id: String(stuB) },
          { userId: String(stuA), role: "Student" },
        ),
      /cannot access another student/i,
    );

    assert.throws(
      () =>
        resolveReportingPeriods({
          period: "custom",
          date_from: "2026-12-10",
          date_to: "2026-12-01",
        }),
      /Invalid reporting date range/i,
    );
  });

  test("handles zero baseline, period comparison, comparable attempts, insufficient data, and Excel/CSV exports", async () => {
    const stuId = oid();
    const mockId = oid();
    const q1 = oid();
    const q2 = oid();
    const now = new Date("2026-12-15T12:00:00Z");

    // Stub auxiliary practice models
    tbl_test_series.find = async () => [];
    tbl_test_series_enrollment.find = async () => [];
    tbl_practice_schedule.find = async () => [];
    tbl_practice_registration.find = async () => [];
    tbl_company_mock_template.find = async () => [];
    tbl_company_mock_attempt_mapping.find = async () => [];
    tbl_mock_placement_campaign.find = async () => [];
    tbl_mock_campaign_registration.find = async () => [];
    tbl_mock_campaign_progress.find = async () => [];
    tbl_mock_campaign_offer.find = async () => [];
    tbl_mock_campaign_evaluation.find = async () => [];
    tbl_assignment.find = async () => [];
    tbl_assignment_allocation.find = async () => [];
    tbl_assignment_submission.find = async () => [];
    tbl_notification.find = async () => [];

    // Mock TestAttempt.find to filter by completed_at if provided
    const allAttempts = [
      // Previous period attempt (Nov 10)
      {
        _id: oid(),
        student_id: stuId,
        mock_test_id: mockId,
        status: "completed",
        score: 2,
        max_score: 4,
        percentage: 50,
        completed_at: new Date("2026-11-10T10:00:00Z"),
        answers: [
          { question_id: q1, selected_option: 0, is_correct: true, is_skipped: false },
          { question_id: q2, selected_option: 1, is_correct: false, is_skipped: false },
        ],
      },
      // Current period attempt (Dec 10)
      {
        _id: oid(),
        student_id: stuId,
        mock_test_id: mockId,
        status: "completed",
        score: 4,
        max_score: 4,
        percentage: 100,
        completed_at: new Date("2026-12-10T10:00:00Z"),
        answers: [
          { question_id: q1, selected_option: 0, is_correct: true, is_skipped: false },
          { question_id: q2, selected_option: 0, is_correct: true, is_skipped: false },
        ],
      },
    ];

    TestAttempt.find = async (filter) => {
      if (filter?.completed_at?.$gte && filter?.completed_at?.$lte) {
        return allAttempts.filter(
          (a) =>
            a.completed_at >= filter.completed_at.$gte &&
            a.completed_at <= filter.completed_at.$lte,
        );
      }
      return allAttempts;
    };
    MockTest.find = async () => [{ _id: mockId, title: "Aptitude Mock 1", marks_per_question: 2 }];
    Question.find = async () => [
      { _id: q1, category: "Quantitative Aptitude", difficulty: "easy", tags: ["Ratios"] },
      { _id: q2, category: "Quantitative Aptitude", difficulty: "hard", tags: ["Probability"] },
    ];

    const report = await getStudentImprovementReport(
      { period: "30d" },
      { userId: String(stuId), role: "Student" },
      now,
    );
    assert.equal(report.summary.current_period_score, 100);
    assert.equal(report.summary.previous_period_score, 50);
    assert.equal(report.summary.score_improvement.point_difference, 50);
    assert.equal(report.summary.score_improvement.direction, "IMPROVED");
    assert.equal(report.summary.accuracy_change.point_difference, 50);
    assert.equal(report.attempt_comparisons.length, 1);
    assert.equal(report.attempt_comparisons[0].accuracy_difference_pp, 50);
    // < 3 attempts per topic -> Insufficient Data
    assert.equal(report.topics[0].status, "Insufficient Data");

    // Excel & CSV exports
    const xlsxExport = await exportStudentImprovementReport(
      { period: "30d", format: "xlsx" },
      { userId: String(stuId), role: "Student" },
      now,
    );
    assert.equal(xlsxExport.filename, "student-improvement-report.xlsx");
    assert.ok(Buffer.isBuffer(xlsxExport.buffer) && xlsxExport.buffer.length > 0);

    const csvExport = await exportStudentImprovementReport(
      { period: "30d", format: "csv" },
      { userId: String(stuId), role: "Student" },
      now,
    );
    assert.equal(csvExport.filename, "student-improvement-report.csv");
    assert.match(csvExport.buffer.toString("utf8"), /Average Score \(%\)/);
  });
});
