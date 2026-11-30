import { body, param, query } from "express-validator";
import { validateInput } from "../../middleware/validationMiddleware.js";
import {
  REMINDER_NOTIFICATION_CHANNELS,
  REMINDER_STATUS,
  REMINDER_TARGET_TYPES,
} from "../../utils/constants.js";
import { isValidIanaTimeZone } from "./companyReminder.model.js";

export const validateReminderCompanyIdParam = [
  param("companyId").trim().isMongoId().withMessage("Invalid companyId format"),
  validateInput,
];

export const validateReminderIdParam = [
  param("reminderId").trim().isMongoId().withMessage("Invalid reminderId format"),
  validateInput,
];

export const validateNotificationIdParam = [
  param("notificationId").trim().isMongoId().withMessage("Invalid notificationId format"),
  validateInput,
];

export const validateReminderListQuery = [
  query("page").optional({ checkFalsy: true }).isInt({ min: 1, max: 10000 }),
  query("limit").optional({ checkFalsy: true }).isInt({ min: 1, max: 50 }),
  query("status")
    .optional({ checkFalsy: true })
    .isIn([...Object.values(REMINDER_STATUS), "OVERDUE", "UPCOMING"]),
  query("assigned_to_id")
    .optional({ checkFalsy: true })
    .isMongoId()
    .withMessage("Invalid assigned_to_id format"),
  query("target_entity_type")
    .optional({ checkFalsy: true })
    .isIn(Object.values(REMINDER_TARGET_TYPES)),
  query("target_entity_id")
    .optional({ checkFalsy: true })
    .isMongoId()
    .withMessage("Invalid target_entity_id format"),
  query("from").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid from date"),
  query("to").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid to date"),
  query("search").optional({ checkFalsy: true }).isString().isLength({ max: 120 }),
  validateInput,
];

export const validateCreateReminderBody = [
  body("title")
    .trim()
    .notEmpty()
    .withMessage("title is required")
    .isLength({ max: 200 })
    .withMessage("title must be at most 200 characters"),
  body("description").optional().isString().isLength({ max: 2000 }),
  body("target_entity_type")
    .optional({ checkFalsy: true })
    .isIn(Object.values(REMINDER_TARGET_TYPES))
    .withMessage("Invalid target_entity_type"),
  body("target_entity_id")
    .optional({ checkFalsy: true })
    .isMongoId()
    .withMessage("Invalid target_entity_id format"),
  body("assigned_to_id")
    .optional({ checkFalsy: true })
    .isMongoId()
    .withMessage("Invalid assigned_to_id format"),
  body("due_at")
    .notEmpty()
    .withMessage("due_at is required")
    .isISO8601()
    .withMessage("due_at must be a valid ISO-8601 datetime"),
  body("timezone")
    .optional({ checkFalsy: true })
    .isString()
    .custom((val) => isValidIanaTimeZone(val))
    .withMessage("timezone must be a valid IANA timezone"),
  body("notify_before_minutes")
    .optional()
    .isInt({ min: 0, max: 10080 })
    .withMessage("notify_before_minutes must be between 0 and 10080"),
  body("notification_channels")
    .optional({ checkFalsy: true })
    .isIn(Object.values(REMINDER_NOTIFICATION_CHANNELS))
    .withMessage("Invalid notification_channels"),
  body("mute_notifications").optional().isBoolean(),
  validateInput,
];

export const validateUpdateReminderBody = [
  body("title")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("title cannot be empty")
    .isLength({ max: 200 }),
  body("description").optional().isString().isLength({ max: 2000 }),
  body("target_entity_type")
    .optional({ checkFalsy: true })
    .isIn(Object.values(REMINDER_TARGET_TYPES)),
  body("target_entity_id").optional({ checkFalsy: true }).isMongoId(),
  body("notify_before_minutes").optional().isInt({ min: 0, max: 10080 }),
  body("notification_channels")
    .optional({ checkFalsy: true })
    .isIn(Object.values(REMINDER_NOTIFICATION_CHANNELS)),
  body("mute_notifications").optional().isBoolean(),
  validateInput,
];

export const validateRescheduleReminderBody = [
  body("due_at")
    .notEmpty()
    .withMessage("due_at is required")
    .isISO8601()
    .withMessage("due_at must be a valid ISO-8601 datetime"),
  body("timezone")
    .optional({ checkFalsy: true })
    .isString()
    .custom((val) => isValidIanaTimeZone(val))
    .withMessage("timezone must be a valid IANA timezone"),
  body("notify_before_minutes").optional().isInt({ min: 0, max: 10080 }),
  body("notification_channels")
    .optional({ checkFalsy: true })
    .isIn(Object.values(REMINDER_NOTIFICATION_CHANNELS)),
  body("mute_notifications").optional().isBoolean(),
  body("reason").optional().isString().isLength({ max: 500 }),
  validateInput,
];

export const validateCancelReminderBody = [
  body("reason").optional().isString().isLength({ max: 500 }),
  validateInput,
];

export const validateReassignReminderBody = [
  body("assigned_to_id")
    .notEmpty()
    .withMessage("assigned_to_id is required")
    .isMongoId()
    .withMessage("Invalid assigned_to_id format"),
  validateInput,
];
