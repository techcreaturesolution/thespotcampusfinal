import { body, param, query } from "express-validator";
import { validateInput } from "../../middleware/validationMiddleware.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_SIZES,
  COMPANY_TYPES,
  COMPANY_VERIFICATION_STATUS,
} from "../../utils/constants.js";

const VALID_SORT_KEYS = [
  "newest",
  "oldest",
  "a-z",
  "z-a",
  "name_asc",
  "name_desc",
  "updated_desc",
  "updated_asc",
  "lifecycle_asc",
  "relevance",
];

const validateCsvEnum = (allowed, label) => (rawVal) => {
  const parts = String(rawVal)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length > 20) throw new Error(`${label} cannot exceed 20 values`);
  for (const part of parts) {
    if (!allowed.includes(part)) {
      throw new Error(`Invalid ${label} value '${part}'`);
    }
  }
  return true;
};

export const validateCompanyIdParam = [
  param("id").trim().isMongoId().withMessage("Invalid company ID format"),
  validateInput,
];

export const validateCompanyListQuery = [
  query("page").optional({ checkFalsy: true }).isInt({ min: 1, max: 10000 }).withMessage("Invalid page"),
  query("limit").optional({ checkFalsy: true }).isInt({ min: 1, max: 50 }).withMessage("Limit must be 1..50"),
  query("search").optional({ checkFalsy: true }).isString().isLength({ max: 120 }),
  query("company_id").optional({ checkFalsy: true }).isMongoId().withMessage("Invalid company_id"),
  query("industry").optional({ checkFalsy: true }).isString().isLength({ max: 160 }),
  query("location").optional({ checkFalsy: true }).isString().isLength({ max: 100 }),
  query("city").optional({ checkFalsy: true }).isString().isLength({ max: 80 }),
  query("state").optional({ checkFalsy: true }).isString().isLength({ max: 80 }),
  query("country").optional({ checkFalsy: true }).isString().isLength({ max: 80 }),
  query("company_type")
    .optional({ checkFalsy: true })
    .custom(validateCsvEnum(COMPANY_TYPES, "company_type")),
  query("lifecycle_status")
    .optional({ checkFalsy: true })
    .custom(validateCsvEnum(Object.values(COMPANY_MASTER_STATUS), "lifecycle_status")),
  query("company_verified")
    .optional({ checkFalsy: true })
    .custom(
      validateCsvEnum(
        [...Object.values(COMPANY_VERIFICATION_STATUS), "0", "1"],
        "company_verified",
      ),
    ),
  query("created_from").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid created_from date"),
  query("created_to").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid created_to date"),
  query("updated_from").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid updated_from date"),
  query("updated_to").optional({ checkFalsy: true }).isISO8601().withMessage("Invalid updated_to date"),
  query("has_contact").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("has_recruiter").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("has_primary_recruiter").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("has_hiring_history").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("has_followup").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("followup_status").optional({ checkFalsy: true }).isIn(["OVERDUE", "UPCOMING", "PENDING"]),
  query("include_archived").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("include_facets").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("sort")
    .optional({ checkFalsy: true })
    .isIn(VALID_SORT_KEYS)
    .withMessage(`sort must be one of: ${VALID_SORT_KEYS.join(", ")}`),
  validateInput,
];

export const validateCompanyStatusUpdate = [
  body("lifecycle_status")
    .trim()
    .isIn(Object.values(COMPANY_MASTER_STATUS))
    .withMessage("Invalid lifecycle_status"),
  validateInput,
];

export const validateLifecycleTransitionBody = [
  body("reason").optional().isString().isLength({ max: 500 }).withMessage("Reason max 500 characters"),
  body("idempotency_key").optional().isString().isLength({ max: 120 }),
  body("expected_version").optional().isInt({ min: 1 }),
  validateInput,
];

export const validateLifecycleHistoryQuery = [
  query("page").optional({ checkFalsy: true }).isInt({ min: 1, max: 10000 }),
  query("limit").optional({ checkFalsy: true }).isInt({ min: 1, max: 50 }),
  validateInput,
];

export const validateCompanyMasterUpsert = [
  body("company_name").optional().trim().isLength({ min: 2, max: 160 }),
  body("company_email").optional().trim().isEmail().withMessage("Invalid company_email"),
  body("company_size").optional({ checkFalsy: true }).isIn(COMPANY_SIZES),
  body("company_type").optional({ checkFalsy: true }).isIn(COMPANY_TYPES),
  validateInput,
];
