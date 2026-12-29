import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  archiveTemplateHandler,
  assignQuestionRulesHandler,
  configureSectionsHandler,
  createTemplateHandler,
  duplicateTemplateHandler,
  generateMockExamHandler,
  getAdminCompanyAnalyticsHandler,
  getStudentCompanyAnalyticsHandler,
  getStudentCompanyDashboardHandler,
  getTemplateDetailsHandler,
  listTemplatesHandler,
  publishTemplateHandler,
  scheduleCompanyMockHandler,
  startCompanyMockHandler,
  submitCompanyMockHandler,
  updateTemplateHandler,
} from "./companyMockTemplate.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

// Student endpoints
router
  .route("/student/dashboard")
  .get(authorizePermissions("Student"), getStudentCompanyDashboardHandler);
router
  .route("/student/analytics")
  .get(authorizePermissions("Student"), getStudentCompanyAnalyticsHandler);
router
  .route("/student/:templateId/start")
  .post(authorizePermissions("Student"), startCompanyMockHandler);
router
  .route("/student/attempt/:attemptId/submit")
  .post(authorizePermissions("Student"), submitCompanyMockHandler);

// Admin / TPO / College endpoints
router
  .route("/")
  .get(authorizePermissions(...MANAGER_ROLES), listTemplatesHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createTemplateHandler);
router
  .route("/analytics")
  .get(authorizePermissions(...MANAGER_ROLES), getAdminCompanyAnalyticsHandler);
router
  .route("/:templateId")
  .get(authorizePermissions("Admin", "TPO", "College", "Student"), getTemplateDetailsHandler)
  .patch(authorizePermissions(...MANAGER_ROLES), updateTemplateHandler);
router
  .route("/:templateId/publish")
  .post(authorizePermissions(...MANAGER_ROLES), publishTemplateHandler);
router
  .route("/:templateId/archive")
  .post(authorizePermissions(...MANAGER_ROLES), archiveTemplateHandler);
router
  .route("/:templateId/duplicate")
  .post(authorizePermissions(...MANAGER_ROLES), duplicateTemplateHandler);
router
  .route("/:templateId/sections")
  .put(authorizePermissions(...MANAGER_ROLES), configureSectionsHandler);
router
  .route("/:templateId/rules")
  .put(authorizePermissions(...MANAGER_ROLES), assignQuestionRulesHandler);
router
  .route("/:templateId/generate")
  .post(authorizePermissions(...MANAGER_ROLES), generateMockExamHandler);
router
  .route("/:templateId/schedule")
  .post(authorizePermissions(...MANAGER_ROLES), scheduleCompanyMockHandler);

export default router;
