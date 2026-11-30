import { Router } from "express";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import {
  validateCancelReminderBody,
  validateNotificationIdParam,
  validateReassignReminderBody,
  validateReminderIdParam,
  validateReminderListQuery,
  validateRescheduleReminderBody,
  validateUpdateReminderBody,
} from "./companyReminder.validator.js";
import {
  cancelReminder,
  completeReminder,
  getReminderById,
  getReminderMeta,
  listMyNotifications,
  listMyReminders,
  markNotificationRead,
  reassignReminder,
  rescheduleReminder,
  updateReminder,
} from "./companyReminder.controller.js";

const router = Router();
const ALLOWED_REMINDER_ROLES = ["Admin", "Company", "Recruiter", "College", "TPO", "University"];

router.get("/meta", authorizePermissions(...ALLOWED_REMINDER_ROLES), getReminderMeta);

router.get(
  "/my",
  authorizePermissions(...ALLOWED_REMINDER_ROLES),
  validateReminderListQuery,
  listMyReminders,
);

router.get(
  "/my/notifications",
  authorizePermissions(...ALLOWED_REMINDER_ROLES),
  listMyNotifications,
);

router.patch(
  "/my/notifications/:notificationId/read",
  authorizePermissions(...ALLOWED_REMINDER_ROLES),
  validateNotificationIdParam,
  markNotificationRead,
);

router
  .route("/:reminderId")
  .get(
    authorizePermissions(...ALLOWED_REMINDER_ROLES),
    validateReminderIdParam,
    getReminderById,
  )
  .patch(
    authorizePermissions(...ALLOWED_REMINDER_ROLES),
    validateReminderIdParam,
    validateUpdateReminderBody,
    updateReminder,
  );

router.post(
  "/:reminderId/complete",
  authorizePermissions(...ALLOWED_REMINDER_ROLES),
  validateReminderIdParam,
  completeReminder,
);

router.post(
  "/:reminderId/cancel",
  authorizePermissions(...ALLOWED_REMINDER_ROLES),
  validateReminderIdParam,
  validateCancelReminderBody,
  cancelReminder,
);

router.post(
  "/:reminderId/reschedule",
  authorizePermissions(...ALLOWED_REMINDER_ROLES),
  validateReminderIdParam,
  validateRescheduleReminderBody,
  rescheduleReminder,
);

router.patch(
  "/:reminderId/reassign",
  authorizePermissions(...ALLOWED_REMINDER_ROLES),
  validateReminderIdParam,
  validateReassignReminderBody,
  reassignReminder,
);

export default router;
