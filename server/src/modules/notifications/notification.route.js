import { Router } from "express";
import {
  getNotificationPreferencesHandler,
  getUnreadNotificationCountHandler,
  listUserNotificationsHandler,
  markAllNotificationsReadHandler,
  markNotificationReadHandler,
  updateNotificationPreferencesHandler,
} from "./notification.controller.js";
import { validateIdParam } from "../../middleware/validationMiddleware.js";

const router = Router();

router.route("/").get(listUserNotificationsHandler);
router.route("/unread-count").get(getUnreadNotificationCountHandler);
router.route("/read-all").post(markAllNotificationsReadHandler);
router
  .route("/preferences")
  .get(getNotificationPreferencesHandler)
  .patch(updateNotificationPreferencesHandler);
router.route("/:id/read").patch(validateIdParam, markNotificationReadHandler);

export default router;
