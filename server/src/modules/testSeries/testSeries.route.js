import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  addTestToSeriesHandler,
  archiveTestSeriesHandler,
  bulkEnrollStudentsHandler,
  createTestSeriesHandler,
  deleteDraftTestSeriesHandler,
  duplicateTestSeriesHandler,
  enrollStudentHandler,
  getSeriesAnalyticsHandler,
  getStudentTestSeriesDashboardHandler,
  getStudentTestSeriesDetailHandler,
  getTestSeriesDetailHandler,
  listSeriesEnrollmentsHandler,
  listTestSeriesHandler,
  publishTestSeriesHandler,
  removeTestFromSeriesHandler,
  reorderSeriesTestsHandler,
  startSeriesTestHandler,
  unpublishTestSeriesHandler,
  updateTestSeriesHandler,
} from "./testSeries.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

// Student endpoints
router
  .route("/student/dashboard")
  .get(authorizePermissions("Student"), getStudentTestSeriesDashboardHandler);
router
  .route("/student/:seriesId")
  .get(authorizePermissions("Student"), getStudentTestSeriesDetailHandler);
router
  .route("/student/:seriesId/enroll")
  .post(authorizePermissions("Student"), enrollStudentHandler);
router
  .route("/student/:seriesId/tests/:testItemId/start")
  .post(authorizePermissions("Student"), startSeriesTestHandler);

// Admin / TPO / College endpoints
router
  .route("/")
  .get(authorizePermissions(...MANAGER_ROLES), listTestSeriesHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createTestSeriesHandler);

router
  .route("/:seriesId")
  .get(authorizePermissions(...MANAGER_ROLES), getTestSeriesDetailHandler)
  .patch(authorizePermissions(...MANAGER_ROLES), updateTestSeriesHandler)
  .delete(authorizePermissions(...MANAGER_ROLES), deleteDraftTestSeriesHandler);

router
  .route("/:seriesId/publish")
  .post(authorizePermissions(...MANAGER_ROLES), publishTestSeriesHandler);
router
  .route("/:seriesId/unpublish")
  .post(authorizePermissions(...MANAGER_ROLES), unpublishTestSeriesHandler);
router
  .route("/:seriesId/archive")
  .post(authorizePermissions(...MANAGER_ROLES), archiveTestSeriesHandler);
router
  .route("/:seriesId/duplicate")
  .post(authorizePermissions(...MANAGER_ROLES), duplicateTestSeriesHandler);

router
  .route("/:seriesId/tests")
  .post(authorizePermissions(...MANAGER_ROLES), addTestToSeriesHandler);
router
  .route("/:seriesId/tests/reorder")
  .patch(authorizePermissions(...MANAGER_ROLES), reorderSeriesTestsHandler);
router
  .route("/:seriesId/tests/:testItemId")
  .delete(authorizePermissions(...MANAGER_ROLES), removeTestFromSeriesHandler);

router
  .route("/:seriesId/enroll")
  .post(authorizePermissions(...MANAGER_ROLES), enrollStudentHandler);
router
  .route("/:seriesId/enroll/bulk")
  .post(authorizePermissions(...MANAGER_ROLES), bulkEnrollStudentsHandler);
router
  .route("/:seriesId/enrollments")
  .get(authorizePermissions(...MANAGER_ROLES), listSeriesEnrollmentsHandler);
router
  .route("/:seriesId/analytics")
  .get(authorizePermissions(...MANAGER_ROLES), getSeriesAnalyticsHandler);

export default router;
