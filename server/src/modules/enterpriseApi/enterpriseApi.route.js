import express from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  createClientHandler,
  generateCredentialHandler,
  getAnalyticsHandler,
  listClientsHandler,
  listProductsHandler,
  listVersionsHandler,
  makeStatusHandler,
  registerWebhookHandler,
  revokeCredentialHandler,
} from "./enterpriseApi.controller.js";

const router = express.Router();
const API_ADMINS = ["Admin", "SuperAdmin", "College"];

router.route("/clients").post(authorizePermissions(...API_ADMINS), createClientHandler).get(authorizePermissions(...API_ADMINS), listClientsHandler);
router.post("/clients/:id/activate", authorizePermissions(...API_ADMINS), makeStatusHandler("ACTIVE"));
router.post("/clients/:id/suspend", authorizePermissions(...API_ADMINS), makeStatusHandler("SUSPENDED"));
router.post("/clients/:id/revoke", authorizePermissions(...API_ADMINS), makeStatusHandler("REVOKED"));
router.post("/clients/:id/credentials", authorizePermissions(...API_ADMINS), generateCredentialHandler);
router.post("/clients/:id/credentials/:credentialId/revoke", authorizePermissions(...API_ADMINS), revokeCredentialHandler);
router.get("/products", listProductsHandler);
router.get("/versions", listVersionsHandler);
router.get("/analytics", authorizePermissions(...API_ADMINS), getAnalyticsHandler);
router.post("/webhooks", authorizePermissions(...API_ADMINS), registerWebhookHandler);

export default router;
