import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  validateArchiveHiringHistoryBody,
  validateCorrectHiringHistoryBody,
  validateHiringHistoryIdParam,
} from "./companyHiringHistory.validator.js";
import {
  archiveHiringHistory,
  correctHiringHistory,
  getHiringHistoryDetail,
  getHiringHistoryMeta,
} from "./companyHiringHistory.controller.js";

const router = Router();
const ALLOWED_ROLES = ["Admin", "Company", "Recruiter", "College", "TPO", "University"];

router.get("/meta", authorizePermissions(...ALLOWED_ROLES), getHiringHistoryMeta);

router.get(
  "/:historyId",
  authorizePermissions(...ALLOWED_ROLES),
  validateHiringHistoryIdParam,
  getHiringHistoryDetail,
);

router.patch(
  "/:historyId/correct",
  authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"),
  validateHiringHistoryIdParam,
  validateCorrectHiringHistoryBody,
  correctHiringHistory,
);

router.post(
  "/:historyId/archive",
  authorizePermissions("Admin"),
  validateHiringHistoryIdParam,
  validateArchiveHiringHistoryBody,
  archiveHiringHistory,
);

export default router;
