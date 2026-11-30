import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { getCompanyActivityMeta } from "./companyActivity.controller.js";

const router = Router();

// Immutable read-only timeline taxonomy endpoint
router.get(
  "/meta",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  getCompanyActivityMeta,
);

export default router;
