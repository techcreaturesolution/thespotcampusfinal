import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  getOfferHistoryHandler,
  getOfferLetterHandler,
  getOfferPackageHandler,
  getStudentOfferDetailHandler,
  getStudentOffersPortfolioHandler,
} from "./offer.controller.js";

const router = Router();

router
  .route("/")
  .get(authorizePermissions("Student"), getStudentOffersPortfolioHandler);

router
  .route("/:offerId")
  .get(authorizePermissions("Student"), getStudentOfferDetailHandler);

router
  .route("/:offerId/history")
  .get(authorizePermissions("Student"), getOfferHistoryHandler);

router
  .route("/:offerId/package")
  .get(authorizePermissions("Student"), getOfferPackageHandler);

router
  .route("/:offerId/letter")
  .get(authorizePermissions("Student"), getOfferLetterHandler);

export default router;
