import express from "express";
import {
  getAnalyticsHandler,
  getDashboardHandler,
  listTeamHandler,
  updateTeamPermissionsHandler,
} from "./recruiterPortal.controller.js";

const router = express.Router();

router.get("/dashboard", getDashboardHandler);
router.get("/team", listTeamHandler);
router.patch("/team/:id/permissions", updateTeamPermissionsHandler);
router.get("/analytics", getAnalyticsHandler);

export default router;
