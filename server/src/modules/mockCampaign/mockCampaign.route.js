import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  advanceStageHandler,
  archiveCampaignHandler,
  assignStageAssessmentHandler,
  bulkRegisterHandler,
  cancelCampaignHandler,
  configureJobsHandler,
  configureStagesHandler,
  createCampaignHandler,
  generateMockOfferHandler,
  getCampaignAnalyticsHandler,
  getCampaignDetailsHandler,
  getEligibleStudentsHandler,
  getEvaluatorAssignmentsHandler,
  getStudentDashboardHandler,
  getStudentProgressHandler,
  listCampaignsHandler,
  publishCampaignHandler,
  recordEvaluationHandler,
  registerStudentHandler,
  respondMockOfferHandler,
  scheduleInterviewHandler,
  updateCampaignHandler,
} from "./mockCampaign.controller.js";

const router = Router();
const MANAGER_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

// Student endpoints
router
  .route("/student/dashboard")
  .get(authorizePermissions("Student"), getStudentDashboardHandler);
router
  .route("/student/:campaignId/register")
  .post(authorizePermissions("Student"), registerStudentHandler);
router
  .route("/student/:campaignId/progress")
  .get(authorizePermissions("Student"), getStudentProgressHandler);
router
  .route("/student/:campaignId/offer/respond")
  .post(authorizePermissions("Student"), respondMockOfferHandler);

// Evaluator endpoints
router
  .route("/evaluator/assignments")
  .get(
    authorizePermissions("Admin", "TPO", "College", "Evaluator", "Faculty"),
    getEvaluatorAssignmentsHandler,
  );
router
  .route("/:campaignId/stages/:stageId/evaluate")
  .post(
    authorizePermissions("Admin", "TPO", "College", "Evaluator", "Faculty"),
    recordEvaluationHandler,
  );

// Admin / TPO / College endpoints
router
  .route("/")
  .get(authorizePermissions(...MANAGER_ROLES), listCampaignsHandler)
  .post(authorizePermissions(...MANAGER_ROLES), createCampaignHandler);
router
  .route("/:campaignId")
  .get(authorizePermissions("Admin", "TPO", "College", "Student"), getCampaignDetailsHandler)
  .patch(authorizePermissions(...MANAGER_ROLES), updateCampaignHandler);
router
  .route("/:campaignId/publish")
  .post(authorizePermissions(...MANAGER_ROLES), publishCampaignHandler);
router
  .route("/:campaignId/cancel")
  .post(authorizePermissions(...MANAGER_ROLES), cancelCampaignHandler);
router
  .route("/:campaignId/archive")
  .post(authorizePermissions(...MANAGER_ROLES), archiveCampaignHandler);
router
  .route("/:campaignId/jobs")
  .put(authorizePermissions(...MANAGER_ROLES), configureJobsHandler);
router
  .route("/:campaignId/eligible-students")
  .get(authorizePermissions(...MANAGER_ROLES), getEligibleStudentsHandler);
router
  .route("/:campaignId/register/bulk")
  .post(authorizePermissions(...MANAGER_ROLES), bulkRegisterHandler);
router
  .route("/:campaignId/stages")
  .put(authorizePermissions(...MANAGER_ROLES), configureStagesHandler);
router
  .route("/:campaignId/stages/:stageId/assessment")
  .put(authorizePermissions(...MANAGER_ROLES), assignStageAssessmentHandler);
router
  .route("/:campaignId/stages/:stageId/schedule-interview")
  .post(authorizePermissions(...MANAGER_ROLES), scheduleInterviewHandler);
router
  .route("/:campaignId/students/:studentId/advance")
  .post(authorizePermissions(...MANAGER_ROLES), advanceStageHandler);
router
  .route("/:campaignId/offers")
  .post(authorizePermissions(...MANAGER_ROLES), generateMockOfferHandler);
router
  .route("/:campaignId/analytics")
  .get(authorizePermissions(...MANAGER_ROLES), getCampaignAnalyticsHandler);

export default router;
