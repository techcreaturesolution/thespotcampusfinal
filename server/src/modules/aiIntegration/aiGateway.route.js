import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { careerAssistantLimiter } from "../../config/rateLimiter.js";
import {
  generateHandler,
  generateStructuredHandler,
  getProviderHealthHandler,
  getTemplatesHandler,
} from "./aiGateway.controller.js";

const router = express.Router();
const ADMIN_ROLES = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

router.route("/generate").post(careerAssistantLimiter, generateHandler);
router.route("/structured-output").post(careerAssistantLimiter, generateStructuredHandler);
router.route("/providers/health").get(authorizePermissions(...ADMIN_ROLES), getProviderHealthHandler);
router.route("/templates").get(authorizePermissions(...ADMIN_ROLES), getTemplatesHandler);

export default router;
