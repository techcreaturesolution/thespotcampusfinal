import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  allocateStudentsHandler,
  archiveAssignmentHandler,
  assignEvaluatorsHandler,
  configureRubricHandler,
  createAssignmentHandler,
  deleteDraftAssignmentHandler,
  dispatchRemindersHandler,
  duplicateAssignmentHandler,
  evaluateSubmissionHandler,
  extendDeadlineHandler,
  getAssignmentAnalyticsHandler,
  getAssignmentDetailsHandler,
  getEvaluatorQueueHandler,
  getStudentDashboardHandler,
  listAssignmentsHandler,
  publishAssignmentHandler,
  publishResultsHandler,
  submitAssignmentHandler,
  updateAssignmentHandler,
} from "./assignment.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Faculty"];

// Student endpoints
router
  .route("/student/dashboard")
  .get(authorizePermissions("Student"), getStudentDashboardHandler);
router
  .route("/student/:assignmentId/submit")
  .post(authorizePermissions("Student"), submitAssignmentHandler);

// Evaluator endpoints
router
  .route("/evaluator/queue")
  .get(authorizePermissions(...MANAGER_ROLES, "Evaluator"), getEvaluatorQueueHandler);
router
  .route("/submissions/:submissionId/evaluate")
  .post(authorizePermissions(...MANAGER_ROLES, "Evaluator"), evaluateSubmissionHandler);

// Manager endpoints
router
  .route("/")
  .get(authorizePermissions(...MANAGER_ROLES), listAssignmentsHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createAssignmentHandler);
router
  .route("/:assignmentId")
  .get(authorizePermissions(...MANAGER_ROLES, "Student"), getAssignmentDetailsHandler)
  .patch(authorizePermissions(...MANAGER_ROLES), updateAssignmentHandler)
  .delete(authorizePermissions(...MANAGER_ROLES), deleteDraftAssignmentHandler);
router
  .route("/:assignmentId/publish")
  .post(authorizePermissions(...MANAGER_ROLES), publishAssignmentHandler);
router
  .route("/:assignmentId/archive")
  .post(authorizePermissions(...MANAGER_ROLES), archiveAssignmentHandler);
router
  .route("/:assignmentId/duplicate")
  .post(authorizePermissions(...MANAGER_ROLES), duplicateAssignmentHandler);
router
  .route("/:assignmentId/rubric")
  .put(authorizePermissions(...MANAGER_ROLES), configureRubricHandler);
router
  .route("/:assignmentId/allocate")
  .post(authorizePermissions(...MANAGER_ROLES), allocateStudentsHandler);
router
  .route("/:assignmentId/extend-deadline")
  .post(authorizePermissions(...MANAGER_ROLES), extendDeadlineHandler);
router
  .route("/:assignmentId/evaluators")
  .put(authorizePermissions(...MANAGER_ROLES), assignEvaluatorsHandler);
router
  .route("/:assignmentId/publish-results")
  .post(authorizePermissions(...MANAGER_ROLES), publishResultsHandler);
router
  .route("/:assignmentId/reminders/dispatch")
  .post(authorizePermissions(...MANAGER_ROLES), dispatchRemindersHandler);
router
  .route("/:assignmentId/analytics")
  .get(authorizePermissions(...MANAGER_ROLES), getAssignmentAnalyticsHandler);

export default router;
