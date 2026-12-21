import mongoose from "mongoose";
import { BadRequestError, UnauthenticatedError, UnauthorizedError } from "../errors/customErrors.js";
import { verifyJWT } from "../utils/tokenUtils.js";
import { getActiveStudentSubscription } from "../services/subscription.service.js";
import { resolveCompanyRecruitmentActor } from "../utils/recruiterUtils.js";
import { isRoleAllowed, normalizeRole } from "../rbac/roleRegistry.js";
import tbl_college from "../modules/college/college.model.js";
import {
  enforceResourceScope,
  hasAllPermissions,
} from "../rbac/rbac.service.js";

const INSTITUTION_BOUND_ROLES = new Set([
  "Student",
  "College Admin",
  "TPO / Placement Officer",
  "Department Placement Coordinator",
  "Academic & Training Coordinator",
  "Evaluator & Mentor",
]);

// Legacy authentication middleware (kept for compatibility)
export const authenticateUser = async (req, res, next) => {
  try {
    let token = null;
    if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
      token = req.headers.authorization.split(" ")[1];
    }
    if (!token) {
      token = req.cookies?.token;
    }

    if (!token) throw new UnauthenticatedError("authentication invalid");

    let decoded;
    try {
      decoded = verifyJWT(token);
    } catch (error) {
      throw new UnauthenticatedError("authentication invalid");
    }

    const {
      userId,
      role,
      canonicalRole,
      permissions,
      scope,
      companyId,
      instituteId,
      universityId,
    } = decoded;
    const resolvedCanonical = normalizeRole(canonicalRole || role);
    const resolvedScope = scope && typeof scope === "object" ? scope : {};
    let effectiveInstituteId =
      instituteId ||
      (resolvedScope.collegeId ? String(resolvedScope.collegeId) : null) ||
      (resolvedCanonical === "College Admin" && userId ? String(userId) : null);
    const effectiveUniversityId =
      universityId ||
      (resolvedScope.universityId ? String(resolvedScope.universityId) : null) ||
      (resolvedCanonical === "University Admin" && userId ? String(userId) : null);

    const rawHeaderInst = req.headers["x-institution-id"];
    if (rawHeaderInst !== undefined && String(rawHeaderInst).trim() !== "") {
      const headerInstId = String(rawHeaderInst).trim();
      if (!mongoose.Types.ObjectId.isValid(headerInstId)) {
        throw new BadRequestError("Invalid X-Institution-ID header");
      }

      if (resolvedCanonical === "Super Admin") {
        effectiveInstituteId = headerInstId;
      } else if (resolvedCanonical === "University Admin") {
        const canQueryCollege =
          mongoose.connection.readyState === 1 ||
          tbl_college.exists !== mongoose.Model.exists;
        if (canQueryCollege) {
          const owned = await tbl_college.exists({
            _id: headerInstId,
            college_university_id: userId,
          });
          if (!owned) {
            throw new UnauthorizedError("Cross-institution access denied via X-Institution-ID");
          }
        }
        effectiveInstituteId = headerInstId;
      } else if (INSTITUTION_BOUND_ROLES.has(resolvedCanonical)) {
        if (!effectiveInstituteId || String(effectiveInstituteId) !== headerInstId) {
          throw new UnauthorizedError("Cross-institution access denied via X-Institution-ID");
        }
      } else if (effectiveInstituteId && String(effectiveInstituteId) !== headerInstId) {
        throw new UnauthorizedError("Cross-institution access denied via X-Institution-ID");
      }
    }

    const requestedHeaderCompany = req.headers["x-company-id"];
    req.user = {
      userId,
      role,
      canonicalRole: resolvedCanonical || role,
      permissions: Array.isArray(permissions) ? permissions : [],
      scope: resolvedScope,
      instituteId: effectiveInstituteId || null,
      universityId: effectiveUniversityId || null,
      companyId:
        resolvedCanonical === "Recruiter / Company HR" && requestedHeaderCompany
          ? String(requestedHeaderCompany)
          : companyId || null,
    };
    return next();
  } catch (err) {
    return next(err);
  }
};

export const requireTenantContext = (req, _res, next) => {
  if (!req.user) {
    throw new UnauthenticatedError("authentication invalid");
  }
  const canonical = normalizeRole(req.user.canonicalRole || req.user.role);
  if (canonical === "Super Admin") {
    return next();
  }
  if (!req.user.instituteId && !req.user.universityId) {
    throw new UnauthorizedError("Tenant institution context is required");
  }
  return next();
};

export const authorizePermissions = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !isRoleAllowed(req.user.canonicalRole || req.user.role, roles)) {
      throw new UnauthorizedError("Unauthorized to access this route");
    }
    next();
  };
};

export const requireModulePermissions = (...requiredPermissions) => {
  return (req, _res, next) => {
    if (!req.user) {
      throw new UnauthenticatedError("authentication invalid");
    }
    const canonical = normalizeRole(req.user.canonicalRole || req.user.role);
    if (canonical === "Super Admin") {
      return next();
    }
    if (!hasAllPermissions(req.user.permissions || [], requiredPermissions)) {
      throw new UnauthorizedError(
        `Missing required permission(s): ${requiredPermissions.join(", ")}`,
      );
    }
    return next();
  };
};

export const requireScopedAccess = (resolveResource) => {
  return async (req, _res, next) => {
    if (!req.user) {
      throw new UnauthenticatedError("authentication invalid");
    }
    const resource =
      typeof resolveResource === "function" ? await resolveResource(req) : resolveResource || {};
    enforceResourceScope(req.user, resource);
    return next();
  };
};

export const requireCompanyPermission = (requiredPermission, { mode = "write" } = {}) => {
  return async (req, _res, next) => {
    const requestedCompanyId = req.params?.companyId || req.headers["x-company-id"] || null;
    const ctx = await resolveCompanyRecruitmentActor(req.user, {
      requestedCompanyId,
      requiredPermission,
      mode,
    });
    if (ctx.effectiveCompanyId) {
      req.user.effectiveCompanyId = ctx.effectiveCompanyId;
      req.user.recruiterRole = ctx.recruiterRole;
      req.user.recruiterPermissions = ctx.permissions;
      req.user.recruiterInstituteId = ctx.instituteId;
    }
    next();
  };
};

// Enhanced authentication middleware with additional security features
export const enhancedAuthenticateUser = (req, res, next) => {
  let token = null;
  if (req.headers.authorization && req.headers.authorization.startsWith("Bearer ")) {
    token = req.headers.authorization.split(" ")[1];
  }
  if (!token) {
    token = req.cookies?.token;
  }
  
  if (!token) {
    throw new UnauthenticatedError("No authentication token provided");
  }
  
  try {
    const decoded = verifyJWT(token);
    req.user = { 
      userId: decoded.userId, 
      role: decoded.role,
      email: decoded.email,
      tokenId: decoded.jti,
      sessionId: decoded.sessionId
    };
    
    // Additional session validation
    if (req.session) {
      // Validate session belongs to the same user
      if (req.session.userId && req.session.userId !== decoded.userId) {
        throw new UnauthenticatedError("Session user mismatch");
      }
      
      // Set session user ID if not set
      if (!req.session.userId) {
        req.session.userId = decoded.userId;
      }
    }
    
    next();
  } catch (error) {
    const isSecure = req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";
    
    res.clearCookie('token', {
      httpOnly: true,
      secure: isSecure,
      sameSite: isSecure ? 'none' : 'lax',
      partitioned: isSecure
    });
    
    if (req.session) {
      req.session.destroy((err) => {
        if (err) console.error('Session destruction error:', err);
      });
    }
    
    if (error.name === 'TokenExpiredError') {
      throw new UnauthenticatedError("Token has expired");
    } else if (error.name === 'JsonWebTokenError') {
      throw new UnauthenticatedError("Invalid token");
    } else {
      throw new UnauthenticatedError("Authentication failed");
    }
  }
};

export const requireAuthentication = authenticateUser;
export const requireRole = authorizePermissions;
export const requirePermission = requireModulePermissions;

export const requireCollegeScope = (resolveResource) =>
  requireScopedAccess(async (req) => {
    const res = typeof resolveResource === "function" ? await resolveResource(req) : resolveResource || {};
    return { collegeId: res.collegeId || req.params?.collegeId || req.body?.college_id || req.query?.college_id || null };
  });

export const requireUniversityScope = (resolveResource) =>
  requireScopedAccess(async (req) => {
    const res = typeof resolveResource === "function" ? await resolveResource(req) : resolveResource || {};
    return { universityId: res.universityId || req.params?.universityId || req.body?.university_id || req.query?.university_id || null };
  });

export const requireDepartmentScope = (resolveResource) =>
  requireScopedAccess(async (req) => {
    const res = typeof resolveResource === "function" ? await resolveResource(req) : resolveResource || {};
    return { departmentId: res.departmentId || req.params?.departmentId || req.body?.department_id || req.query?.department_id || null };
  });

export const requireAssignmentOwnership = (resolveResource) =>
  requireScopedAccess(async (req) => {
    const res = typeof resolveResource === "function" ? await resolveResource(req) : resolveResource || {};
    return {
      examId: res.examId || req.params?.examId || null,
      interviewId: res.interviewId || req.params?.interviewId || null,
      studentId: res.studentId || req.params?.studentId || null,
    };
  });

/**
 * Reusable subscription enforcement middleware.
 * - Exempts authorized management roles (default: Admin + preparation staff roles).
 * - Denies unauthorized non-Student roles instead of silently bypassing.
 * - Verifies active, non-expired Paid student subscription and optional plan feature flag.
 */
export const requireSubscriptionFeature = (
  requiredFeature = null,
  { exemptRoles = ["Admin", "Super Admin", "Academic & Training Coordinator", "College Admin", "TPO / Placement Officer", "Evaluator & Mentor"] } = {},
) => {
  const normalizedExempt = new Set(exemptRoles.map(normalizeRole).filter(Boolean));
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ msg: "authentication invalid" });
    }
    const canonicalUserRole = normalizeRole(req.user.canonicalRole || req.user.role);
    if (normalizedExempt.has(canonicalUserRole) || exemptRoles.includes(req.user.role)) {
      return next();
    }
    if (canonicalUserRole !== "Student") {
      return res.status(403).json({
        msg: "Unauthorized role for this subscription-protected resource.",
        error: "forbidden_role",
      });
    }
    try {
      const check = await getActiveStudentSubscription(req.user.userId, { requiredFeature });
      if (!check.active) {
        return res.status(403).json({
          msg:
            check.reason === "feature_restricted"
              ? "Your current subscription plan does not include this feature. Please upgrade."
              : "Access denied. Active subscription required to access this feature.",
          error: "payment_required",
          requiresSubscription: true,
          reason: check.reason,
        });
      }
      req.subscription = check.payment;
      return next();
    } catch (error) {
      return res.status(500).json({ error: error.message });
    }
  };
};

export const requireStudentSubscription = requireSubscriptionFeature("exam_preparation_enabled", {
  exemptRoles: [
    "Admin",
    "Super Admin",
    "Academic & Training Coordinator",
    "College Admin",
    "TPO / Placement Officer",
    "Evaluator & Mentor",
  ],
});
