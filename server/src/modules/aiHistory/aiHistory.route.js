import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  exportMyAiHistoryHandler,
  getAdminAiHistoryAnalyticsHandler,
  getMyAiHistoryHandler,
  getMyAiUsageHistoryHandler,
} from "./aiHistory.controller.js";

const router = express.Router();
const ADMIN_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

router.route("/me").get(authorizePermissions("Student"), getMyAiHistoryHandler);
router.route("/me/usage").get(authorizePermissions("Student"), getMyAiUsageHistoryHandler);
router.route("/export").post(authorizePermissions("Student"), exportMyAiHistoryHandler);
router.route("/admin/analytics").get(authorizePermissions(...ADMIN_ROLES), getAdminAiHistoryAnalyticsHandler);

export default router;
