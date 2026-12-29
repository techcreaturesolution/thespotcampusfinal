import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  approveParticipationHandler,
  createCampaignHandler,
  getCampaignAnalyticsHandler,
  inviteInstitutionsHandler,
  listCampaignsHandler,
  rejectParticipationHandler,
  withdrawParticipationHandler,
} from "./multiInstitution.controller.js";

const router = express.Router();
const INSTITUTION_APPROVERS = ["Admin", "TPO", "College"];

router
  .route("/campaigns")
  .post(authorizePermissions("Admin", "Company", "Recruiter", "TPO", "College"), createCampaignHandler)
  .get(listCampaignsHandler);
router.post(
  "/campaigns/:id/institutions/invite",
  authorizePermissions("Admin", "Company", "Recruiter", "TPO", "College"),
  inviteInstitutionsHandler,
);
router.post(
  "/campaigns/:id/institutions/:institutionId/approve",
  authorizePermissions(...INSTITUTION_APPROVERS),
  approveParticipationHandler,
);
router.post(
  "/campaigns/:id/institutions/:institutionId/reject",
  authorizePermissions(...INSTITUTION_APPROVERS),
  rejectParticipationHandler,
);
router.post(
  "/campaigns/:id/institutions/:institutionId/withdraw",
  authorizePermissions(...INSTITUTION_APPROVERS),
  withdrawParticipationHandler,
);
router.get("/campaigns/:id/analytics", getCampaignAnalyticsHandler);

export default router;
