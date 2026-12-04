import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  getScheduleNotificationStatusHandler,
  getStudentPreferencesHandler,
  getStudentTestNotificationsHandler,
  markTestNotificationReadHandler,
  processDueJobsHandler,
  retryScheduleNotificationsHandler,
  updateStudentPreferencesHandler,
} from "./testSchedulingNotification.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College"];

// Student endpoints
router
  .route("/student")
  .get(authorizePermissions("Student"), getStudentTestNotificationsHandler);
router
  .route("/student/preferences")
  .get(authorizePermissions("Student"), getStudentPreferencesHandler)
  .put(authorizePermissions("Student"), updateStudentPreferencesHandler);
router
  .route("/student/:id/read")
  .patch(authorizePermissions("Student"), markTestNotificationReadHandler);

// Global job processor restricted to Admin only (background worker runs automatically)
router
  .route("/admin/process-due")
  .post(authorizePermissions("Admin"), processDueJobsHandler);
router
  .route("/admin/:scheduleId/status")
  .get(authorizePermissions(...MANAGER_ROLES), getScheduleNotificationStatusHandler);
router
  .route("/admin/:scheduleId/retry")
  .post(authorizePermissions(...MANAGER_ROLES), retryScheduleNotificationsHandler);

export default router;
