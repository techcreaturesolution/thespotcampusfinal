import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { uploadDocument, validateUploadedFile } from "../../middleware/fileUploadMiddleware.js";
import {
  allocateStudentsHandler,
  archiveAssignmentHandler,
  assignEvaluatorsHandler,
  cancelAssignmentHandler,
  configureRubricHandler,
  createAssignmentHandler,
  deleteDraftAssignmentHandler,
  dispatchRemindersHandler,
  distributeTrainingAssignmentHandler,
  downloadAssignmentAttachmentHandler,
  duplicateAssignmentHandler,
  evaluateSubmissionHandler,
  extendDeadlineHandler,
  getAssignmentAnalyticsHandler,
  getAssignmentDetailsHandler,
  getAssignmentDistributionHandler,
  getAssignmentSubmissionsHandler,
  getEvaluatorQueueHandler,
  getStudentDashboardHandler,
  getSubmissionHistoryHandler,
  getTrainingAssignmentDashboardAnalyticsHandler,
  listAssignmentsHandler,
  previewTrainingDistributionHandler,
  publishAssignmentHandler,
  publishResultsHandler,
  submitAssignmentHandler,
  updateAssignmentHandler,
  uploadAssignmentAttachmentHandler,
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

// Manager & Training Assignment Analytics
router
  .route("/training/analytics")
  .get(authorizePermissions(...MANAGER_ROLES), getTrainingAssignmentDashboardAnalyticsHandler);

// Attachment download
router
  .route("/attachments/:attachmentId/download")
  .get(authorizePermissions(...MANAGER_ROLES, "Evaluator", "Student"), downloadAssignmentAttachmentHandler);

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
  .route("/:assignmentId/cancel")
  .post(authorizePermissions(...MANAGER_ROLES), cancelAssignmentHandler);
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
  .route("/:assignmentId/distribute/preview")
  .post(authorizePermissions(...MANAGER_ROLES), previewTrainingDistributionHandler);
router
  .route("/:assignmentId/distribute")
  .get(authorizePermissions(...MANAGER_ROLES), getAssignmentDistributionHandler)
  .post(authorizePermissions(...MANAGER_ROLES), distributeTrainingAssignmentHandler);
router
  .route("/:assignmentId/submissions")
  .get(authorizePermissions(...MANAGER_ROLES, "Evaluator"), getAssignmentSubmissionsHandler);
router
  .route("/:assignmentId/submissions/:studentId?/history")
  .get(authorizePermissions(...MANAGER_ROLES, "Evaluator", "Student"), getSubmissionHistoryHandler);
router
  .route("/:assignmentId/attachments")
  .post(
    authorizePermissions(...MANAGER_ROLES, "Student"),
    uploadDocument,
    validateUploadedFile,
    uploadAssignmentAttachmentHandler,
  );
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
