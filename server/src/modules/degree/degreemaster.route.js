import { Router } from "express";
import { authenticateUser, authorizePermissions } from "../../middleware/authMiddleware.js";
const router = Router();

import {
  getAllDegreeMasters,
  createDegreeMaster,
  getDegreeMaster,
  updateDegreeMaster,
  deleteDegreeMaster,
} from "./degreemaster.controller.js";

router.use(authenticateUser, authorizePermissions("Admin"));
router.route("/").get(getAllDegreeMasters).post(createDegreeMaster);
router.route("/:id").get(getDegreeMaster).patch(updateDegreeMaster).delete(deleteDegreeMaster);

export default router;
