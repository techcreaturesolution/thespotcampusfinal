import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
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
  tbl_mock_campaign_offer,
  tbl_mock_campaign_progress,
  tbl_mock_campaign_registration,
} from "../src/modules/mockCampaign/mockCampaign.model.js";
import tbl_assignment, {
  tbl_assignment_allocation,
  tbl_assignment_submission,
} from "../src/modules/assignment/assignment.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import { getConsolidatedStudentPracticeDashboard } from "../src/modules/studentPractice/studentPractice.service.js";

const originals = {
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
  assignFind: tbl_assignment.find,
  allocFind: tbl_assignment_allocation.find,
  subFind: tbl_assignment_submission.find,
  attemptFind: TestAttempt.find,
  mockFind: MockTest.find,
  qFind: Question.find,
  notifFind: tbl_notification.find,
};

afterEach(() => {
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
  tbl_assignment.find = originals.assignFind;
  tbl_assignment_allocation.find = originals.allocFind;
  tbl_assignment_submission.find = originals.subFind;
  TestAttempt.find = originals.attemptFind;
  MockTest.find = originals.mockFind;
  Question.find = originals.qFind;
  tbl_notification.find = originals.notifFind;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-08 Consolidated Student Practice Dashboard Service", () => {
  test("enforces Student-only RBAC and IDOR isolation", async () => {
    const stuA = oid();
    const stuB = oid();

    await assert.rejects(
      () => getConsolidatedStudentPracticeDashboard({}, { userId: String(oid()), role: "TPO" }),
      /Only students can access/i,
    );

    await assert.rejects(
      () =>
        getConsolidatedStudentPracticeDashboard(
          { student_id: String(stuB) },
          { userId: String(stuA), role: "Student" },
        ),
      /cannot access another student/i,
    );
  });

  test("aggregates activities across S10-01..S10-07, filters, paginates, and handles empty/partial failures gracefully", async () => {
    const stuId = oid();
    const now = new Date("2026-12-10T10:00:00Z");

    // Empty state works cleanly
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
    tbl_assignment.find = async () => [];
    tbl_assignment_allocation.find = async () => [];
    tbl_assignment_submission.find = async () => [];
    TestAttempt.find = async () => [];
    let notifQueryFilter = null;
    tbl_notification.find = async (filter) => {
      notifQueryFilter = filter;
      return [{ _id: oid(), title: "Test Alert", message: "Starts soon" }];
    };

    const emptyDash = await getConsolidatedStudentPracticeDashboard(
      {},
      { userId: String(stuId), role: "Student" },
      now,
    );
    assert.equal(emptyDash.summary.total_activities, 0);
    assert.equal(emptyDash.progress.completion_percentage, 0);
    assert.ok(notifQueryFilter && "recipient_id" in notifQueryFilter);
    assert.equal(emptyDash.notifications.length, 1);

    // Populated multi-module state + one failing module (graceful degradation)
    tbl_practice_schedule.find = async () => [
      {
        _id: oid(),
        title: "Scheduled Quant Drill",
        status: "PUBLISHED",
        start_at: new Date("2026-12-12T10:00:00Z"),
        end_at: new Date("2026-12-12T11:00:00Z"),
      },
    ];
    tbl_company_mock_template.find = async () => [
      {
        _id: oid(),
        company_id: oid(),
        company_name: "TCS",
        template_name: "TCS NQT Mock",
        total_duration_minutes: 45,
        max_attempts: 3,
      },
    ];
    tbl_assignment.find = async () => [
      {
        _id: oid(),
        title: "DSA Lab 1",
        due_at: new Date("2026-12-15T10:00:00Z"),
        total_marks: 100,
      },
    ];
    // Simulate testSeries failure -> should not crash dashboard!
    tbl_test_series.find = async () => {
      throw new Error("Simulated testSeries outage");
    };

    const fullDash = await getConsolidatedStudentPracticeDashboard(
      { sort: "title", page: 1, limit: 10 },
      { userId: String(stuId), role: "Student" },
      now,
    );
    assert.equal(fullDash.summary.total_activities, 3);
    assert.equal(fullDash.summary.upcoming_scheduled_tests, 1);
    assert.equal(fullDash.summary.pending_assignments, 1);
    assert.equal(fullDash.upcoming_practice.length, 2); // Scheduled + Assignment
    assert.equal(fullDash.module_warnings.length, 1);
  });
});
