import { Router } from "express";
const router = Router();

import { getDashboardStats, getAdminReport, getAllTransactions } from "./dashboard.controller.js";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { CANONICAL_ROLE_LIST } from "../../rbac/roleRegistry.js";

router.route("/").get(authorizePermissions(...CANONICAL_ROLE_LIST), getDashboardStats);
router.route("/admin-report").get(authorizePermissions("Admin"), getAdminReport);
router.route("/transactions").get(authorizePermissions("Admin"), getAllTransactions);

export default router;
