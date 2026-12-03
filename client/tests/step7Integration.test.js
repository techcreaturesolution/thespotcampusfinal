import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve(import.meta.dirname, "../src");

describe("Step 7 End-to-End Frontend Operational Integration & Security", () => {
  it("exposes RoleGuard-protected manager and evaluator routes for S7-02..S7-14 in App.jsx", () => {
    const appSrc = fs.readFileSync(path.join(SRC_ROOT, "App.jsx"), "utf8");

    const requiredRoutes = [
      "rounds/aptitude/:examId?",
      "rounds/mcq/:examId?",
      "rounds/coding/:examId?",
      "rounds/gd/:examId?",
      "rounds/technical-interview/:examId?",
      "rounds/hr-interview/:examId?",
      "rounds/manage/:roundType/:examId?",
      "rounds/:examId/evaluators",
      "rounds/:examId/feedback",
      "interviews/:sessionId/evaluate",
      "interviews/:sessionId/scores",
      "stages/:stageId/decisions",
      "stages/:stageId/advancement",
      "applications/:applicationId/timeline",
    ];

    for (const route of requiredRoutes) {
      assert.ok(appSrc.includes(route), `Missing route in App.jsx: ${route}`);
    }

    // Manager and evaluator pages must be wrapped in RoleGuard
    assert.match(appSrc, /rounds\/aptitude\/:examId\?.*RoleGuard/);
    assert.match(appSrc, /rounds\/hr-interview\/:examId\?.*RoleGuard/);
    assert.match(appSrc, /interviews\/:sessionId\/evaluate.*RoleGuard.*Evaluator/);
    assert.match(appSrc, /stages\/:stageId\/decisions.*RoleGuard/);
    assert.match(appSrc, /stages\/:stageId\/advancement.*RoleGuard/);
  });

  it("connects S7-02..S7-09 managers, HR labeling, evaluator assignment, and scheduling in RoundExecutionHubPage", () => {
    const hubSrc = fs.readFileSync(
      path.join(SRC_ROOT, "tpo/pages/RoundExecutionHubPage.jsx"),
      "utf8",
    );

    assert.match(hubSrc, /AptitudeRoundManager/);
    assert.match(hubSrc, /CodingRoundManager/);
    assert.match(hubSrc, /GdRoundManager/);
    assert.match(hubSrc, /TechnicalInterviewManager/);
    assert.match(hubSrc, /EvaluatorAssignmentManager/);
    assert.match(hubSrc, /InterviewSchedulerPanel/);
    assert.match(hubSrc, /HR_INTERVIEW:\s*"HR Interview"/);
    assert.match(hubSrc, /\/dashboard\/stages\/\$\{activeExamId\}\/decisions/);
    assert.match(hubSrc, /\/dashboard\/stages\/\$\{activeExamId\}\/advancement/);
  });

  it("connects S7-10 feedback and S7-11 scoring into SessionEvaluationPage, FeedbackDashboardPage, EvaluatorDashboard, and ManageJob", () => {
    const evalPageSrc = fs.readFileSync(
      path.join(SRC_ROOT, "tpo/pages/SessionEvaluationPage.jsx"),
      "utf8",
    );
    assert.match(evalPageSrc, /EvaluatorScorecardForm/);
    assert.match(evalPageSrc, /InterviewFeedbackForm/);
    assert.match(evalPageSrc, /\/interview-scoring\/round\/\$\{resolvedExamId\}\/configs\/active/);

    const fbDashSrc = fs.readFileSync(
      path.join(SRC_ROOT, "tpo/pages/FeedbackDashboardPage.jsx"),
      "utf8",
    );
    assert.match(fbDashSrc, /\/interview-feedback\/round\/\$\{examId\}\/dashboard/);
    assert.match(fbDashSrc, /\/interview-feedback\/\$\{feedbackId\}\/review/);
    assert.match(fbDashSrc, /\/interview-feedback\/\$\{feedbackId\}\/publish/);
    assert.match(fbDashSrc, /window\.confirm/);

    const evalDashSrc = fs.readFileSync(
      path.join(SRC_ROOT, "tpo/pages/EvaluatorDashboard.jsx"),
      "utf8",
    );
    assert.match(evalDashSrc, /\/dashboard\/interviews\/\$\{a\.target_id\}\/evaluate/);

    const manageJobSrc = fs.readFileSync(
      path.join(SRC_ROOT, "tpo/pages/ManageJob.jsx"),
      "utf8",
    );
    assert.match(manageJobSrc, /\/dashboard\/rounds\/manage\//);
  });

  it("preserves student privacy boundaries in student-facing Step 7 views", () => {
    const studentFbSrc = fs.readFileSync(
      path.join(SRC_ROOT, "student/pages/StudentFeedbackView.jsx"),
      "utf8",
    );
    assert.doesNotMatch(studentFbSrc, /internal_notes/);
    assert.match(studentFbSrc, /\/interview-feedback\/sessions\//);
  });
});
