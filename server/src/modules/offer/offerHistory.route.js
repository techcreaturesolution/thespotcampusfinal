import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { listInstituteOfferHistoryHandler } from "./offer.controller.js";

const router = Router();
const OFFER_MANAGER_ROLES = ["Admin", "TPO", "College", "Company", "Recruiter"];

router
  .route("/")
  .get(authorizePermissions(...OFFER_MANAGER_ROLES), listInstituteOfferHistoryHandler);

export default router;
