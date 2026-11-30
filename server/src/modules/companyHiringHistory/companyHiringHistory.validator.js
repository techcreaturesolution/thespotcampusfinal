import { body, param, query } from "express-validator";
import { validateInput } from "../../middleware/validationMiddleware.js";
import {
  HIRING_HISTORY_OUTCOMES,
  HIRING_HISTORY_SOURCES,
} from "../../utils/constants.js";

export const validateHiringHistoryCompanyIdParam = [
  param("companyId").trim().isMongoId().withMessage("Invalid companyId format"),
  validateInput,
];

export const validateHiringHistoryIdParam = [
  param("historyId").trim().isMongoId().withMessage("Invalid historyId format"),
  validateInput,
];

export const validateHiringJobIdParam = [
  param("jobId").trim().isMongoId().withMessage("Invalid jobId format"),
  validateInput,
];

export const validateHiringHistoryListQuery = [
  query("limit").optional({ checkFalsy: true }).isInt({ min: 1, max: 50 }),
  query("cursor").optional({ checkFalsy: true }).isString().isLength({ max: 300 }),
  query("year").optional({ checkFalsy: true }).isInt({ min: 1990, max: 2100 }),
  query("outcome")
    .optional({ checkFalsy: true })
    .isIn(Object.values(HIRING_HISTORY_OUTCOMES)),
  query("hiring_cycle").optional({ checkFalsy: true }).isString().isLength({ max: 80 }),
  query("recruiter_id").optional({ checkFalsy: true }).isMongoId(),
  query("contact_id").optional({ checkFalsy: true }).isMongoId(),
  query("from").optional({ checkFalsy: true }).isISO8601(),
  query("to").optional({ checkFalsy: true }).isISO8601(),
  query("search").optional({ checkFalsy: true }).isString().isLength({ max: 120 }),
  validateInput,
];

export const validateFinalizeJobHiringBody = [
  body("outcome")
    .optional({ checkFalsy: true })
    .isIn(Object.values(HIRING_HISTORY_OUTCOMES)),
  body("hiring_cycle").optional({ checkFalsy: true }).isString().isLength({ max: 80 }),
  body("hiring_date").optional({ checkFalsy: true }).isISO8601(),
  body("historical_recruiter_id").optional({ checkFalsy: true }).isMongoId(),
  body("historical_contact_id").optional({ checkFalsy: true }).isMongoId(),
  body("offered_count").optional().isInt({ min: 0 }),
  body("joined_count").optional().isInt({ min: 0 }),
  body("close_job").optional().isBoolean(),
  body("notes").optional().isString().isLength({ max: 2000 }),
  validateInput,
];

export const validateRecordHiringHistoryBody = [
  body("source_job_id").optional({ checkFalsy: true }).isMongoId(),
  body("source_type")
    .optional({ checkFalsy: true })
    .isIn(Object.values(HIRING_HISTORY_SOURCES)),
  body("role_title")
    .if((_val, { req }) => !req.body.source_job_id)
    .trim()
    .notEmpty()
    .withMessage("role_title is required")
    .isLength({ max: 180 }),
  body("hiring_cycle").optional({ checkFalsy: true }).isString().isLength({ max: 80 }),
  body("hiring_date").optional({ checkFalsy: true }).isISO8601(),
  body("outcome")
    .optional({ checkFalsy: true })
    .isIn(Object.values(HIRING_HISTORY_OUTCOMES)),
  body("historical_recruiter_id").optional({ checkFalsy: true }).isMongoId(),
  body("historical_contact_id").optional({ checkFalsy: true }).isMongoId(),
  body("openings_count").optional().isInt({ min: 0 }),
  body("applications_count").optional().isInt({ min: 0 }),
  body("shortlisted_count").optional().isInt({ min: 0 }),
  body("interviewed_count").optional().isInt({ min: 0 }),
  body("selected_count").optional().isInt({ min: 0 }),
  body("offered_count").optional().isInt({ min: 0 }),
  body("joined_count").optional().isInt({ min: 0 }),
  body("notes").optional().isString().isLength({ max: 2000 }),
  validateInput,
];

export const validateCorrectHiringHistoryBody = [
  body("reason")
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Correction reason (5..500 characters) is required"),
  body("outcome")
    .optional({ checkFalsy: true })
    .isIn(Object.values(HIRING_HISTORY_OUTCOMES)),
  body("openings_count").optional().isInt({ min: 0 }),
  body("applications_count").optional().isInt({ min: 0 }),
  body("shortlisted_count").optional().isInt({ min: 0 }),
  body("interviewed_count").optional().isInt({ min: 0 }),
  body("selected_count").optional().isInt({ min: 0 }),
  body("offered_count").optional().isInt({ min: 0 }),
  body("joined_count").optional().isInt({ min: 0 }),
  body("notes").optional().isString().isLength({ max: 2000 }),
  validateInput,
];

export const validateArchiveHiringHistoryBody = [
  body("reason")
    .trim()
    .isLength({ min: 5, max: 500 })
    .withMessage("Archive reason (5..500 characters) is required"),
  validateInput,
];
