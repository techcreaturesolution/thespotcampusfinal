import { StatusCodes } from "http-status-codes";
import {
  addProblemExample,
  addProblemTestCase,
  bulkImportTestCases,
  cancelExecutionJob,
  compareStudentSubmissions,
  createCodingCategory,
  createCodingLanguageConfig,
  createCodingProblem,
  deleteCodingLanguageConfig,
  deleteProblemExample,
  deleteProblemTestCase,
  exportProblemTestCases,
  exportManagerCodingResultReport,
  exportSubmissionReport,
  getAdminCodingOverview,
  getCodingCategoryDetails,
  getCodingLanguageDetails,
  getCodingPracticeDraft,
  getCodingProblemById,
  getCodingProblemHistory,
  getCodingProblemStats,
  getCodingSubmissionResult,
  getExecutionJobStatus,
  getExecutionMetrics,
  getExecutionServiceHealth,
  getFacultyCodingOverview,
  getHiddenTestSecurityStatus,
  getManagerCodingResultAnalytics,
  getProblemEvaluationStats,
  getProblemStarterCode,
  getProblemTestCaseDetails,
  getStudentCodingCategoryAnalytics,
  getStudentCodingDifficultyAnalytics,
  getStudentCodingEfficiencyAnalytics,
  getStudentCodingLanguageAnalytics,
  getStudentCodingOverview,
  getStudentCodingRecommendations,
  getStudentCodingResultDashboard,
  getStudentCodingTrendsAnalytics,
  getSubmissionDashboardStats,
  getTpoCodingOverview,
  getSubmissionEvaluation,
  listCodingCategories,
  listCodingDifficulties,
  listCodingLanguages,
  listCodingProblems,
  listCodingSubmissions,
  listHiddenTestAuditLogs,
  listProblemPracticeSubmissions,
  listProblemTestCases,
  previewCodingProblem,
  reEvaluateSubmission,
  reorderCodingCategories,
  reorderProblemExamples,
  runCodingProblemPractice,
  saveCodingPracticeDraft,
  setDefaultCodingLanguage,
  syncCodingResultToAssessment,
  syncCodingResultToRecruitment,
  syncProviderCodingLanguages,
  updateCodingCategory,
  updateCodingDifficultyConfig,
  updateCodingProblem,
  updateCodingProblemStatus,
  updateProblemExample,
  updateProblemStarterCode,
  updateProblemTestCase,
  upsertCodingLanguageConfig,
  validateProblemExamples,
  validateProblemForPublish,
} from "./codingProblem.service.js";

export async function listCategoriesHandler(req, res) {
  const result = await listCodingCategories(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getCategoryDetailsHandler(req, res) {
  const result = await getCodingCategoryDetails(req.params.categoryId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function createCategoryHandler(req, res) {
  const result = await createCodingCategory(req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function updateCategoryHandler(req, res) {
  const result = await updateCodingCategory(req.params.categoryId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function reorderCategoriesHandler(req, res) {
  const result = await reorderCodingCategories(req.body?.items || req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function listTopicsByCategoryHandler(req, res) {
  const result = await listCodingCategories(
    { ...req.query, type: "TOPIC", parent_category_id: req.params.categoryId },
    req.user
  );
  res.status(StatusCodes.OK).json(result);
}

export async function listSubtopicsByTopicHandler(req, res) {
  const result = await listCodingCategories(
    { ...req.query, type: "SUBTOPIC", parent_category_id: req.params.topicId },
    req.user
  );
  res.status(StatusCodes.OK).json(result);
}

export async function listDifficultiesHandler(req, res) {
  const result = await listCodingDifficulties(req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateDifficultyConfigHandler(req, res) {
  const result = await updateCodingDifficultyConfig(req.params.difficulty, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function listLanguagesHandler(req, res) {
  const result = await listCodingLanguages(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getLanguageDetailsHandler(req, res) {
  const result = await getCodingLanguageDetails(req.params.language, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function createLanguageConfigHandler(req, res) {
  const result = await createCodingLanguageConfig(req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function upsertLanguageConfigHandler(req, res) {
  const result = await upsertCodingLanguageConfig(req.params.language, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function setDefaultLanguageHandler(req, res) {
  const result = await setDefaultCodingLanguage(req.params.language, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function deleteLanguageConfigHandler(req, res) {
  const result = await deleteCodingLanguageConfig(req.params.language, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function syncProviderLanguagesHandler(req, res) {
  const result = await syncProviderCodingLanguages(req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getProblemStatsHandler(req, res) {
  const result = await getCodingProblemStats(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function listProblemsHandler(req, res) {
  const result = await listCodingProblems(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function createProblemHandler(req, res) {
  const result = await createCodingProblem(req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function getProblemByIdHandler(req, res) {
  const result = await getCodingProblemById(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function updateProblemHandler(req, res) {
  const result = await updateCodingProblem(req.params.problemId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function publishProblemHandler(req, res) {
  const result = await updateCodingProblemStatus(req.params.problemId, "PUBLISHED", req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function unpublishProblemHandler(req, res) {
  const result = await updateCodingProblemStatus(req.params.problemId, "DRAFT", req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function archiveProblemHandler(req, res) {
  const result = await updateCodingProblemStatus(req.params.problemId, "ARCHIVED", req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function listProblemTestCasesHandler(req, res) {
  const result = await listProblemTestCases(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function addProblemTestCaseHandler(req, res) {
  const result = await addProblemTestCase(req.params.problemId, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function updateProblemTestCaseHandler(req, res) {
  const result = await updateProblemTestCase(
    req.params.problemId,
    req.params.testCaseId,
    req.body,
    req.user
  );
  res.status(StatusCodes.OK).json(result);
}

export async function updateProblemStarterCodeHandler(req, res) {
  const result = await updateProblemStarterCode(req.params.problemId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getProblemHistoryHandler(req, res) {
  const result = await getCodingProblemHistory(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function runProblemPracticeHandler(req, res) {
  const result = await runCodingProblemPractice(req.params.problemId, req.body, req.user);
  const code = result?.async ? StatusCodes.ACCEPTED : StatusCodes.OK;
  res.status(code).json(result);
}

export async function getExecutionJobStatusHandler(req, res) {
  const result = await getExecutionJobStatus(req.params.jobId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function cancelExecutionJobHandler(req, res) {
  const result = await cancelExecutionJob(req.params.jobId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getExecutionHealthHandler(_req, res) {
  const result = await getExecutionServiceHealth();
  res.status(StatusCodes.OK).json(result);
}

export async function getExecutionMetricsHandler(req, res) {
  const result = await getExecutionMetrics(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getProblemTestCaseDetailsHandler(req, res) {
  const result = await getProblemTestCaseDetails(
    req.params.problemId,
    req.params.testCaseId,
    req.user
  );
  res.status(StatusCodes.OK).json(result);
}

export async function deleteProblemTestCaseHandler(req, res) {
  const result = await deleteProblemTestCase(
    req.params.problemId,
    req.params.testCaseId,
    req.user
  );
  res.status(StatusCodes.OK).json(result);
}

export async function getSubmissionEvaluationHandler(req, res) {
  const result = await getSubmissionEvaluation(req.params.submissionId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function reEvaluateSubmissionHandler(req, res) {
  const result = await reEvaluateSubmission(req.params.submissionId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getProblemEvaluationStatsHandler(req, res) {
  const result = await getProblemEvaluationStats(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function bulkImportTestCasesHandler(req, res) {
  const result = await bulkImportTestCases(
    req.params.problemId,
    req.body?.test_cases || req.body,
    req.user
  );
  res.status(StatusCodes.CREATED).json(result);
}

export async function exportProblemTestCasesHandler(req, res) {
  const result = await exportProblemTestCases(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getHiddenTestSecurityStatusHandler(req, res) {
  const result = await getHiddenTestSecurityStatus(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function listHiddenTestAuditLogsHandler(req, res) {
  const result = await listHiddenTestAuditLogs(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function addProblemExampleHandler(req, res) {
  const result = await addProblemExample(req.params.problemId, req.body, req.user);
  res.status(StatusCodes.CREATED).json(result);
}

export async function updateProblemExampleHandler(req, res) {
  const result = await updateProblemExample(
    req.params.problemId,
    req.params.exampleId,
    req.body,
    req.user
  );
  res.status(StatusCodes.OK).json(result);
}

export async function deleteProblemExampleHandler(req, res) {
  const result = await deleteProblemExample(req.params.problemId, req.params.exampleId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function reorderProblemExamplesHandler(req, res) {
  const result = await reorderProblemExamples(
    req.params.problemId,
    req.body?.order_ids || req.body,
    req.user
  );
  res.status(StatusCodes.OK).json(result);
}

export async function validateProblemExamplesHandler(req, res) {
  const result = await validateProblemExamples(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function validateProblemForPublishHandler(req, res) {
  const result = await validateProblemForPublish(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function previewProblemHandler(req, res) {
  const result = await previewCodingProblem(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getProblemStarterCodeHandler(req, res) {
  const result = await getProblemStarterCode(req.params.problemId, req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getCodingPracticeDraftHandler(req, res) {
  const result = await getCodingPracticeDraft(req.params.problemId, req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function saveCodingPracticeDraftHandler(req, res) {
  const result = await saveCodingPracticeDraft(req.params.problemId, req.body, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function listProblemPracticeSubmissionsHandler(req, res) {
  const result = await listProblemPracticeSubmissions(req.params.problemId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function listCodingSubmissionsHandler(req, res) {
  const result = await listCodingSubmissions(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function compareStudentSubmissionsHandler(req, res) {
  const result = await compareStudentSubmissions(req.query.left_id, req.query.right_id, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getSubmissionDashboardStatsHandler(req, res) {
  const result = await getSubmissionDashboardStats(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function exportSubmissionReportHandler(req, res) {
  const result = await exportSubmissionReport(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getCodingSubmissionResultHandler(req, res) {
  const result = await getCodingSubmissionResult(req.params.submissionId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentCodingResultDashboardHandler(req, res) {
  const result = await getStudentCodingResultDashboard(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getManagerCodingResultAnalyticsHandler(req, res) {
  const result = await getManagerCodingResultAnalytics(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function exportManagerCodingResultReportHandler(req, res) {
  const result = await exportManagerCodingResultReport(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function syncCodingResultToAssessmentHandler(req, res) {
  const result = await syncCodingResultToAssessment(req.params.submissionId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function syncCodingResultToRecruitmentHandler(req, res) {
  const result = await syncCodingResultToRecruitment(req.params.submissionId, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentCodingOverviewHandler(req, res) {
  const result = await getStudentCodingOverview(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentCodingDifficultyAnalyticsHandler(req, res) {
  const result = await getStudentCodingDifficultyAnalytics(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentCodingCategoryAnalyticsHandler(req, res) {
  const result = await getStudentCodingCategoryAnalytics(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentCodingLanguageAnalyticsHandler(req, res) {
  const result = await getStudentCodingLanguageAnalytics(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentCodingTrendsAnalyticsHandler(req, res) {
  const result = await getStudentCodingTrendsAnalytics(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentCodingEfficiencyAnalyticsHandler(req, res) {
  const result = await getStudentCodingEfficiencyAnalytics(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getStudentCodingRecommendationsHandler(req, res) {
  const result = await getStudentCodingRecommendations(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getAdminCodingOverviewHandler(req, res) {
  const result = await getAdminCodingOverview(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getTpoCodingOverviewHandler(req, res) {
  const result = await getTpoCodingOverview(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}

export async function getFacultyCodingOverviewHandler(req, res) {
  const result = await getFacultyCodingOverview(req.query, req.user);
  res.status(StatusCodes.OK).json(result);
}
