import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  addOrImportQuestionsHandler,
  assignTrainingAssessmentHandler,
  cancelTrainingAssessmentHandler,
  createTrainingAssessmentHandler,
  evaluateTrainingAssessmentAttemptHandler,
  getStudentTrainingAssessmentsHandler,
  getTrainingAssessmentAnalyticsHandler,
  listTrainingAssessmentsHandler,
  publishTrainingAssessmentHandler,
  publishTrainingAssessmentResultsHandler,
  saveTrainingAssessmentAnswersHandler,
  scheduleTrainingAssessmentHandler,
  startTrainingAssessmentAttemptHandler,
  submitTrainingAssessmentAttemptHandler,
} from "./trainingAssessment.controller.js";
import {
  addTrainerRemarkHandler,
  approveOrRejectCompletionHandler,
  getCompletionDashboardHandler,
  getCompletionRuleHandler,
  getMyTrainingProgressHandler,
  recalculateStudentProgressHandler,
  updateModuleProgressHandler,
  upsertCompletionRuleHandler,
} from "./trainingCompletion.controller.js";
import {
  exportTrainingAnalyticsReportHandler,
  getBatchAnalyticsHandler,
  getProgramAnalyticsHandler,
  getStudentTrainingAnalyticsHandler,
  getTrainerWorkloadAnalyticsHandler,
  getTrainingAnalyticsOverviewHandler,
  getTrainingTrendsAndInsightsHandler,
} from "./trainingAnalytics.controller.js";
import {
  cancelCalendarEventHandler,
  checkCalendarConflictsHandler,
  completeCalendarEventHandler,
  createCalendarEventHandler,
  getCalendarEventsHandler,
  rescheduleCalendarEventHandler,
} from "./trainingCalendar.controller.js";
import {
  cancelRemindersHandler,
  createTemplateHandler,
  getDeliveryStatusHandler,
  getPreferencesHandler,
  listMyNotificationsHandler,
  listTemplatesHandler,
  markAllNotificationsReadHandler,
  markNotificationReadHandler,
  previewAnnouncementHandler,
  scheduleRemindersHandler,
  sendAnnouncementHandler,
  toggleTemplateHandler,
  updatePreferencesHandler,
} from "./trainingNotification.controller.js";
import {
  addTrainerQualificationHandler,
  addTrainingMaterialHandler,
  assignTrainerToBatchHandler,
  assignTrainerToProgramHandler,
  bulkEnrollStudentsInBatchHandler,
  createTrainerProfileHandler,
  createTrainingBatchHandler,
  createTrainingModuleHandler,
  createTrainingProgramHandler,
  createTrainingSessionHandler,
  deleteTrainingModuleHandler,
  deleteTrainingProgramHandler,
  enrollStudentInBatchHandler,
  exportBatchAttendanceReportHandler,
  generateSessionQrTokenHandler,
  getBatchAttendanceSummaryHandler,
  getBatchDashboardDetailsHandler,
  getEligibleStudentsForProgramHandler,
  getMyTrainerDashboardHandler,
  getSessionAttendanceRosterHandler,
  getStudentAssignmentsHistoryHandler,
  getStudentAttendanceHistoryHandler,
  getStudentBatchAssignmentDashboardHandler,
  getStudentTrainingDashboardHandler,
  getTrainerDashboardOverviewHandler,
  getTrainerProfileByIdHandler,
  getTrainerWorkloadHandler,
  getTrainingBatchByIdHandler,
  getTrainingDashboardStatsHandler,
  getTrainingProgramByIdHandler,
  listAllTrainingBatchesHandler,
  listBatchSessionsHandler,
  listBatchStudentsHandler,
  listBatchFeedbackHandler,
  listProgramBatchesHandler,
  listProgramMaterialsHandler,
  listProgramModulesHandler,
  listProgramTrainersHandler,
  listTrainersHandler,
  listTrainingProgramsHandler,
  markSessionAttendanceHandler,
  qrCheckInAttendanceHandler,
  removeStudentFromBatchHandler,
  requestAttendanceCorrectionHandler,
  reviewAttendanceCorrectionHandler,
  searchTrainersWithMatchHandler,
  submitBatchFeedbackHandler,
  transferStudentBetweenBatchesHandler,
  updateAssignmentStatusHandler,
  updateTrainerAvailabilityHandler,
  updateTrainerProfileHandler,
  updateTrainerStatusHandler,
  updateTrainingBatchHandler,
  updateTrainingBatchStatusHandler,
  updateTrainingModuleHandler,
  updateTrainingProgramHandler,
  updateTrainingProgramStatusHandler,
  updateTrainingSessionStatusHandler,
  upsertTrainerSkillsHandler,
  verifyTrainerQualificationHandler,
} from "./training.controller.js";

const router = Router();
const COORDINATOR_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];
const MANAGER_ROLES = [...COORDINATOR_ROLES, "Faculty", "Evaluator"];
const READ_ROLES = [...MANAGER_ROLES, "Student"];

// Dashboards
router
  .route("/dashboard/stats")
  .get(authorizePermissions(...MANAGER_ROLES), getTrainingDashboardStatsHandler);
router
  .route("/dashboard/student")
  .get(authorizePermissions("Student"), getStudentTrainingDashboardHandler);
router
  .route("/dashboard/trainer")
  .get(authorizePermissions(...MANAGER_ROLES), getMyTrainerDashboardHandler);

// S12-02 Trainer Management (static routes mounted before /trainers/:id)
router
  .route("/trainers/dashboard")
  .get(authorizePermissions(...COORDINATOR_ROLES), getTrainerDashboardOverviewHandler);
router
  .route("/trainers/search")
  .get(authorizePermissions(...COORDINATOR_ROLES), searchTrainersWithMatchHandler);
router
  .route("/trainers")
  .get(authorizePermissions(...MANAGER_ROLES), listTrainersHandler)
  .post(authorizePermissions(...COORDINATOR_ROLES), createTrainerProfileHandler);
router
  .route("/trainers/:id")
  .get(authorizePermissions(...MANAGER_ROLES), getTrainerProfileByIdHandler)
  .put(authorizePermissions(...MANAGER_ROLES), updateTrainerProfileHandler);
router
  .route("/trainers/:id/status")
  .patch(authorizePermissions(...COORDINATOR_ROLES), updateTrainerStatusHandler);
router
  .route("/trainers/:id/qualifications")
  .post(authorizePermissions(...MANAGER_ROLES), addTrainerQualificationHandler);
router
  .route("/trainers/:id/qualifications/:qualificationId/verify")
  .patch(authorizePermissions(...COORDINATOR_ROLES), verifyTrainerQualificationHandler);
router
  .route("/trainers/:id/skills")
  .put(authorizePermissions(...MANAGER_ROLES), upsertTrainerSkillsHandler);
router
  .route("/trainers/:id/availability")
  .put(authorizePermissions(...MANAGER_ROLES), updateTrainerAvailabilityHandler);
router
  .route("/trainers/:id/workload")
  .get(authorizePermissions(...MANAGER_ROLES), getTrainerWorkloadHandler);

// Programs
router
  .route("/programs")
  .get(authorizePermissions(...READ_ROLES), listTrainingProgramsHandler)
  .post(authorizePermissions(...COORDINATOR_ROLES), createTrainingProgramHandler);
router
  .route("/programs/:id")
  .get(authorizePermissions(...READ_ROLES), getTrainingProgramByIdHandler)
  .put(authorizePermissions(...COORDINATOR_ROLES), updateTrainingProgramHandler)
  .delete(authorizePermissions(...COORDINATOR_ROLES), deleteTrainingProgramHandler);
router
  .route("/programs/:id/status")
  .patch(authorizePermissions(...COORDINATOR_ROLES), updateTrainingProgramStatusHandler);

// Batches & Enrollment (S12-03)
router
  .route("/batches")
  .get(authorizePermissions(...READ_ROLES), listAllTrainingBatchesHandler);
router
  .route("/programs/:id/eligible-students")
  .get(authorizePermissions(...COORDINATOR_ROLES), getEligibleStudentsForProgramHandler);
router
  .route("/programs/:id/batches")
  .get(authorizePermissions(...READ_ROLES), listProgramBatchesHandler)
  .post(authorizePermissions(...COORDINATOR_ROLES), createTrainingBatchHandler);
router
  .route("/batches/:batchId")
  .get(authorizePermissions(...READ_ROLES), getTrainingBatchByIdHandler)
  .put(authorizePermissions(...COORDINATOR_ROLES), updateTrainingBatchHandler);
router
  .route("/batches/:batchId/status")
  .patch(authorizePermissions(...COORDINATOR_ROLES), updateTrainingBatchStatusHandler);
router
  .route("/batches/:batchId/dashboard")
  .get(authorizePermissions(...READ_ROLES), getBatchDashboardDetailsHandler);
router
  .route("/batches/:batchId/transfer")
  .post(authorizePermissions(...COORDINATOR_ROLES), transferStudentBetweenBatchesHandler);
router
  .route("/batches/:batchId/trainers")
  .post(authorizePermissions(...COORDINATOR_ROLES), assignTrainerToBatchHandler);

// Student Batch Assignment Dashboard & History (S12-04)
router
  .route("/assignments/dashboard")
  .get(authorizePermissions(...MANAGER_ROLES), getStudentBatchAssignmentDashboardHandler);
router
  .route("/assignments/:enrollmentId/status")
  .patch(authorizePermissions(...COORDINATOR_ROLES), updateAssignmentStatusHandler);
router
  .route("/students/:studentId/assignments")
  .get(authorizePermissions(...READ_ROLES), getStudentAssignmentsHistoryHandler);

// Training Attendance (S12-05)
router
  .route("/sessions/:sessionId/attendance")
  .get(authorizePermissions(...MANAGER_ROLES), getSessionAttendanceRosterHandler)
  .post(authorizePermissions(...MANAGER_ROLES), markSessionAttendanceHandler);
router
  .route("/sessions/:sessionId/qr-token")
  .post(authorizePermissions(...MANAGER_ROLES), generateSessionQrTokenHandler);
router
  .route("/attendance/qr-checkin")
  .post(authorizePermissions("Student"), qrCheckInAttendanceHandler);
router
  .route("/batches/:batchId/feedback")
  .get(authorizePermissions(...MANAGER_ROLES), listBatchFeedbackHandler)
  .post(authorizePermissions("Student"), submitBatchFeedbackHandler);
router
  .route("/attendance/:attendanceId/corrections")
  .post(authorizePermissions(...MANAGER_ROLES), requestAttendanceCorrectionHandler);
router
  .route("/attendance/:attendanceId/corrections/:correctionId")
  .patch(authorizePermissions(...COORDINATOR_ROLES), reviewAttendanceCorrectionHandler);
router
  .route("/batches/:batchId/attendance/summary")
  .get(authorizePermissions(...MANAGER_ROLES), getBatchAttendanceSummaryHandler);
router
  .route("/batches/:batchId/attendance/export")
  .get(authorizePermissions(...MANAGER_ROLES), exportBatchAttendanceReportHandler);
router
  .route("/students/:studentId/attendance")
  .get(authorizePermissions(...READ_ROLES), getStudentAttendanceHistoryHandler);
router
  .route("/batches/:batchId/enroll")
  .post(authorizePermissions(...READ_ROLES), enrollStudentInBatchHandler);
router
  .route("/batches/:batchId/bulk-enroll")
  .post(authorizePermissions(...COORDINATOR_ROLES), bulkEnrollStudentsInBatchHandler);
router
  .route("/batches/:batchId/students")
  .get(authorizePermissions(...MANAGER_ROLES), listBatchStudentsHandler);
router
  .route("/batches/:batchId/students/:studentId")
  .delete(authorizePermissions(...COORDINATOR_ROLES), removeStudentFromBatchHandler);

// Trainers
router
  .route("/programs/:id/trainers")
  .get(authorizePermissions(...READ_ROLES), listProgramTrainersHandler)
  .post(authorizePermissions(...COORDINATOR_ROLES), assignTrainerToProgramHandler);

// Curriculum Modules
router
  .route("/programs/:id/modules")
  .get(authorizePermissions(...READ_ROLES), listProgramModulesHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createTrainingModuleHandler);
router
  .route("/modules/:moduleId")
  .put(authorizePermissions(...MANAGER_ROLES), updateTrainingModuleHandler)
  .delete(authorizePermissions(...COORDINATOR_ROLES), deleteTrainingModuleHandler);

// Sessions
router
  .route("/batches/:batchId/sessions")
  .get(authorizePermissions(...READ_ROLES), listBatchSessionsHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createTrainingSessionHandler);
router
  .route("/sessions/:sessionId/status")
  .patch(authorizePermissions(...MANAGER_ROLES), updateTrainingSessionStatusHandler);

// Materials
router
  .route("/programs/:id/materials")
  .get(authorizePermissions(...READ_ROLES), listProgramMaterialsHandler)
  .post(authorizePermissions(...MANAGER_ROLES), addTrainingMaterialHandler);

// Training Assessments (S12-07)
router
  .route("/assessments/analytics")
  .get(authorizePermissions(...MANAGER_ROLES), getTrainingAssessmentAnalyticsHandler);
router
  .route("/assessments/student")
  .get(authorizePermissions("Student"), getStudentTrainingAssessmentsHandler);
router
  .route("/assessments")
  .get(authorizePermissions(...MANAGER_ROLES), listTrainingAssessmentsHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createTrainingAssessmentHandler);
router
  .route("/assessments/:examId/questions")
  .post(authorizePermissions(...MANAGER_ROLES), addOrImportQuestionsHandler);
router
  .route("/assessments/:examId/assign")
  .post(authorizePermissions(...MANAGER_ROLES), assignTrainingAssessmentHandler);
router
  .route("/assessments/:examId/schedule")
  .patch(authorizePermissions(...MANAGER_ROLES), scheduleTrainingAssessmentHandler);
router
  .route("/assessments/:examId/publish")
  .post(authorizePermissions(...MANAGER_ROLES), publishTrainingAssessmentHandler);
router
  .route("/assessments/:examId/cancel")
  .post(authorizePermissions(...MANAGER_ROLES), cancelTrainingAssessmentHandler);
router
  .route("/assessments/:examId/publish-results")
  .post(authorizePermissions(...MANAGER_ROLES), publishTrainingAssessmentResultsHandler);
router
  .route("/assessments/:examId/start")
  .post(authorizePermissions("Student"), startTrainingAssessmentAttemptHandler);
router
  .route("/assessments/attempts/:attemptId/answers")
  .patch(authorizePermissions("Student"), saveTrainingAssessmentAnswersHandler);
router
  .route("/assessments/attempts/:attemptId/submit")
  .post(authorizePermissions("Student"), submitTrainingAssessmentAttemptHandler);
router
  .route("/assessments/attempts/:attemptId/evaluate")
  .post(authorizePermissions(...MANAGER_ROLES), evaluateTrainingAssessmentAttemptHandler);

// Training Completion Tracking (S12-09)
router
  .route("/completion-rules/:programId")
  .get(authorizePermissions(...MANAGER_ROLES), getCompletionRuleHandler)
  .put(authorizePermissions(...COORDINATOR_ROLES), upsertCompletionRuleHandler);
router
  .route("/progress/my-progress")
  .get(authorizePermissions("Student"), getMyTrainingProgressHandler);
router
  .route("/progress/dashboard")
  .get(authorizePermissions(...MANAGER_ROLES), getCompletionDashboardHandler);
router
  .route("/progress/:studentId/modules/:moduleId")
  .patch(authorizePermissions(...MANAGER_ROLES), updateModuleProgressHandler);
router
  .route("/completion/recalculate")
  .post(authorizePermissions(...MANAGER_ROLES), recalculateStudentProgressHandler);
router
  .route("/completion/:id/decision")
  .post(authorizePermissions(...COORDINATOR_ROLES), approveOrRejectCompletionHandler);
router
  .route("/completion/:id/remarks")
  .post(authorizePermissions(...MANAGER_ROLES), addTrainerRemarkHandler);

// Training Analytics (S12-10)
router
  .route("/analytics/overview")
  .get(authorizePermissions(...MANAGER_ROLES), getTrainingAnalyticsOverviewHandler);
router
  .route("/analytics/programs")
  .get(authorizePermissions(...MANAGER_ROLES), getProgramAnalyticsHandler);
router
  .route("/analytics/batches")
  .get(authorizePermissions(...MANAGER_ROLES), getBatchAnalyticsHandler);
router
  .route("/analytics/students")
  .get(authorizePermissions(...READ_ROLES), getStudentTrainingAnalyticsHandler);
router
  .route("/analytics/trainers")
  .get(authorizePermissions(...MANAGER_ROLES), getTrainerWorkloadAnalyticsHandler);
router
  .route("/analytics/trends")
  .get(authorizePermissions(...MANAGER_ROLES), getTrainingTrendsAndInsightsHandler);
router
  .route("/analytics/export")
  .get(authorizePermissions(...MANAGER_ROLES), exportTrainingAnalyticsReportHandler);

// Training Calendar (S12-11)
router
  .route("/calendar/events")
  .get(authorizePermissions(...READ_ROLES), getCalendarEventsHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createCalendarEventHandler);
router
  .route("/calendar/my-calendar")
  .get(authorizePermissions("Student"), getCalendarEventsHandler);
router
  .route("/calendar/check-conflicts")
  .post(authorizePermissions(...MANAGER_ROLES), checkCalendarConflictsHandler);
router
  .route("/calendar/events/:id/reschedule")
  .post(authorizePermissions(...MANAGER_ROLES), rescheduleCalendarEventHandler);
router
  .route("/calendar/events/:id/cancel")
  .post(authorizePermissions(...MANAGER_ROLES), cancelCalendarEventHandler);
router
  .route("/calendar/events/:id/complete")
  .post(authorizePermissions(...MANAGER_ROLES), completeCalendarEventHandler);

// Training Notifications (S12-12)
router
  .route("/notifications")
  .get(authorizePermissions(...READ_ROLES), listMyNotificationsHandler);
router
  .route("/notifications/read-all")
  .patch(authorizePermissions(...READ_ROLES), markAllNotificationsReadHandler);
router
  .route("/notifications/:id/read")
  .patch(authorizePermissions(...READ_ROLES), markNotificationReadHandler);
router
  .route("/notifications/preferences")
  .get(authorizePermissions(...READ_ROLES), getPreferencesHandler)
  .put(authorizePermissions(...READ_ROLES), updatePreferencesHandler);
router
  .route("/notifications/templates")
  .get(authorizePermissions(...MANAGER_ROLES), listTemplatesHandler)
  .post(authorizePermissions(...COORDINATOR_ROLES), createTemplateHandler);
router
  .route("/notifications/templates/:id/status")
  .patch(authorizePermissions(...COORDINATOR_ROLES), toggleTemplateHandler);
router
  .route("/notifications/announcements/preview")
  .post(authorizePermissions(...COORDINATOR_ROLES), previewAnnouncementHandler);
router
  .route("/notifications/announcements")
  .post(authorizePermissions(...COORDINATOR_ROLES), sendAnnouncementHandler);
router
  .route("/notifications/delivery-status")
  .get(authorizePermissions(...COORDINATOR_ROLES), getDeliveryStatusHandler);
router
  .route("/notifications/reminders/:eventId")
  .post(authorizePermissions(...MANAGER_ROLES), scheduleRemindersHandler)
  .delete(authorizePermissions(...MANAGER_ROLES), cancelRemindersHandler);

export default router;
