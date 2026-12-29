import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  createDelegationHandler,
  createPolicyHandler,
  createReviewHandler,
  getPoliciesHandler,
  listAuditHandler,
  listDelegationsHandler,
  listReviewsHandler,
  listRolesHandler,
  revokeDelegationHandler,
  upsertRolePermissionsHandler,
} from "./enterpriseAccess.controller.js";

const router = express.Router();
const EAM_ADMINS = ["SuperAdmin", "Admin", "College", "University"];

router.get("/roles", authorizePermissions(...EAM_ADMINS), listRolesHandler);
router.put("/roles/:role/permissions", authorizePermissions(...EAM_ADMINS), upsertRolePermissionsHandler);
router.route("/policies").get(authorizePermissions(...EAM_ADMINS), getPoliciesHandler).post(authorizePermissions(...EAM_ADMINS), createPolicyHandler);
router.route("/delegations").get(authorizePermissions(...EAM_ADMINS), listDelegationsHandler).post(authorizePermissions(...EAM_ADMINS), createDelegationHandler);
router.post("/delegations/:id/revoke", authorizePermissions(...EAM_ADMINS), revokeDelegationHandler);
router.route("/reviews").get(authorizePermissions(...EAM_ADMINS), listReviewsHandler).post(authorizePermissions(...EAM_ADMINS), createReviewHandler);
router.get("/audit", authorizePermissions(...EAM_ADMINS), listAuditHandler);

export default router;
