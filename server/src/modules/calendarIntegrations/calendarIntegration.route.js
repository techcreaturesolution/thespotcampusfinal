import express from "express";
import {
  checkAvailabilityHandler,
  connectProviderHandler,
  disconnectAccountHandler,
  getProvidersHandler,
  listAccountsHandler,
  listConflictsHandler,
  listSyncHistoryHandler,
  resolveConflictHandler,
  triggerSyncHandler,
  updatePreferencesHandler,
} from "./calendarIntegration.controller.js";

const router = express.Router();

router.get("/providers", getProvidersHandler);
router.post("/:provider/connect", connectProviderHandler);
router.get("/accounts", listAccountsHandler);
router.delete("/accounts/:id", disconnectAccountHandler);
router.patch("/accounts/:id/preferences", updatePreferencesHandler);
router.post("/accounts/:id/sync", triggerSyncHandler);
router.get("/accounts/:id/sync-history", listSyncHistoryHandler);
router.get("/conflicts", listConflictsHandler);
router.post("/conflicts/:id/resolve", resolveConflictHandler);
router.get("/availability", checkAvailabilityHandler);

export default router;
