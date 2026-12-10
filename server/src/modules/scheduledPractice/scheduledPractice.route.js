import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  bulkRegisterHandler,
  cancelPracticeScheduleHandler,
  cancelStudentRegistrationHandler,
  checkAvailabilityHandler,
  createPracticeScheduleHandler,
  detectScheduleConflictsHandler,
  dispatchRemindersHandler,
  duplicatePracticeScheduleHandler,
  getScheduleAnalyticsHandler,
  getScheduleCalendarHandler,
  getStudentScheduledDashboardHandler,
  listPracticeSchedulesHandler,
  publishPracticeScheduleHandler,
  registerStudentHandler,
  startScheduledTestHandler,
  updatePracticeScheduleHandler,
} from "./scheduledPractice.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

// Student endpoints
router
  .route("/student/dashboard")
  .get(authorizePermissions("Student"), getStudentScheduledDashboardHandler);
router
  .route("/student/:scheduleId/register")
  .post(authorizePermissions("Student"), registerStudentHandler)
  .delete(authorizePermissions("Student"), cancelStudentRegistrationHandler);
router
  .route("/student/:scheduleId/availability")
  .get(authorizePermissions("Student"), checkAvailabilityHandler);
router
  .route("/student/:scheduleId/start")
  .post(authorizePermissions("Student"), startScheduledTestHandler);

// Admin / TPO / College endpoints
router
  .route("/")
  .get(authorizePermissions(...MANAGER_ROLES), listPracticeSchedulesHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createPracticeScheduleHandler);
router
  .route("/calendar")
  .get(authorizePermissions(...MANAGER_ROLES), getScheduleCalendarHandler);
router
  .route("/conflicts")
  .post(authorizePermissions(...MANAGER_ROLES), detectScheduleConflictsHandler);

router
  .route("/:scheduleId")
  .patch(authorizePermissions(...MANAGER_ROLES), updatePracticeScheduleHandler);
router
  .route("/:scheduleId/publish")
  .post(authorizePermissions(...MANAGER_ROLES), publishPracticeScheduleHandler);
router
  .route("/:scheduleId/cancel")
  .post(authorizePermissions(...MANAGER_ROLES), cancelPracticeScheduleHandler);
router
  .route("/:scheduleId/duplicate")
  .post(authorizePermissions(...MANAGER_ROLES), duplicatePracticeScheduleHandler);
router
  .route("/:scheduleId/register/bulk")
  .post(authorizePermissions(...MANAGER_ROLES), bulkRegisterHandler);
router
  .route("/:scheduleId/reminders/dispatch")
  .post(authorizePermissions(...MANAGER_ROLES), dispatchRemindersHandler);
router
  .route("/:scheduleId/analytics")
  .get(authorizePermissions(...MANAGER_ROLES), getScheduleAnalyticsHandler);

export default router;
