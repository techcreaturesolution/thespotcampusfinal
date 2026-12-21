import { Router } from "express";
const router = Router();
import upload from "../../middleware/multerMiddleware.js";

import {
  getCurrentUser,
  updateUserProfile,
  completeProfileSetup,
} from "./user.controller.js";

router.route("/current-user").get(getCurrentUser);
router.route("/update-profile").patch(upload.single("profile_image"), updateUserProfile);
router.route("/profile-setup").post(completeProfileSetup);

export default router;
