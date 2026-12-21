import { Router } from "express";
import {
  createNotificationTemplateHandler,
  deleteNotificationTemplateHandler,
  getNotificationPreferencesHandler,
  getUnreadNotificationCountHandler,
  listNotificationTemplatesHandler,
  listUserNotificationsHandler,
  markAllNotificationsReadHandler,
  markNotificationReadHandler,
  sendNotificationHandler,
  updateNotificationPreferencesHandler,
  updateNotificationTemplateHandler,
} from "./notification.controller.js";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { validateIdParam } from "../../middleware/validationMiddleware.js";

const router = Router();
const TEMPLATE_MANAGERS = ["Admin", "TPO", "College", "Academic & Training Coordinator"];

router.route("/").get(listUserNotificationsHandler);
router.route("/send").post(authorizePermissions(...TEMPLATE_MANAGERS), sendNotificationHandler);
router.route("/unread-count").get(getUnreadNotificationCountHandler);
router.route("/read-all").post(markAllNotificationsReadHandler);
router
  .route("/preferences")
  .get(getNotificationPreferencesHandler)
  .patch(updateNotificationPreferencesHandler);
router
  .route("/templates")
  .get(listNotificationTemplatesHandler)
  .post(authorizePermissions(...TEMPLATE_MANAGERS), createNotificationTemplateHandler);
router
  .route("/templates/:id")
  .patch(authorizePermissions(...TEMPLATE_MANAGERS), validateIdParam, updateNotificationTemplateHandler)
  .delete(authorizePermissions(...TEMPLATE_MANAGERS), validateIdParam, deleteNotificationTemplateHandler);
router.route("/:id/read").patch(validateIdParam, markNotificationReadHandler);

export default router;
