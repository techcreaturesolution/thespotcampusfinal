import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  addQuestionHandler,
  createAptitudeRoundHandler,
  deleteQuestionHandler,
  evaluateAttemptHandler,
  getAptitudeStatsHandler,
  getStudentOverviewHandler,
  importQuestionsHandler,
  lifecycleTransitionHandler,
  publishResultsHandler,
  reorderQuestionsHandler,
  saveAnswersHandler,
  startAttemptHandler,
  submitAttemptHandler,
  toggleQuestionActiveHandler,
  updateConfigHandler,
  updateQuestionHandler,
} from "./aptitude.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];

// Manager / TPO / Recruiter routes (shared by Aptitude & MCQ rounds)
router.route("/").post(authorizePermissions(...MANAGER_ROLES), createAptitudeRoundHandler);
router.route("/:examId").patch(authorizePermissions(...MANAGER_ROLES), updateConfigHandler);
router.route("/:examId/questions").post(authorizePermissions(...MANAGER_ROLES), addQuestionHandler);
router.route("/:examId/questions/reorder").patch(authorizePermissions(...MANAGER_ROLES), reorderQuestionsHandler);
router.route("/:examId/questions/import").post(authorizePermissions(...MANAGER_ROLES), importQuestionsHandler);
router
  .route("/:examId/questions/:questionId")
  .patch(authorizePermissions(...MANAGER_ROLES), updateQuestionHandler)
  .delete(authorizePermissions(...MANAGER_ROLES), deleteQuestionHandler);
router
  .route("/:examId/questions/:questionId/active")
  .patch(authorizePermissions(...MANAGER_ROLES), toggleQuestionActiveHandler);
router.route("/:examId/lifecycle").patch(authorizePermissions(...MANAGER_ROLES), lifecycleTransitionHandler);
router.route("/:examId/publish-results").post(authorizePermissions(...MANAGER_ROLES), publishResultsHandler);
router.route("/:examId/dashboard").get(authorizePermissions(...MANAGER_ROLES), getAptitudeStatsHandler);
router.route("/attempts/:attemptId/evaluate").post(authorizePermissions(...MANAGER_ROLES), evaluateAttemptHandler);

// Student routes
router.route("/:examId/student/overview").get(authorizePermissions("Student"), getStudentOverviewHandler);
router.route("/:examId/student/start").post(authorizePermissions("Student"), startAttemptHandler);
router.route("/student/attempts/:attemptId/answers").patch(authorizePermissions("Student"), saveAnswersHandler);
router.route("/student/attempts/:attemptId/submit").post(authorizePermissions("Student"), submitAttemptHandler);

export default router;
