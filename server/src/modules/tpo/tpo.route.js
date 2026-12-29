import { Router } from "express";
const router = Router();
import upload from "../../middleware/multerMiddleware.js";
import { authenticateUser, authorizePermissions } from "../../middleware/authMiddleware.js";

import {
  getAllTPOs,
  createTPO,
  getTPO,
  updateTPO,
  deleteTPO,
} from "./tpo.controller.js";

const TPO_MANAGERS = ["Admin", "University", "College"];
const TPO_CREATORS = ["University", "College"];

router
  .route("/")
  .get(authenticateUser, authorizePermissions(...TPO_MANAGERS), getAllTPOs)
  .post(authenticateUser, authorizePermissions(...TPO_CREATORS), upload.single("tpo_image"), createTPO);
router
  .route("/:id")
  .get(authenticateUser, authorizePermissions(...TPO_MANAGERS, "TPO"), getTPO)
  .patch(authenticateUser, authorizePermissions(...TPO_MANAGERS), upload.single("tpo_image"), updateTPO)
  .delete(authenticateUser, authorizePermissions(...TPO_MANAGERS), deleteTPO);

export default router;
