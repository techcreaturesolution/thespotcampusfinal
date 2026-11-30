import mongoose from "mongoose";
import tbl_user from "../modules/auth/user.model.js";
import tbl_company from "../modules/company/company.model.js";
import tbl_company_recruiter from "../modules/companyRecruiters/companyRecruiter.model.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../errors/customErrors.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_ERROR_CODES,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_ROLE_RANK,
  RECRUITER_ROLES,
  RECRUITER_STATUS,
} from "./constants.js";

const VALID_PERMISSIONS = new Set(Object.values(RECRUITER_PERMISSIONS));

export const sanitizePermissionsForRole = (role, requestedPermissions = null, actorMaxPermissions = null) => {
  if (!RECRUITER_ROLES.includes(role)) {
    throw new BadRequestError(
      `recruiter_role must be one of: ${RECRUITER_ROLES.join(", ")}`,
      RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA,
    );
  }
  const roleDefaults = RECRUITER_ROLE_DEFAULT_PERMISSIONS[role] || [];
  let perms;
  if (Array.isArray(requestedPermissions)) {
    for (const p of requestedPermissions) {
      if (!VALID_PERMISSIONS.has(p)) {
        throw new BadRequestError(`Invalid permission '${p}'`, RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
      }
    }
    perms = [...new Set(requestedPermissions)];
  } else {
    perms = [...roleDefaults];
  }

  if (Array.isArray(actorMaxPermissions)) {
    const actorSet = new Set(actorMaxPermissions);
    for (const p of perms) {
      if (!actorSet.has(p)) {
        throw new UnauthorizedError(
          `Cannot grant permission '${p}' beyond your own authority`,
          RECRUITER_ERROR_CODES.PRIVILEGE_ESCALATION_DENIED,
        );
      }
    }
  }

  return perms;
};

/**
 * Resolves the authoritative company context and recruiter permissions for Admin, Company owner,
 * or individual authenticated Recruiter users using live database state.
 */
export const resolveCompanyRecruitmentActor = async (
  actor,
  {
    requestedCompanyId = null,
    requiredPermission = null,
    mode = "read",
    deps = {},
  } = {},
) => {
  const Company = deps.Company || tbl_company;
  const User = deps.User || tbl_user;
  const CompanyRecruiter = deps.CompanyRecruiter || tbl_company_recruiter;

  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required", RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED);
  }

  if (actor.role === "Admin") {
    let company = null;
    if (requestedCompanyId) {
      if (!mongoose.isValidObjectId(requestedCompanyId)) {
        throw new BadRequestError("Invalid companyId format", RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
      }
      company = await Company.findById(requestedCompanyId).lean();
      if (!company) {
        throw new NotFoundError("Company not found", RECRUITER_ERROR_CODES.COMPANY_NOT_FOUND);
      }
    }
    return {
      isAdmin: true,
      actorUserId: actor.userId,
      actorRole: "Admin",
      effectiveCompanyId: requestedCompanyId || null,
      company,
      recruiterRole: "COMPANY_ADMIN",
      actorRank: Number.POSITIVE_INFINITY,
      permissions: Object.values(RECRUITER_PERMISSIONS),
      association: null,
      instituteId: null,
    };
  }

  if (actor.role === "Company") {
    const targetCompanyId = requestedCompanyId || actor.userId;
    if (!mongoose.isValidObjectId(targetCompanyId)) {
      throw new BadRequestError("Invalid companyId format", RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
    }
    if (String(targetCompanyId) !== String(actor.userId)) {
      throw new UnauthorizedError("Cross-company access denied", RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED);
    }
    const company = await Company.findById(targetCompanyId).lean();
    if (!company || company.is_deleted) {
      throw new NotFoundError("Company not found", RECRUITER_ERROR_CODES.COMPANY_NOT_FOUND);
    }
    if (
      mode === "write" &&
      (company.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED ||
        company.lifecycle_status === COMPANY_MASTER_STATUS.SUSPENDED)
    ) {
      throw new BadRequestError(
        `Cannot modify records for a ${company.lifecycle_status.toLowerCase()} company`,
        RECRUITER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }
    return {
      isAdmin: false,
      actorUserId: actor.userId,
      actorRole: "Company",
      effectiveCompanyId: String(company._id),
      company,
      recruiterRole: "COMPANY_ADMIN",
      actorRank: RECRUITER_ROLE_RANK.COMPANY_ADMIN,
      permissions: RECRUITER_ROLE_DEFAULT_PERMISSIONS.COMPANY_ADMIN,
      association: null,
      instituteId: null,
    };
  }

  if (actor.role === "Recruiter") {
    const userDoc = await User.findById(actor.userId).lean();
    if (!userDoc || userDoc.is_active === false || userDoc.status !== "Active") {
      throw new UnauthorizedError(
        "Your user account is inactive or suspended",
        RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
      );
    }

    const targetCompanyId = requestedCompanyId || actor.companyId;
    if (!targetCompanyId) {
      throw new UnauthorizedError(
        "No active company association selected for this account",
        RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
      );
    }
    if (!mongoose.isValidObjectId(targetCompanyId)) {
      throw new BadRequestError("Invalid companyId format", RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
    }

    const association = await CompanyRecruiter.findOne({
      company_id: targetCompanyId,
      user_id: actor.userId,
      status: RECRUITER_STATUS.ACTIVE,
      is_deleted: { $ne: true },
    }).lean();

    if (!association) {
      throw new UnauthorizedError(
        "Active recruiter access for this company is required",
        RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
      );
    }

    const company = await Company.findById(targetCompanyId).lean();
    if (!company || company.is_deleted) {
      throw new NotFoundError("Company not found", RECRUITER_ERROR_CODES.COMPANY_NOT_FOUND);
    }
    if (
      company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE ||
      company.company_verified !== COMPANY_VERIFICATION_STATUS.APPROVED
    ) {
      throw new UnauthorizedError(
        "Company account is not currently active or approved",
        RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
      );
    }

    const permissions =
      Array.isArray(association.permissions) && association.permissions.length > 0
        ? association.permissions
        : RECRUITER_ROLE_DEFAULT_PERMISSIONS[association.recruiter_role] || [];

    if (requiredPermission && !permissions.includes(requiredPermission)) {
      throw new UnauthorizedError(
        `Missing required recruiter permission: ${requiredPermission}`,
        RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
      );
    }

    return {
      isAdmin: false,
      actorUserId: String(actor.userId),
      actorRole: "Recruiter",
      effectiveCompanyId: String(company._id),
      company,
      recruiterRole: association.recruiter_role,
      actorRank: RECRUITER_ROLE_RANK[association.recruiter_role] || 0,
      permissions,
      association,
      instituteId: association.institute_id ? String(association.institute_id) : null,
    };
  }

  throw new UnauthorizedError("Unauthorized role", RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED);
};

export const getEffectiveCompanyId = (req) => {
  if (!req?.user) return null;
  if (req.user.effectiveCompanyId) return String(req.user.effectiveCompanyId);
  if (req.user.role === "Recruiter") return req.user.companyId ? String(req.user.companyId) : null;
  return req.user.userId ? String(req.user.userId) : null;
};
