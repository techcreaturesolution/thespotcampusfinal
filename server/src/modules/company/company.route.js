import { Router } from "express";
const router = Router();
import upload from "../../middleware/multerMiddleware.js";
import { authenticateUser, authorizePermissions } from "../../middleware/authMiddleware.js";
import { authLimiter } from "../../config/rateLimiter.js";

import {
  getAllCompanys,
  createCompany,
  getCompany,
  updateCompany,
  deleteCompany,
  updateStatus,
} from "./company.controller.js";

router
  .route("/")
  .get(authenticateUser, authorizePermissions("Admin"), getAllCompanys)
  .post(authLimiter, upload.single("company_logo"), createCompany);

router
  .route("/:id")
  .get(authenticateUser, authorizePermissions("Admin", "Company"), getCompany)
  .patch(authenticateUser, authorizePermissions("Admin", "Company"), upload.single("company_logo"), updateCompany)
  .delete(authenticateUser, authorizePermissions("Admin"), deleteCompany);

router
  .route("/:id/status/:status")
  .patch(authenticateUser, authorizePermissions("Admin"), updateStatus);

export default router;
