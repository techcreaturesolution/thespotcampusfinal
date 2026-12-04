import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import tbl_test_series, {
  tbl_test_series_enrollment,
} from "../src/modules/testSeries/testSeries.model.js";
import tbl_practice_schedule, {
  PRACTICE_SCHEDULE_STATUS,
  tbl_practice_registration,
} from "../src/modules/scheduledPractice/scheduledPractice.model.js";
import tbl_company_mock_template, {
  tbl_company_mock_attempt_mapping,
} from "../src/modules/companyMockTemplate/companyMockTemplate.model.js";
import tbl_mock_placement_campaign, {
  tbl_mock_campaign_progress,
  tbl_mock_campaign_registration,
} from "../src/modules/mockCampaign/mockCampaign.model.js";
import tbl_assignment, {
  tbl_assignment_submission,
  tbl_assignment_submission_version,
} from "../src/modules/assignment/assignment.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import {
  exportStudentPracticeHistory,
  getStudentPracticeHistory,
} from "../src/modules/practiceHistory/practiceHistory.service.js";

const originals = {
  attemptFind: TestAttempt.find,
  mockFind: MockTest.find,
  seriesFind: tbl_test_series.find,
  enrollFind: tbl_test_series_enrollment.find,
  schedFind: tbl_practice_schedule.find,
  pracRegFind: tbl_practice_registration.find,
  compFind: tbl_company_mock_template.find,
  compMapFind: tbl_company_mock_attempt_mapping.find,
  campFind: tbl_mock_placement_campaign.find,
  campRegFind: tbl_mock_campaign_registration.find,
  campProgFind: tbl_mock_campaign_progress.find,
  assignFind: tbl_assignment.find,
  subFind: tbl_assignment_submission.find,
  verFind: tbl_assignment_submission_version.find,
  notifFind: Notification.find,
};

afterEach(() => {
  TestAttempt.find = originals.attemptFind;
  MockTest.find = originals.mockFind;
  tbl_test_series.find = originals.seriesFind;
  tbl_test_series_enrollment.find = originals.enrollFind;
  tbl_practice_schedule.find = originals.schedFind;
  tbl_practice_registration.find = originals.pracRegFind;
  tbl_company_mock_template.find = originals.compFind;
  tbl_company_mock_attempt_mapping.find = originals.compMapFind;
  tbl_mock_placement_campaign.find = originals.campFind;
  tbl_mock_campaign_registration.find = originals.campRegFind;
  tbl_mock_campaign_progress.find = originals.campProgFind;
  tbl_assignment.find = originals.assignFind;
  tbl_assignment_submission.find = originals.subFind;
  tbl_assignment_submission_version.find = originals.verFind;
  Notification.find = originals.notifFind;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-11 Student Practice History Service", () => {
  test("enforces Student-only RBAC, IDOR isolation, and date range validation", async () => {
    const stuA = oid();
    const stuB = oid();

    await assert.rejects(
      () => getStudentPracticeHistory({}, { userId: String(oid()), role: "TPO" }),
      /Only students can access/i,
    );

    await assert.rejects(
      () =>
        getStudentPracticeHistory(
          { student_id: String(stuB) },
          { userId: String(stuA), role: "Student" },
        ),
      /cannot access another student/i,
    );

    await assert.rejects(
      () =>
        getStudentPracticeHistory(
          { date_from: "2026-12-20", date_to: "2026-12-10" },
          { userId: String(stuA), role: "Student" },
        ),
      /Invalid date range/i,
    );
  });

  test("preserves multiple attempts, separates notifications, prevents CANCELLED->MISSED misclassification, protects unpublished marks, and exports XLSX/CSV", async () => {
    const stuId = oid();
    const mockId = oid();
    const att1 = oid();
    const att2 = oid();
    const schCancelled = oid();
    const assignUnpub = oid();
    const campId = oid();
    const now = new Date("2026-12-15T12:00:00Z");

    TestAttempt.find = async () => [
      {
        _id: att1,
        student_id: stuId,
        mock_test_id: mockId,
        status: "completed",
        score: 6,
        max_score: 10,
        percentage: 60,
        started_at: new Date("2026-12-01T10:00:00Z"),
        completed_at: new Date("2026-12-01T10:30:00Z"),
      },
      {
        _id: att2,
        student_id: stuId,
        mock_test_id: mockId,
        status: "completed",
        score: 9,
        max_score: 10,
        percentage: 90,
        started_at: new Date("2026-12-05T10:00:00Z"),
        completed_at: new Date("2026-12-05T10:30:00Z"),
      },
    ];
    MockTest.find = async () => [{ _id: mockId, title: "Quant Mock" }];

    tbl_test_series_enrollment.find = async () => [];
    tbl_practice_registration.find = async () => [
      { schedule_id: schCancelled, status: "REGISTERED", registered_at: new Date("2026-12-02T10:00:00Z") },
    ];
    tbl_practice_schedule.find = async () => [
      {
        _id: schCancelled,
        title: "Cancelled Live Mock",
        status: PRACTICE_SCHEDULE_STATUS.CANCELLED,
        start_at: new Date("2026-12-03T10:00:00Z"),
        end_at: new Date("2026-12-03T11:00:00Z"),
      },
    ];

    tbl_company_mock_attempt_mapping.find = async () => [];
    tbl_mock_campaign_registration.find = async () => [{ campaign_id: campId, status: "REGISTERED" }];
    tbl_mock_campaign_progress.find = async () => [{ campaign_id: campId, overall_status: "IN_PROGRESS" }];
    tbl_mock_placement_campaign.find = async () => [
      { _id: campId, campaign_title: "TCS Sim Drive", mock_company_name: "TCS" },
    ];

    tbl_assignment_submission.find = async () => [
      {
        assignment_id: assignUnpub,
        attempt_number: 2,
        status: "SUBMITTED",
        marks_obtained: 85,
        results_published: false, // Must NOT expose 85!
        submitted_at: new Date("2026-12-06T10:00:00Z"),
      },
    ];
    tbl_assignment_submission_version.find = async () => [
      { assignment_id: assignUnpub, attempt_number: 1 },
      { assignment_id: assignUnpub, attempt_number: 2 },
    ];
    tbl_assignment.find = async () => [{ _id: assignUnpub, title: "DSA Project", total_marks: 100 }];

    Notification.find = async () => [
      { _id: oid(), event_type: "TEST_CANCELLED", title: "Cancelled", message: "Test cancelled" },
    ];

    const history = await getStudentPracticeHistory(
      {},
      { userId: String(stuId), role: "Student" },
      now,
    );

    // 2 attempts + 1 cancelled schedule + 1 campaign + 1 assignment = 5 (notification NOT counted!)
    assert.equal(history.summary.total_activities, 5);
    assert.equal(history.summary.total_test_attempts, 2);
    assert.equal(history.summary.best_score, 9);
    assert.equal(history.notification_history.length, 1);

    const attemptItems = history.timeline.items.filter((i) => i.activity_type === "EXAM_ATTEMPT");
    assert.equal(attemptItems.length, 2);
    assert.equal(attemptItems[0].attempt_number, 2); // newest first

    const schedItem = history.timeline.items.find((i) => i.activity_type === "SCHEDULED_PRACTICE");
    assert.equal(schedItem.status, "CANCELLED"); // NOT MISSED

    const assignItem = history.timeline.items.find((i) => i.activity_type === "ASSIGNMENT");
    assert.equal(assignItem.score, null); // Unpublished marks hidden
    assert.equal(assignItem.submission_versions_count, 2);

    const campItem = history.timeline.items.find((i) => i.activity_type === "MOCK_CAMPAIGN");
    assert.equal(campItem.is_simulated, true);

    // Exports
    const xlsxExport = await exportStudentPracticeHistory(
      { format: "xlsx" },
      { userId: String(stuId), role: "Student" },
      now,
    );
    assert.equal(xlsxExport.filename, "student-practice-history.xlsx");
    assert.ok(Buffer.isBuffer(xlsxExport.buffer) && xlsxExport.buffer.length > 0);

    const csvExport = await exportStudentPracticeHistory(
      { format: "csv" },
      { userId: String(stuId), role: "Student" },
      now,
    );
    assert.equal(csvExport.filename, "student-practice-history.csv");
    assert.match(csvExport.buffer.toString("utf8"), /Quant Mock/);
  });
});
