import { body, param, query } from "express-validator";
import { validateInput } from "../../middleware/validationMiddleware.js";
import {
  COMPANY_ACTIVITY_CATEGORIES,
  COMPANY_ACTIVITY_EVENTS,
} from "../../utils/constants.js";

const EVENT_TYPES = Object.keys(COMPANY_ACTIVITY_EVENTS);

export const validateActivityCompanyIdParam = [
  param("companyId").trim().isMongoId().withMessage("Invalid companyId format"),
  validateInput,
];

export const validateActivityListQuery = [
  query("limit").optional({ checkFalsy: true }).isInt({ min: 1, max: 50 }),
  query("cursor").optional({ checkFalsy: true }).isString().isLength({ max: 300 }),
  query("event_category")
    .optional({ checkFalsy: true })
    .isIn(Object.values(COMPANY_ACTIVITY_CATEGORIES)),
  query("event_type").optional({ checkFalsy: true }).isIn(EVENT_TYPES),
  query("actor_id").optional({ checkFalsy: true }).isMongoId().withMessage("Invalid actor_id format"),
  query("related_entity_id")
    .optional({ checkFalsy: true })
    .isMongoId()
    .withMessage("Invalid related_entity_id format"),
  query("related_entity_type").optional({ checkFalsy: true }).isString().isLength({ max: 60 }),
  query("from").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid 'from' date"),
  query("to").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid 'to' date"),
  query("search").optional({ checkFalsy: true }).isString().isLength({ max: 100 }),
  validateInput,
];

export const validateCreateActivityBody = [
  body("activity_type")
    .trim()
    .isIn(["CALL", "EMAIL", "MEETING", "FOLLOW_UP", "NOTE"])
    .withMessage("activity_type must be CALL, EMAIL, MEETING, FOLLOW_UP, or NOTE"),
  body("summary")
    .trim()
    .isLength({ min: 2, max: 1000 })
    .withMessage("summary is required (2-1000 chars)"),
  body("outcome").optional({ checkFalsy: true }).trim().isLength({ max: 500 }),
  body("next_followup").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid next_followup date"),
  validateInput,
];
