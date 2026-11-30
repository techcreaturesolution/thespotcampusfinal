import { param, query } from "express-validator";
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
