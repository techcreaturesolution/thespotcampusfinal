import { StatusCodes } from "http-status-codes";
import tbl_student from "../student/student.model.js";
import tbl_company from "../company/company.model.js";
import tbl_college from "../college/college.model.js";
import tbl_university from "../university/university.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_admin from "./admin.model.js";
import tbl_user from "./user.model.js";
import tbl_company_recruiter from "../companyRecruiters/companyRecruiter.model.js";
import { comparePassword } from "../../utils/passwordUtils.js";
import { createJWT } from "../../utils/tokenUtils.js";
import { CANONICAL_ROLES, normalizeRole } from "../../rbac/roleRegistry.js";
import { extractUserPermissions, extractUserScope } from "../../rbac/rbac.service.js";
import {
  resolveUserInstituteId,
  resolveUserUniversityId,
} from "../../utils/instituteScope.js";
import { computeNeedsProfileSetup } from "./user.controller.js";

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    let user = null;
    let detectedRole = "";
    let userPassword = "";

    const isAccountInactive = (account, statusField) => {
      if (!account) return false;
      if (account.is_active === false) return true;
      const val = statusField ? account[statusField] : undefined;
      return val === false || ["Inactive", "Suspended", "Disabled", "Rejected"].includes(val);
    };

    // 0. Search in Admin
    user = await tbl_admin.findOne({ admin_email: email }).select("+admin_password");
    if (user) {
      if (isAccountInactive(user, "admin_status")) {
        return res.status(StatusCodes.UNAUTHORIZED).json({ msg: "Your account is inactive or suspended." });
      }
      detectedRole = "Admin";
      userPassword = user.admin_password;
    }

    // 1. Search in Student
    if (!user) {
      user = await tbl_student.findOne({ student_email: email })
        .select("+student_password")
        .populate("college_id university_id degree_id branch_id");
      if (user) {
        if (!user.isVerifiedByTPO) {
          return res
            .status(StatusCodes.UNAUTHORIZED)
            .json({ msg: "Your account is pending verification by your college TPO. Please contact your TPO." });
        }
        if (isAccountInactive(user, "student_status")) {
          return res.status(StatusCodes.UNAUTHORIZED).json({ msg: "Your account is inactive or suspended." });
        }
        detectedRole = "Student";
        userPassword = user.student_password;
      }
    }

    // 2. Search in Company
    if (!user) {
      user = await tbl_company.findOne({ company_email: email }).select("+company_password");
      if (user) {
        if (
          user.is_deleted === true ||
          isAccountInactive(user, "company_status") ||
          ["Inactive", "Suspended", "Archived"].includes(user.lifecycle_status)
        ) {
          return res
            .status(StatusCodes.UNAUTHORIZED)
            .json({ msg: "Your company account is inactive, suspended, or archived." });
        }
        if (user.company_verified !== "Approved") {
          const statusText = user.company_verified === "Rejected" ? "rejected" : "pending verification";
          return res
            .status(StatusCodes.UNAUTHORIZED)
            .json({ msg: `Your account is ${statusText} by the Admin. Please contact the administrator.` });
        }
        detectedRole = "Company";
        userPassword = user.company_password;
      }
    }

    // 3. Search in College
    if (!user) {
      user = await tbl_college.findOne({ college_email: email }).select("+college_password");
      if (user) {
        if (user.college_verified !== "Approved") {
          const statusText = user.college_verified === "Rejected" ? "rejected" : "pending verification";
          return res
            .status(StatusCodes.UNAUTHORIZED)
            .json({ msg: `Your account is ${statusText} by the Admin. Please contact the administrator.` });
        }
        detectedRole = "College";
        userPassword = user.college_password;
      }
    }

    // 4. Search in University
    if (!user) {
      user = await tbl_university.findOne({ university_email: email }).select("+university_password");
      if (user) {
        if (user.university_verified !== "Approved") {
          const statusText = user.university_verified === "Rejected" ? "rejected" : "pending verification";
          return res
            .status(StatusCodes.UNAUTHORIZED)
            .json({ msg: `Your account is ${statusText} by the Admin. Please contact the administrator.` });
        }
        detectedRole = "University";
        userPassword = user.university_password;
      }
    }

    // 5. Search in TPO
    if (!user) {
      user = await tbl_tpo.findOne({ tpo_email: email }).select("+tpo_password");
      if (user) {
        if (isAccountInactive(user, "tpo_status")) {
          return res.status(StatusCodes.UNAUTHORIZED).json({ msg: "Your account is inactive or suspended." });
        }
        detectedRole = "TPO";
        userPassword = user.tpo_password;
      }
    }

    let extraJwtPayload = {};
    let recruiterMemberships = [];

    // 6. Search in canonical platform user identity (Recruiters, Evaluators, Mentors, Coordinators)
    if (!user) {
      const normalizedEmail = String(email || "").trim().toLowerCase();
      user = await tbl_user.findOne({ normalized_email: normalizedEmail }).select("+password");
      if (user) {
        if (user.is_active === false || user.status !== "Active") {
          return res.status(StatusCodes.UNAUTHORIZED).json({ msg: "Your account is inactive or suspended." });
        }
        detectedRole = user.canonical_role || user.role || "Recruiter";
        userPassword = user.password;
      }
    }

    if (!user) {
      return res
        .status(StatusCodes.UNAUTHORIZED)
        .json({ msg: "Invalid credentials" });
    }

    const isMatch = await comparePassword(password, userPassword);
    if (!isMatch) {
      return res
        .status(StatusCodes.UNAUTHORIZED)
        .json({ msg: "Invalid credentials" });
    }

    const canonicalRole = normalizeRole(detectedRole) || detectedRole;
    const permissions = extractUserPermissions(user, detectedRole);
    const scope = extractUserScope(user, detectedRole);

    if (canonicalRole === CANONICAL_ROLES.RECRUITER_COMPANY_HR && detectedRole === "Recruiter") {
      const associations = await tbl_company_recruiter
        .find({ user_id: user._id, status: "ACTIVE", is_deleted: { $ne: true } })
        .populate("company_id", "company_name lifecycle_status company_verified is_deleted")
        .sort({ is_primary: -1, createdAt: 1 });

      recruiterMemberships = associations
        .filter(
          (a) =>
            a.company_id &&
            !a.company_id.is_deleted &&
            a.company_id.lifecycle_status === "Active" &&
            a.company_id.company_verified === "Approved",
        )
        .map((a) => ({
          association_id: a._id,
          company_id: a.company_id._id,
          company_name: a.company_id.company_name,
          recruiter_role: a.recruiter_role,
          permissions: a.permissions,
          is_primary: a.is_primary,
        }));

      if (recruiterMemberships.length > 0) {
        extraJwtPayload = {
          companyId: String(recruiterMemberships[0].company_id),
        };
      }
    }

    const instituteId = resolveUserInstituteId(user, canonicalRole, scope);
    const universityId = resolveUserUniversityId(user, canonicalRole, scope);
    const needsProfileSetup = computeNeedsProfileSetup(user, canonicalRole);

    const token = createJWT({
      userId: user._id,
      role: detectedRole,
      canonicalRole,
      permissions,
      scope,
      instituteId,
      universityId,
      ...extraJwtPayload,
    });
    const oneDay = 1000 * 60 * 60 * 24;

    const isSecure = req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";

    res.cookie("token", token, {
      httpOnly: true,
      expires: new Date(Date.now() + oneDay),
      secure: isSecure,
      sameSite: isSecure ? "none" : "lax",
      partitioned: isSecure,
    });

    res.status(StatusCodes.OK).json({
      msg: "Login successful",
      token,
      user,
      role: detectedRole,
      canonicalRole,
      permissions,
      scope,
      instituteId,
      universityId,
      needsProfileSetup,
      ...(recruiterMemberships.length > 0 ? { recruiterMemberships } : {}),
    });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const logout = (req, res) => {
  const isSecure = req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production";
  
  res.cookie("token", "logout", {
    httpOnly: true,
    expires: new Date(Date.now()),
    secure: isSecure,
    sameSite: isSecure ? "none" : "lax",
    partitioned: isSecure,
  });
  res.status(StatusCodes.OK).json({ msg: "User logged out" });
};

export const getCurrentUser = async (req, res) => {
  try {
    const { userId, role } = req.user;
    const canonicalRole = normalizeRole(req.user.canonicalRole || role) || role;
    let user;

    switch (canonicalRole) {
      case CANONICAL_ROLES.SUPER_ADMIN:
        user = await tbl_admin.findById(userId);
        break;
      case CANONICAL_ROLES.STUDENT:
        user = await tbl_student.findById(userId)
          .populate("college_id")
          .populate("university_id")
          .populate("degree_id")
          .populate("branch_id");
        break;
      case CANONICAL_ROLES.COLLEGE_ADMIN:
        user = await tbl_college.findById(userId).populate("college_university_id");
        break;
      case CANONICAL_ROLES.UNIVERSITY_ADMIN:
        user = await tbl_university.findById(userId);
        break;
      case CANONICAL_ROLES.TPO_PLACEMENT_OFFICER:
        user = await tbl_tpo.findById(userId)
          .populate({
            path: "tpo_college_id",
            populate: { path: "college_university_id" },
          })
          .populate("tpo_degree_id");
        break;
      case CANONICAL_ROLES.RECRUITER_COMPANY_HR: {
        if (role === "Company") {
          user = await tbl_company.findById(userId);
          break;
        }
        user = await tbl_user.findById(userId);
        if (user) {
          const memberships = await tbl_company_recruiter
            .find({ user_id: user._id, status: "ACTIVE", is_deleted: { $ne: true } })
            .populate("company_id", "company_name lifecycle_status company_verified is_deleted")
            .sort({ is_primary: -1, createdAt: 1 });
          const activeMemberships = memberships
            .filter(
              (m) =>
                m.company_id &&
                !m.company_id.is_deleted &&
                m.company_id.lifecycle_status === "Active" &&
                m.company_id.company_verified === "Approved",
            )
            .map((m) => ({
              association_id: m._id,
              company_id: m.company_id._id,
              company_name: m.company_id.company_name,
              recruiter_role: m.recruiter_role,
              permissions: m.permissions,
              is_primary: m.is_primary,
            }));
          const activeCompanyId =
            req.user.companyId &&
            activeMemberships.some((m) => String(m.company_id) === String(req.user.companyId))
              ? String(req.user.companyId)
              : activeMemberships[0]?.company_id
                ? String(activeMemberships[0].company_id)
                : null;
          const scope = extractUserScope(user);
          return res.status(StatusCodes.OK).json({
            user,
            role,
            canonicalRole,
            permissions: extractUserPermissions(user, role),
            scope,
            instituteId: resolveUserInstituteId(user, canonicalRole, scope),
            universityId: resolveUserUniversityId(user, canonicalRole, scope),
            needsProfileSetup: computeNeedsProfileSetup(user, canonicalRole),
            activeCompanyId,
            recruiterMemberships: activeMemberships,
          });
        }
        break;
      }
      case CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR:
      case CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR:
      case CANONICAL_ROLES.EVALUATOR_MENTOR:
        user = await tbl_user.findById(userId);
        break;
      default:
        return res
          .status(StatusCodes.BAD_REQUEST)
          .json({ msg: "Invalid role" });
    }

    if (!user) {
      return res
        .status(StatusCodes.NOT_FOUND)
        .json({ msg: "User not found" });
    }

    const permissions = extractUserPermissions(user, role);
    const scope = extractUserScope(user);
    res.status(StatusCodes.OK).json({
      user,
      role,
      canonicalRole,
      permissions,
      scope,
      instituteId: resolveUserInstituteId(user, canonicalRole, scope),
      universityId: resolveUserUniversityId(user, canonicalRole, scope),
      needsProfileSetup: computeNeedsProfileSetup(user, canonicalRole),
    });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};
