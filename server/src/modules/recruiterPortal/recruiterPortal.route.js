import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  getAnalyticsHandler,
  getDashboardHandler,
  listTeamHandler,
  updateTeamPermissionsHandler,
} from "./recruiterPortal.controller.js";

const router = express.Router();
const RECRUITER_PORTAL_ROLES = ["Admin", "Company", "Recruiter", "TPO", "College"];

router.get("/dashboard", authorizePermissions(...RECRUITER_PORTAL_ROLES), getDashboardHandler);
router.get("/team", authorizePermissions(...RECRUITER_PORTAL_ROLES), listTeamHandler);
router.patch("/team/:id/permissions", authorizePermissions(...RECRUITER_PORTAL_ROLES), updateTeamPermissionsHandler);
router.get("/analytics", authorizePermissions(...RECRUITER_PORTAL_ROLES), getAnalyticsHandler);

export default router;
