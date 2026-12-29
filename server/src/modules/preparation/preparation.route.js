import { Router } from "express";
import {
  createSubject,
  getAllSubjects,
  updateSubject,
  deleteSubject,
  getActiveSubjects,
  getCategories,
  createCategory,
  deleteCategory,
} from "./subject/subject.controller.js";
import {
  createQuestion,
  bulkUploadQuestions,
  importQuestions,
  getAllQuestions,
  getQuestionVersions,
  transitionQuestionLifecycle,
  updateQuestion,
  deleteQuestion,
  getPracticeQuestions,
  getPreviousYearQuestions,
  bulkDeleteQuestions,
  getPreviousYearCategories,
  getPreviousYearSubjects,
  aiGeneratePracticeQuestions,
} from "./question/question.controller.js";
import {
  createMockTest,
  getAllMockTests,
  updateMockTest,
  deleteMockTest,
  getActiveMockTests,
  startMockTest,
  submitMockTest,
  getTestResult,
  getMyAttempts,
  saveAttemptProgress,
  recoverAttemptState,
  evaluateMockTestAttempt,
} from "./mocktest/mocktest.controller.js";
import {
  getTodayChallenge,
  submitDailyChallenge,
  createDailyChallenge,
} from "./dailychallenge/dailychallenge.controller.js";
import {
  toggleBookmark,
  getBookmarks,
  checkBookmark,
} from "./bookmark/bookmark.controller.js";
import {
  createPdfMaterial,
  getAllPdfMaterials,
  updatePdfMaterial,
  deletePdfMaterial,
  getActivePdfs,
  updateReadingProgress,
  getProtectedPdfDownload,
} from "./pdfmaterial/pdfmaterial.controller.js";
import {
  getStudentProgress,
  getSubjectAnalysis,
  getProgressGraphs,
  getRecentActivity,
  updatePracticeProgress,
} from "./progress/progress.controller.js";
import upload from "../../middleware/multerMiddleware.js";
import {
  requirePermission,
  requireRole,
} from "../../middleware/authMiddleware.js";
import { CANONICAL_ROLES, PERMISSIONS } from "../../rbac/roleRegistry.js";

const router = Router();

const PREP_ADMIN_ROLES = [
  CANONICAL_ROLES.SUPER_ADMIN,
  CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
  CANONICAL_ROLES.COLLEGE_ADMIN,
  CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
];

const PREP_EDITOR_ROLES = [
  CANONICAL_ROLES.SUPER_ADMIN,
  CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
  CANONICAL_ROLES.COLLEGE_ADMIN,
];

// =========== SUBJECTS ===========
router.get("/subjects/active", getActiveSubjects);
router.get(
  "/subjects",
  requireRole(...PREP_ADMIN_ROLES),
  requirePermission(PERMISSIONS.PREP_SUBJECT_VIEW),
  getAllSubjects,
);
router.post(
  "/subjects",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_SUBJECT_CREATE),
  createSubject,
);
router.patch(
  "/subjects/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_SUBJECT_UPDATE),
  updateSubject,
);
router.delete(
  "/subjects/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_SUBJECT_DELETE),
  deleteSubject,
);
router.get("/subjects/categories", getCategories);
router.post(
  "/subjects/categories",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_SUBJECT_CREATE),
  createCategory,
);
router.delete(
  "/subjects/categories/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_SUBJECT_DELETE),
  deleteCategory,
);

// =========== QUESTIONS ===========
router.get(
  "/questions",
  requireRole(...PREP_ADMIN_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_VIEW),
  getAllQuestions,
);
router.get("/questions/practice/:subjectId", getPracticeQuestions);
router.get("/questions/previous-year", getPreviousYearQuestions);
router.get("/questions/previous-year/categories", getPreviousYearCategories);
router.get("/questions/previous-year/subjects", getPreviousYearSubjects);
router.post(
  "/questions",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_CREATE),
  createQuestion,
);
router.post(
  "/questions/bulk",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_CREATE),
  bulkUploadQuestions,
);
router.post(
  "/questions/bulk-delete",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_DELETE),
  bulkDeleteQuestions,
);
router.post(
  "/questions/import",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_CREATE),
  upload.single("file"),
  importQuestions,
);
router.post(
  "/questions/ai-generate",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_CREATE),
  aiGeneratePracticeQuestions,
);
router.patch(
  "/questions/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_UPDATE),
  updateQuestion,
);
router.get(
  "/questions/:id/versions",
  requireRole(...PREP_ADMIN_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_VIEW),
  getQuestionVersions,
);
router.patch(
  "/questions/:id/lifecycle",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_UPDATE),
  transitionQuestionLifecycle,
);
router.delete(
  "/questions/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_QUESTION_DELETE),
  deleteQuestion,
);

// =========== MOCK TESTS ===========
router.get(
  "/mock-tests",
  requireRole(...PREP_ADMIN_ROLES),
  requirePermission(PERMISSIONS.PREP_EXAM_VIEW),
  getAllMockTests,
);
router.get("/mock-tests/active", getActiveMockTests);
router.post(
  "/mock-tests",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_EXAM_CREATE),
  createMockTest,
);
router.patch(
  "/mock-tests/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_EXAM_UPDATE),
  updateMockTest,
);
router.delete(
  "/mock-tests/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_EXAM_DELETE),
  deleteMockTest,
);
router.post("/mock-tests/:id/start", startMockTest);
router.post("/mock-tests/save/:attemptId", saveAttemptProgress);
router.get("/mock-tests/attempt/:attemptId/recover", recoverAttemptState);
router.post("/mock-tests/submit/:attemptId", submitMockTest);
router.get("/mock-tests/result/:attemptId", getTestResult);
router.post(
  "/mock-tests/attempt/:attemptId/evaluate",
  requireRole(
    CANONICAL_ROLES.SUPER_ADMIN,
    CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
    CANONICAL_ROLES.EVALUATOR_MENTOR,
  ),
  requirePermission(PERMISSIONS.PREP_EXAM_EVALUATE),
  evaluateMockTestAttempt,
);
router.get("/mock-tests/my-attempts", getMyAttempts);

// =========== DAILY CHALLENGE ===========
router.get("/daily-challenge", getTodayChallenge);
router.post("/daily-challenge/submit", submitDailyChallenge);
router.post(
  "/daily-challenge/create",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_EXAM_CREATE),
  createDailyChallenge,
);

// =========== BOOKMARKS ===========
router.post("/bookmarks/toggle", toggleBookmark);
router.get("/bookmarks", getBookmarks);
router.get("/bookmarks/check/:item_id", checkBookmark);

// =========== PDF MATERIALS ===========
router.get(
  "/pdfs",
  requireRole(...PREP_ADMIN_ROLES),
  requirePermission(PERMISSIONS.PREP_MATERIAL_VIEW),
  getAllPdfMaterials,
);
router.get("/pdfs/active", getActivePdfs);
router.get("/pdfs/:id/download", getProtectedPdfDownload);
router.post(
  "/pdfs",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_MATERIAL_MANAGE),
  upload.single("file"),
  createPdfMaterial,
);
router.patch(
  "/pdfs/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_MATERIAL_MANAGE),
  upload.single("file"),
  updatePdfMaterial,
);
router.delete(
  "/pdfs/:id",
  requireRole(...PREP_EDITOR_ROLES),
  requirePermission(PERMISSIONS.PREP_MATERIAL_MANAGE),
  deletePdfMaterial,
);
router.post("/pdfs/reading-progress", updateReadingProgress);

// =========== PROGRESS & PERFORMANCE ===========
router.get("/progress", getStudentProgress);
router.get("/progress/subjects", getSubjectAnalysis);
router.get("/progress/graphs", getProgressGraphs);
router.get("/progress/activity", getRecentActivity);
router.post("/progress/practice/update", updatePracticeProgress);

export default router;
