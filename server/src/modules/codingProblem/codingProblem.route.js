import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  addProblemExampleHandler,
  addProblemTestCaseHandler,
  archiveProblemHandler,
  bulkImportTestCasesHandler,
  cancelExecutionJobHandler,
  compareStudentSubmissionsHandler,
  createCategoryHandler,
  createLanguageConfigHandler,
  createProblemHandler,
  deleteLanguageConfigHandler,
  deleteProblemExampleHandler,
  deleteProblemTestCaseHandler,
  exportProblemTestCasesHandler,
  exportManagerCodingResultReportHandler,
  exportSubmissionReportHandler,
  getAdminCodingOverviewHandler,
  getCategoryDetailsHandler,
  getCodingPracticeDraftHandler,
  getCodingSubmissionResultHandler,
  getExecutionHealthHandler,
  getExecutionJobStatusHandler,
  getExecutionMetricsHandler,
  getFacultyCodingOverviewHandler,
  getHiddenTestSecurityStatusHandler,
  getLanguageDetailsHandler,
  getManagerCodingResultAnalyticsHandler,
  getProblemByIdHandler,
  getProblemEvaluationStatsHandler,
  getProblemHistoryHandler,
  getProblemStarterCodeHandler,
  getProblemStatsHandler,
  getProblemTestCaseDetailsHandler,
  getStudentCodingCategoryAnalyticsHandler,
  getStudentCodingDifficultyAnalyticsHandler,
  getStudentCodingEfficiencyAnalyticsHandler,
  getStudentCodingLanguageAnalyticsHandler,
  getStudentCodingOverviewHandler,
  getStudentCodingRecommendationsHandler,
  getStudentCodingResultDashboardHandler,
  getStudentCodingTrendsAnalyticsHandler,
  getSubmissionDashboardStatsHandler,
  getTpoCodingOverviewHandler,
  getSubmissionEvaluationHandler,
  listCategoriesHandler,
  listCodingSubmissionsHandler,
  listDifficultiesHandler,
  listHiddenTestAuditLogsHandler,
  listLanguagesHandler,
  listProblemPracticeSubmissionsHandler,
  listProblemTestCasesHandler,
  listProblemsHandler,
  listSubtopicsByTopicHandler,
  listTopicsByCategoryHandler,
  previewProblemHandler,
  publishProblemHandler,
  reEvaluateSubmissionHandler,
  reorderCategoriesHandler,
  reorderProblemExamplesHandler,
  runProblemPracticeHandler,
  saveCodingPracticeDraftHandler,
  setDefaultLanguageHandler,
  syncCodingResultToAssessmentHandler,
  syncCodingResultToRecruitmentHandler,
  syncProviderLanguagesHandler,
  unpublishProblemHandler,
  updateCategoryHandler,
  updateDifficultyConfigHandler,
  updateProblemExampleHandler,
  updateProblemHandler,
  updateProblemStarterCodeHandler,
  updateProblemTestCaseHandler,
  upsertLanguageConfigHandler,
  validateProblemExamplesHandler,
  validateProblemForPublishHandler,
} from "./codingProblem.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Faculty"];
const READ_ROLES = [...MANAGER_ROLES, "Student"];

const executionWindowMap = new Map();
function executionRateLimiter(req, res, next) {
  const key = String(req.user?.userId || req.ip || "anon");
  const now = Date.now();
  const windowMs = 60 * 1000;
  const maxRequests = 30;
  const timestamps = (executionWindowMap.get(key) || []).filter((ts) => now - ts < windowMs);
  if (timestamps.length >= maxRequests) {
    return res.status(429).json({ msg: "Too many code execution requests. Please wait a moment." });
  }
  timestamps.push(now);
  executionWindowMap.set(key, timestamps);
  return next();
}

// Categories, Topics & Subtopics
router
  .route("/categories")
  .get(authorizePermissions(...READ_ROLES), listCategoriesHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createCategoryHandler);
router
  .route("/categories/reorder")
  .post(authorizePermissions(...MANAGER_ROLES), reorderCategoriesHandler);
router
  .route("/categories/:categoryId")
  .get(authorizePermissions(...READ_ROLES), getCategoryDetailsHandler)
  .patch(authorizePermissions(...MANAGER_ROLES), updateCategoryHandler);
router
  .route("/categories/:categoryId/topics")
  .get(authorizePermissions(...READ_ROLES), listTopicsByCategoryHandler);
router
  .route("/topics/:topicId/subtopics")
  .get(authorizePermissions(...READ_ROLES), listSubtopicsByTopicHandler);

// Difficulty Configuration
router
  .route("/difficulties")
  .get(authorizePermissions(...READ_ROLES), listDifficultiesHandler);
router
  .route("/difficulties/:difficulty")
  .put(authorizePermissions(...MANAGER_ROLES), updateDifficultyConfigHandler);

// Language Configuration
router
  .route("/languages")
  .get(authorizePermissions(...READ_ROLES), listLanguagesHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createLanguageConfigHandler);
router
  .route("/languages/sync")
  .post(authorizePermissions(...MANAGER_ROLES), executionRateLimiter, syncProviderLanguagesHandler);
router
  .route("/languages/:language")
  .get(authorizePermissions(...READ_ROLES), getLanguageDetailsHandler)
  .put(authorizePermissions(...MANAGER_ROLES), upsertLanguageConfigHandler)
  .delete(authorizePermissions(...MANAGER_ROLES), deleteLanguageConfigHandler);
router
  .route("/languages/:language/default")
  .post(authorizePermissions(...MANAGER_ROLES), setDefaultLanguageHandler);

// Execution Monitoring, Status & Cancellation (S11-06)
router
  .route("/execution/health")
  .get(authorizePermissions(...READ_ROLES), getExecutionHealthHandler);
router
  .route("/execution/metrics")
  .get(authorizePermissions(...MANAGER_ROLES), getExecutionMetricsHandler);
router
  .route("/execution/jobs/:jobId")
  .get(authorizePermissions(...READ_ROLES), getExecutionJobStatusHandler);
router
  .route("/execution/jobs/:jobId/cancel")
  .post(authorizePermissions(...READ_ROLES), cancelExecutionJobHandler);

// Hidden Test Security Status & Audit Logs (S11-08)
router
  .route("/security/hidden-status")
  .get(authorizePermissions(...MANAGER_ROLES), getHiddenTestSecurityStatusHandler);
router
  .route("/security/audit-logs")
  .get(authorizePermissions(...MANAGER_ROLES), listHiddenTestAuditLogsHandler);

// Dashboard Statistics
router
  .route("/stats")
  .get(authorizePermissions(...MANAGER_ROLES), getProblemStatsHandler);

// Submission Management (S11-09 — mounted before /:problemId)
router
  .route("/submissions/list")
  .get(authorizePermissions(...READ_ROLES), listCodingSubmissionsHandler);
router
  .route("/submissions/compare")
  .get(authorizePermissions(...READ_ROLES), compareStudentSubmissionsHandler);
router
  .route("/submissions/stats")
  .get(authorizePermissions(...MANAGER_ROLES), getSubmissionDashboardStatsHandler);
router
  .route("/submissions/export")
  .get(authorizePermissions(...MANAGER_ROLES), exportSubmissionReportHandler);

// Coding Result & Feedback (S11-10 — mounted before /:problemId)
router
  .route("/results/dashboard")
  .get(authorizePermissions(...READ_ROLES), getStudentCodingResultDashboardHandler);
router
  .route("/results/analytics")
  .get(authorizePermissions(...MANAGER_ROLES), getManagerCodingResultAnalyticsHandler);
router
  .route("/results/export")
  .get(authorizePermissions(...MANAGER_ROLES), exportManagerCodingResultReportHandler);
router
  .route("/results/submissions/:submissionId")
  .get(authorizePermissions(...READ_ROLES), getCodingSubmissionResultHandler);
router
  .route("/results/submissions/:submissionId/sync-assessment")
  .post(authorizePermissions(...MANAGER_ROLES), syncCodingResultToAssessmentHandler);
router
  .route("/results/submissions/:submissionId/sync-recruitment")
  .post(authorizePermissions(...MANAGER_ROLES), syncCodingResultToRecruitmentHandler);

// Coding Performance Analytics (S11-11 — mounted before /:problemId)
router
  .route("/analytics/student/overview")
  .get(authorizePermissions(...READ_ROLES), getStudentCodingOverviewHandler);
router
  .route("/analytics/student/difficulty")
  .get(authorizePermissions(...READ_ROLES), getStudentCodingDifficultyAnalyticsHandler);
router
  .route("/analytics/student/categories")
  .get(authorizePermissions(...READ_ROLES), getStudentCodingCategoryAnalyticsHandler);
router
  .route("/analytics/student/languages")
  .get(authorizePermissions(...READ_ROLES), getStudentCodingLanguageAnalyticsHandler);
router
  .route("/analytics/student/trends")
  .get(authorizePermissions(...READ_ROLES), getStudentCodingTrendsAnalyticsHandler);
router
  .route("/analytics/student/efficiency")
  .get(authorizePermissions(...READ_ROLES), getStudentCodingEfficiencyAnalyticsHandler);
router
  .route("/analytics/student/recommendations")
  .get(authorizePermissions(...READ_ROLES), getStudentCodingRecommendationsHandler);
router
  .route("/analytics/admin/overview")
  .get(authorizePermissions("Admin"), getAdminCodingOverviewHandler);
router
  .route("/analytics/tpo/overview")
  .get(authorizePermissions(...MANAGER_ROLES), getTpoCodingOverviewHandler);
router
  .route("/analytics/faculty/overview")
  .get(authorizePermissions(...MANAGER_ROLES), getFacultyCodingOverviewHandler);

// Problems CRUD & Search/Filter
router
  .route("/")
  .get(authorizePermissions(...READ_ROLES), listProblemsHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createProblemHandler);

router
  .route("/:problemId")
  .get(authorizePermissions(...READ_ROLES), getProblemByIdHandler)
  .patch(authorizePermissions(...MANAGER_ROLES), updateProblemHandler);

// Lifecycle
router
  .route("/:problemId/publish")
  .post(authorizePermissions(...MANAGER_ROLES), publishProblemHandler);
router
  .route("/:problemId/unpublish")
  .post(authorizePermissions(...MANAGER_ROLES), unpublishProblemHandler);
router
  .route("/:problemId/archive")
  .post(authorizePermissions(...MANAGER_ROLES), archiveProblemHandler);

// Test Cases
router
  .route("/:problemId/test-cases")
  .get(authorizePermissions(...READ_ROLES), listProblemTestCasesHandler)
  .post(authorizePermissions(...MANAGER_ROLES), addProblemTestCaseHandler);
router
  .route("/:problemId/test-cases/import")
  .post(authorizePermissions(...MANAGER_ROLES), bulkImportTestCasesHandler);
router
  .route("/:problemId/test-cases/export")
  .get(authorizePermissions(...MANAGER_ROLES), exportProblemTestCasesHandler);
router
  .route("/:problemId/test-cases/:testCaseId")
  .get(authorizePermissions(...READ_ROLES), getProblemTestCaseDetailsHandler)
  .patch(authorizePermissions(...MANAGER_ROLES), updateProblemTestCaseHandler)
  .delete(authorizePermissions(...MANAGER_ROLES), deleteProblemTestCaseHandler);

// Evaluation Details, Re-evaluation & Stats (S11-07)
router
  .route("/:problemId/evaluation-stats")
  .get(authorizePermissions(...MANAGER_ROLES), getProblemEvaluationStatsHandler);
router
  .route("/submissions/:submissionId/evaluation")
  .get(authorizePermissions(...READ_ROLES), getSubmissionEvaluationHandler);
router
  .route("/submissions/:submissionId/re-evaluate")
  .post(authorizePermissions(...MANAGER_ROLES), reEvaluateSubmissionHandler);

// Starter Code
router
  .route("/:problemId/starter-code")
  .get(authorizePermissions(...READ_ROLES), getProblemStarterCodeHandler)
  .put(authorizePermissions(...MANAGER_ROLES), updateProblemStarterCodeHandler);

// Student Practice Drafts & Submissions
router
  .route("/:problemId/draft")
  .get(authorizePermissions(...READ_ROLES), getCodingPracticeDraftHandler)
  .put(authorizePermissions(...READ_ROLES), saveCodingPracticeDraftHandler);
router
  .route("/:problemId/submissions")
  .get(authorizePermissions(...READ_ROLES), listProblemPracticeSubmissionsHandler);

// Version History
router
  .route("/:problemId/history")
  .get(authorizePermissions(...MANAGER_ROLES), getProblemHistoryHandler);

// Practice Execution (reuses existing codeExecution.service.js)
router
  .route("/:problemId/practice/run")
  .post(authorizePermissions(...READ_ROLES), executionRateLimiter, runProblemPracticeHandler);

// S11-03 Statement Validation, Preview & Sample Examples
router
  .route("/:problemId/validate")
  .post(authorizePermissions(...MANAGER_ROLES), validateProblemForPublishHandler);
router
  .route("/:problemId/preview")
  .get(authorizePermissions(...MANAGER_ROLES), previewProblemHandler);
router
  .route("/:problemId/examples")
  .post(authorizePermissions(...MANAGER_ROLES), addProblemExampleHandler);
router
  .route("/:problemId/examples/reorder")
  .post(authorizePermissions(...MANAGER_ROLES), reorderProblemExamplesHandler);
router
  .route("/:problemId/examples/validate")
  .post(authorizePermissions(...MANAGER_ROLES), validateProblemExamplesHandler);
router
  .route("/:problemId/examples/:exampleId")
  .patch(authorizePermissions(...MANAGER_ROLES), updateProblemExampleHandler)
  .delete(authorizePermissions(...MANAGER_ROLES), deleteProblemExampleHandler);

export default router;
