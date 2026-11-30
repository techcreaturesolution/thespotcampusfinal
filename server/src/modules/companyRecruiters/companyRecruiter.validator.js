import { body, param, query } from "express-validator";
import { validateInput } from "../../middleware/validationMiddleware.js";
import {
  RECRUITER_INVITATION_STATUS,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLES,
  RECRUITER_STATUS,
} from "../../utils/constants.js";

const VALID_PERMS = Object.values(RECRUITER_PERMISSIONS);

export const validateRecruiterCompanyIdParam = [
  param("companyId").trim().isMongoId().withMessage("Invalid companyId format"),
  validateInput,
];

export const validateRecruiterIdParam = [
  param("recruiterId").trim().isMongoId().withMessage("Invalid recruiterId format"),
  validateInput,
];

export const validateInvitationIdParam = [
  param("id").trim().isMongoId().withMessage("Invalid invitation id format"),
  validateInput,
];

export const validateRecruiterListQuery = [
  query("page").optional({ checkFalsy: true }).isInt({ min: 1 }),
  query("limit").optional({ checkFalsy: true }).isInt({ min: 1, max: 50 }),
  query("search").optional({ checkFalsy: true }).isString().isLength({ max: 120 }),
  query("recruiter_role").optional({ checkFalsy: true }).isIn(RECRUITER_ROLES),
  query("status").optional({ checkFalsy: true }).isIn(Object.values(RECRUITER_STATUS)),
  query("is_primary").optional({ checkFalsy: true }).isIn(["true", "false"]),
  query("sort").optional({ checkFalsy: true }).isIn(["primary_first", "newest", "oldest", "a-z", "z-a"]),
  validateInput,
];

export const validateInvitationListQuery = [
  query("page").optional({ checkFalsy: true }).isInt({ min: 1 }),
  query("limit").optional({ checkFalsy: true }).isInt({ min: 1, max: 50 }),
  query("status").optional({ checkFalsy: true }).isIn(Object.values(RECRUITER_INVITATION_STATUS)),
  validateInput,
];

export const validateAddRecruiterBody = [
  body("user_id").optional({ checkFalsy: true }).isMongoId().withMessage("Invalid user_id format"),
  body("email").optional({ checkFalsy: true }).trim().isEmail().withMessage("Invalid email"),
  body("contact_id").optional({ checkFalsy: true }).isMongoId().withMessage("Invalid contact_id format"),
  body("recruiter_role").optional({ checkFalsy: true }).isIn(RECRUITER_ROLES),
  body("permissions")
    .optional()
    .isArray()
    .custom((arr) => arr.every((p) => VALID_PERMS.includes(p))),
  validateInput,
];

export const validateUpdateRecruiterBody = [
  body("contact_id").optional({ nullable: true }),
  body("designation").optional().isString().isLength({ max: 100 }),
  body("department").optional().isString().isLength({ max: 100 }),
  validateInput,
];

export const validateRecruiterRoleBody = [
  body("recruiter_role").trim().isIn(RECRUITER_ROLES).withMessage("Invalid recruiter_role"),
  body("permissions")
    .optional()
    .isArray()
    .custom((arr) => arr.every((p) => VALID_PERMS.includes(p))),
  validateInput,
];

export const validateRecruiterStatusBody = [
  body("status").trim().isIn(Object.values(RECRUITER_STATUS)).withMessage("Invalid recruiter status"),
  body("replacement_primary_recruiter_id").optional({ checkFalsy: true }).isMongoId(),
  validateInput,
];

export const validateInviteRecruiterBody = [
  body("email").trim().isEmail().withMessage("Valid invitee email is required"),
  body("recruiter_role").optional({ checkFalsy: true }).isIn(RECRUITER_ROLES),
  body("contact_id").optional({ checkFalsy: true }).isMongoId(),
  body("permissions")
    .optional()
    .isArray()
    .custom((arr) => arr.every((p) => VALID_PERMS.includes(p))),
  validateInput,
];

export const validateAcceptInvitationBody = [
  param("token").trim().isLength({ min: 16, max: 128 }).withMessage("Invalid invitation token"),
  body("full_name").optional().isString().isLength({ max: 140 }),
  body("password").optional().isString().isLength({ min: 6, max: 128 }),
  validateInput,
];

export const validateAssignPrimaryBody = [
  body("recruiter_id").trim().isMongoId().withMessage("Valid recruiter_id is required"),
  body("reason").optional().isString().isLength({ max: 240 }),
  validateInput,
];

export const validatePrimaryReasonBody = [
  body("reason").optional().isString().isLength({ max: 240 }),
  validateInput,
];
