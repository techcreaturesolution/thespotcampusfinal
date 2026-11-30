import { body, param, query } from "express-validator";
import { validateInput } from "../../middleware/validationMiddleware.js";
import {
  COMPANY_CONTACT_COMMUNICATION_METHODS,
  COMPANY_CONTACT_STATUS,
  COMPANY_CONTACT_TYPES,
} from "../../utils/constants.js";

export const validateCompanyIdParam = [
  param("companyId").trim().isMongoId().withMessage("Invalid companyId format"),
  validateInput,
];

export const validateContactIdParam = [
  param("contactId").trim().isMongoId().withMessage("Invalid contactId format"),
  validateInput,
];

export const validateContactListQuery = [
  query("page").optional({ checkFalsy: true }).isInt({ min: 1 }),
  query("limit").optional({ checkFalsy: true }).isInt({ min: 1, max: 50 }),
  query("search").optional({ checkFalsy: true }).isString().isLength({ max: 120 }),
  query("contact_type").optional({ checkFalsy: true }).isIn(COMPANY_CONTACT_TYPES),
  query("status").optional({ checkFalsy: true }).isIn(Object.values(COMPANY_CONTACT_STATUS)),
  query("is_primary").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("sort")
    .optional({ checkFalsy: true })
    .isIn(["primary_first", "newest", "oldest", "a-z", "z-a"]),
  validateInput,
];

export const validateContactUpsertBody = [
  body("first_name").optional().trim().isLength({ min: 1, max: 60 }),
  body("last_name").optional().trim().isLength({ min: 1, max: 60 }),
  body("email").optional().trim().isEmail().withMessage("Invalid email"),
  body("contact_type").optional({ checkFalsy: true }).isIn(COMPANY_CONTACT_TYPES),
  body("preferred_communication_method")
    .optional({ checkFalsy: true })
    .isIn(COMPANY_CONTACT_COMMUNICATION_METHODS),
  validateInput,
];

export const validateContactStatusBody = [
  body("status")
    .trim()
    .isIn(Object.values(COMPANY_CONTACT_STATUS))
    .withMessage("Invalid contact status"),
  body("replacement_primary_contact_id").optional({ checkFalsy: true }).isMongoId(),
  validateInput,
];
