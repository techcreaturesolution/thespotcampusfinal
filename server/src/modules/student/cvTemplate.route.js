import { Router } from "express";
const router = Router();
import upload from "../../middleware/multerMiddleware.js";
import {
  authenticateUser,
  authorizePermissions,
  requireSubscriptionFeature,
} from "../../middleware/authMiddleware.js";
import {
  createTemplate,
  deleteTemplate,
  updateTemplate,
  getAllTemplates,
  compileResumeWithAi,
  downloadResumePdf,
} from "./cvTemplate.controller.js";

const requireCvSub = requireSubscriptionFeature("cv_builder_enabled", { exemptRoles: ["Admin"] });

// Common/Student endpoints
router.route("/").get(authenticateUser, getAllTemplates);
router.route("/compile").post(authenticateUser, requireCvSub, compileResumeWithAi);
router.route("/download-pdf").get(authenticateUser, requireCvSub, downloadResumePdf);

// Admin endpoints
router.route("/admin").post(authenticateUser, authorizePermissions("Admin"), upload.single("thumbnail"), createTemplate);
router.route("/admin/:id")
  .delete(authenticateUser, authorizePermissions("Admin"), deleteTemplate)
  .patch(authenticateUser, authorizePermissions("Admin"), upload.single("thumbnail"), updateTemplate);

export default router;
