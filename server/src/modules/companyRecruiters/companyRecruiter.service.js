import crypto from "crypto";
import mongoose from "mongoose";
import tbl_company_recruiter from "./companyRecruiter.model.js";
import tbl_recruiter_invitation from "./recruiterInvitation.model.js";
import tbl_user, { normalizeUserEmail } from "../auth/user.model.js";
import tbl_company from "../company/company.model.js";
import tbl_company_contact from "../companyContacts/companyContact.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_admin from "../auth/admin.model.js";
import tbl_student from "../student/student.model.js";
import tbl_college from "../college/college.model.js";
import tbl_university from "../university/university.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { comparePassword, hashPassword } from "../../utils/passwordUtils.js";
import sendEmail from "../../utils/sendEmail.js";
import {
  resolveCompanyRecruitmentActor,
  sanitizePermissionsForRole,
} from "../../utils/recruiterUtils.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  PRIMARY_ELIGIBLE_RECRUITER_ROLES,
  RECRUITER_ERROR_CODES,
  RECRUITER_INVITATION_STATUS,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_ROLE_RANK,
  RECRUITER_ROLES,
  RECRUITER_STATUS,
} from "../../utils/constants.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const ALLOWED_RECRUITER_STATUS_TRANSITIONS = Object.freeze({
  [RECRUITER_STATUS.INVITED]: [RECRUITER_STATUS.ACTIVE, RECRUITER_STATUS.REMOVED],
  [RECRUITER_STATUS.ACTIVE]: [
    RECRUITER_STATUS.INACTIVE,
    RECRUITER_STATUS.SUSPENDED,
    RECRUITER_STATUS.REMOVED,
  ],
  [RECRUITER_STATUS.INACTIVE]: [
    RECRUITER_STATUS.ACTIVE,
    RECRUITER_STATUS.SUSPENDED,
    RECRUITER_STATUS.REMOVED,
  ],
  [RECRUITER_STATUS.SUSPENDED]: [
    RECRUITER_STATUS.ACTIVE,
    RECRUITER_STATUS.INACTIVE,
    RECRUITER_STATUS.REMOVED,
  ],
  [RECRUITER_STATUS.REMOVED]: [],
});

const PROTECTED_RECRUITER_FIELDS = new Set([
  "_id",
  "company_id",
  "companyId",
  "institute_id",
  "instituteId",
  "user_id",
  "userId",
  "user_model",
  "recruiter_role",
  "role",
  "permissions",
  "status",
  "is_primary",
  "isPrimary",
  "is_deleted",
  "invitation_id",
  "token",
  "token_hash",
  "joined_at",
  "activated_at",
  "deactivated_at",
  "suspended_at",
  "removed_at",
  "created_by_id",
  "createdBy",
  "updated_by_id",
  "updatedBy",
  "removed_by_id",
  "verified",
]);

const sanitizeText = (val, max = 140) => {
  if (typeof val !== "string") return "";
  return val.replace(/[<>]/g, "").trim().slice(0, max);
};

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const hashInviteToken = (rawToken) =>
  crypto.createHash("sha256").update(String(rawToken)).digest("hex");

export const toRecruiterDto = (assoc, userMap = new Map(), contactMap = new Map()) => {
  if (!assoc) return null;
  const obj = typeof assoc.toObject === "function" ? assoc.toObject() : { ...assoc };
  const userIdStr = obj.user_id?._id ? String(obj.user_id._id) : String(obj.user_id || "");
  const contactIdStr = obj.contact_id?._id
    ? String(obj.contact_id._id)
    : obj.contact_id
      ? String(obj.contact_id)
      : null;
  const userObj =
    (obj.user_id && typeof obj.user_id === "object" && obj.user_id.email ? obj.user_id : null) ||
    userMap.get(userIdStr) ||
    null;
  const contactObj =
    (obj.contact_id && typeof obj.contact_id === "object" && obj.contact_id.email
      ? obj.contact_id
      : null) ||
    (contactIdStr ? contactMap.get(contactIdStr) : null) ||
    null;

  return {
    id: obj._id,
    _id: obj._id,
    company_id: obj.company_id?._id ? obj.company_id._id : obj.company_id,
    company_name: obj.company_id?.company_name || undefined,
    user_id: userIdStr || null,
    user_model: obj.user_model || "tbl_user",
    contact_id: contactIdStr,
    institute_id: obj.institute_id || null,
    recruiter_role: obj.recruiter_role || "RECRUITER",
    permissions: Array.isArray(obj.permissions) ? obj.permissions : [],
    designation: obj.designation || "",
    department: obj.department || "",
    status: obj.status || RECRUITER_STATUS.ACTIVE,
    is_primary: Boolean(obj.is_primary),
    invitation_id: obj.invitation_id || null,
    joined_at: obj.joined_at || obj.createdAt || null,
    activated_at: obj.activated_at || null,
    deactivated_at: obj.deactivated_at || null,
    suspended_at: obj.suspended_at || null,
    removed_at: obj.removed_at || null,
    is_deleted: Boolean(obj.is_deleted),
    user: userObj
      ? {
          id: userObj._id || userIdStr,
          full_name: userObj.full_name || userObj.company_name || "",
          email: userObj.email || userObj.company_email || "",
          phone: userObj.phone || userObj.company_contact || "",
          status: userObj.status || (userObj.is_active === false ? "Inactive" : "Active"),
        }
      : null,
    contact: contactObj
      ? {
          id: contactObj._id || contactIdStr,
          display_name: contactObj.display_name || "",
          email: contactObj.email || "",
          phone: contactObj.phone || "",
          contact_type: contactObj.contact_type || "",
        }
      : null,
    createdAt: obj.createdAt || null,
    updatedAt: obj.updatedAt || null,
  };
};

export const toInvitationDto = (inv) => {
  if (!inv) return null;
  const obj = typeof inv.toObject === "function" ? inv.toObject() : { ...inv };
  const now = Date.now();
  const effectiveStatus =
    obj.status === RECRUITER_INVITATION_STATUS.PENDING &&
    obj.expires_at &&
    new Date(obj.expires_at).getTime() <= now
      ? RECRUITER_INVITATION_STATUS.EXPIRED
      : obj.status;

  return {
    id: obj._id,
    _id: obj._id,
    company_id: obj.company_id?._id ? obj.company_id._id : obj.company_id,
    institute_id: obj.institute_id || null,
    contact_id: obj.contact_id || null,
    email: obj.email || "",
    invitee_name: obj.invitee_name || "",
    designation: obj.designation || "",
    department: obj.department || "",
    recruiter_role: obj.recruiter_role || "RECRUITER",
    permissions: Array.isArray(obj.permissions) ? obj.permissions : [],
    status: effectiveStatus,
    expires_at: obj.expires_at || null,
    resend_count: Number(obj.resend_count || 0),
    last_sent_at: obj.last_sent_at || obj.createdAt || null,
    invited_by_id: obj.invited_by_id || null,
    accepted_at: obj.accepted_at || null,
    revoked_at: obj.revoked_at || null,
    createdAt: obj.createdAt || null,
  };
};

export const createCompanyRecruiterService = (deps = {}) => {
  const CompanyRecruiter = deps.CompanyRecruiter || tbl_company_recruiter;
  const RecruiterInvitation = deps.RecruiterInvitation || tbl_recruiter_invitation;
  const User = deps.User || tbl_user;
  const Company = deps.Company || tbl_company;
  const CompanyContact = deps.CompanyContact || tbl_company_contact;
  const Tpo = deps.Tpo || tbl_tpo;
  const Admin = deps.Admin || tbl_admin;
  const Student = deps.Student || tbl_student;
  const College = deps.College || tbl_college;
  const University = deps.University || tbl_university;
  const AuditLog = deps.AuditLog || tbl_audit_log;
  const emailSender = deps.sendEmail || sendEmail;
  const resolveActorInstitute = deps.resolveActorInstitute;

  const assertValidId = (id, label = "ID") => {
    if (!id || !mongoose.isValidObjectId(id)) {
      throw new BadRequestError(`Invalid ${label} format`, RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
    }
  };

  const assertNoProtectedKeys = (payload, extraAllowedKeys = []) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new BadRequestError("Request body must be a JSON object", RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
    }
    const allowed = new Set(extraAllowedKeys);
    for (const key of Object.keys(payload)) {
      if (key.startsWith("$")) {
        throw new UnauthorizedError("Invalid payload operator", RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED);
      }
      if (!allowed.has(key) && PROTECTED_RECRUITER_FIELDS.has(key)) {
        throw new UnauthorizedError(
          `Field '${key}' cannot be supplied or modified directly`,
          RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
        );
      }
    }
  };

  const getActorInstituteId = async (actor) => {
    if (typeof resolveActorInstitute === "function") return resolveActorInstitute(actor);
    if (!actor || !actor.role) return null;
    if (actor.role === "College" || actor.role === "University") return String(actor.userId || "");
    if (actor.role === "TPO") {
      const tpo = await Tpo.findById(actor.userId).lean();
      return tpo?.tpo_college_id ? String(tpo.tpo_college_id) : null;
    }
    return null;
  };

  const resolveActorAccess = async (actor, companyId, { mode = "read", permission = null } = {}) => {
    assertValidId(companyId, "companyId");
    if (!actor || !actor.role) {
      throw new UnauthorizedError("Authentication required", RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED);
    }

    if (["College", "TPO", "University"].includes(actor.role)) {
      if (mode === "write") {
        throw new UnauthorizedError(
          "Institutional accounts have read-only access to company recruiters",
          RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
        );
      }
      const company = await Company.findById(companyId).lean();
      if (
        !company ||
        company.is_deleted ||
        company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE ||
        company.company_verified !== COMPANY_VERIFICATION_STATUS.APPROVED
      ) {
        throw new NotFoundError("Company not found", RECRUITER_ERROR_CODES.COMPANY_NOT_FOUND);
      }
      const actorInstituteId = await getActorInstituteId(actor);
      return {
        isAdmin: false,
        isInstitutional: true,
        actorInstituteId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        effectiveCompanyId: String(company._id),
        company,
        actorRank: 0,
        permissions: [],
      };
    }

    if (["Admin", "Company", "Recruiter"].includes(actor.role)) {
      const ctx = await resolveCompanyRecruitmentActor(actor, {
        requestedCompanyId: companyId,
        requiredPermission:
          permission ||
          (mode === "write"
            ? RECRUITER_PERMISSIONS.MANAGE_RECRUITERS
            : RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT),
        mode,
        deps: { Company, User, CompanyRecruiter },
      });

      if (
        !ctx.isAdmin &&
        mode === "write" &&
        ctx.company &&
        ctx.company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE
      ) {
        throw new BadRequestError(
          `Cannot modify recruiters while company is '${ctx.company.lifecycle_status}'`,
          RECRUITER_ERROR_CODES.INVALID_STATUS_TRANSITION,
        );
      }

      return { ...ctx, isInstitutional: false, actorInstituteId: ctx.instituteId || null };
    }

    throw new UnauthorizedError(
      "Unauthorized role for recruiter management",
      RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
    );
  };

  const assertRoleCeiling = (ctx, targetRole, requestedPermissions = null) => {
    if (!RECRUITER_ROLES.includes(targetRole)) {
      throw new BadRequestError(
        `recruiter_role must be one of: ${RECRUITER_ROLES.join(", ")}`,
        RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA,
      );
    }
    const targetRank = RECRUITER_ROLE_RANK[targetRole] ?? 0;
    if (!ctx.isAdmin && targetRank > ctx.actorRank) {
      throw new UnauthorizedError(
        `Cannot assign role '${targetRole}' exceeding your own authority`,
        RECRUITER_ERROR_CODES.PRIVILEGE_ESCALATION_DENIED,
      );
    }
    return sanitizePermissionsForRole(
      targetRole,
      requestedPermissions,
      ctx.isAdmin ? null : ctx.permissions,
    );
  };

  const runWithOptionalTransaction = async (workFn) => {
    if (typeof mongoose.startSession === "function" && mongoose.connection?.readyState === 1) {
      const session = await mongoose.startSession();
      try {
        session.startTransaction();
        const result = await workFn({ session });
        await session.commitTransaction();
        return result;
      } catch (err) {
        await session.abortTransaction().catch(() => {});
        const msg = String(err?.message || "");
        if (!msg.includes("replica set") && !msg.includes("mongos")) {
          throw err;
        }
      } finally {
        await session.endSession().catch(() => {});
      }
    }
    return workFn({});
  };

  const resolveValidatedContact = async (companyId, contactId) => {
    if (!contactId) return null;
    assertValidId(contactId, "contact_id");
    const contact = await CompanyContact.findById(contactId);
    if (!contact || contact.is_deleted || String(contact.company_id) !== String(companyId)) {
      throw new BadRequestError(
        "contact_id must reference an active contact belonging to the same company",
        RECRUITER_ERROR_CODES.CONTACT_NOT_FOUND,
      );
    }
    return contact;
  };

  const linkContactToUserIfNeeded = async (contact, userId, actor, companyId, reqMeta) => {
    if (!contact || !userId) return;
    if (contact.user_id && String(contact.user_id) !== String(userId)) {
      throw new BadRequestError(
        "Selected company contact is already linked to another user account",
        RECRUITER_ERROR_CODES.RECRUITER_ALREADY_EXISTS,
      );
    }
    if (!contact.user_id) {
      await CompanyContact.findByIdAndUpdate(contact._id, {
        $set: { user_id: userId, updated_by_id: actor.userId },
      });
      await recordAuditLog(
        {
          actorId: actor.userId,
          actorRole: actor.role,
          targetUserId: userId,
          targetModel: "tbl_company_contact",
          targetId: contact._id,
          action: "CONTACT_LINKED_TO_USER",
          changedFields: ["user_id"],
          newValues: { user_id: userId, company_id: companyId },
          ipAddress: reqMeta.ip || "",
          userAgent: reqMeta.userAgent || "",
        },
        AuditLog,
      );
    }
  };

  const hydrateRecruiters = async (rows) => {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const userIds = [];
    const companyOwnerIds = [];
    const contactIds = [];
    for (const r of rows) {
      if (r.user_model === "tbl_company") companyOwnerIds.push(r.user_id);
      else if (r.user_id) userIds.push(r.user_id);
      if (r.contact_id) contactIds.push(r.contact_id);
    }

    const [users, ownerCompanies, contacts] = await Promise.all([
      userIds.length > 0 ? User.find({ _id: { $in: userIds } }).lean() : [],
      companyOwnerIds.length > 0 ? Company.find({ _id: { $in: companyOwnerIds } }).lean() : [],
      contactIds.length > 0 ? CompanyContact.find({ _id: { $in: contactIds } }).lean() : [],
    ]);

    const userMap = new Map();
    for (const u of users) userMap.set(String(u._id), u);
    for (const c of ownerCompanies) {
      userMap.set(String(c._id), {
        _id: c._id,
        full_name: `${c.company_name} (Owner)`,
        email: c.company_email,
        phone: c.company_contact || "",
        status: c.lifecycle_status || "Active",
      });
    }
    const contactMap = new Map(contacts.map((c) => [String(c._id), c]));
    return rows.map((r) => toRecruiterDto(r, userMap, contactMap));
  };

  const assertNotLastActiveAdmin = async (companyId, targetAssociation, actionLabel = "modify") => {
    if (
      targetAssociation.recruiter_role === "COMPANY_ADMIN" &&
      targetAssociation.status === RECRUITER_STATUS.ACTIVE
    ) {
      const otherAdmins = await CompanyRecruiter.countDocuments({
        company_id: companyId,
        _id: { $ne: targetAssociation._id },
        recruiter_role: "COMPANY_ADMIN",
        status: RECRUITER_STATUS.ACTIVE,
        is_deleted: { $ne: true },
      });
      if (otherAdmins === 0) {
        throw new BadRequestError(
          `Cannot ${actionLabel} the last active Company Admin without assigning another admin first`,
          RECRUITER_ERROR_CODES.PRIMARY_RECRUITER_CONFLICT,
        );
      }
    }
  };

  const assertNonRecruiterRoleCollision = async (normEmail) => {
    const escaped = escapeRegex(normEmail);
    const rx = new RegExp(`^${escaped}$`, "i");
    const [a, s, c, u, t] = await Promise.all([
      Admin.findOne({ admin_email: rx }).lean(),
      Student.findOne({ student_email: rx }).lean(),
      College.findOne({ college_email: rx }).lean(),
      University.findOne({ university_email: rx }).lean(),
      Tpo.findOne({ tpo_email: rx }).lean(),
    ]);
    if (a || s || c || u || t) {
      throw new BadRequestError(
        "This email belongs to a non-recruiter platform account (Admin/Student/Institute/TPO)",
        RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA,
      );
    }
  };

  const getRecruiterMeta = () => ({
    roles: RECRUITER_ROLES,
    role_ranks: RECRUITER_ROLE_RANK,
    role_default_permissions: RECRUITER_ROLE_DEFAULT_PERMISSIONS,
    permissions: Object.values(RECRUITER_PERMISSIONS),
    statuses: Object.values(RECRUITER_STATUS),
    invitation_statuses: Object.values(RECRUITER_INVITATION_STATUS),
  });

  const listMyCompanyMemberships = async (actor) => {
    if (!actor || !actor.role) {
      throw new UnauthorizedError("Authentication required", RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED);
    }
    if (actor.role === "Company") {
      const company = await Company.findById(actor.userId).lean();
      if (!company || company.is_deleted) return { memberships: [] };
      return {
        memberships: [
          {
            company_id: company._id,
            company_name: company.company_name,
            recruiter_role: "COMPANY_ADMIN",
            permissions: RECRUITER_ROLE_DEFAULT_PERMISSIONS.COMPANY_ADMIN,
            is_primary: true,
          },
        ],
      };
    }
    if (actor.role !== "Recruiter") {
      return { memberships: [] };
    }
    const rows = await CompanyRecruiter.find({
      user_id: actor.userId,
      status: RECRUITER_STATUS.ACTIVE,
      is_deleted: { $ne: true },
    })
      .populate("company_id", "company_name lifecycle_status company_verified is_deleted")
      .sort({ is_primary: -1, createdAt: 1 })
      .lean();

    const memberships = rows
      .filter(
        (m) =>
          m.company_id &&
          !m.company_id.is_deleted &&
          m.company_id.lifecycle_status === COMPANY_MASTER_STATUS.ACTIVE &&
          m.company_id.company_verified === COMPANY_VERIFICATION_STATUS.APPROVED,
      )
      .map((m) => ({
        association_id: m._id,
        company_id: m.company_id._id,
        company_name: m.company_id.company_name,
        recruiter_role: m.recruiter_role,
        permissions: m.permissions,
        is_primary: Boolean(m.is_primary),
      }));
    return { memberships };
  };

  const addRecruiter = async (actor, companyId, payload = {}, reqMeta = {}) => {
    const ctx = await resolveActorAccess(actor, companyId, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
    });

    assertNoProtectedKeys(payload, [
      "user_id",
      "email",
      "contact_id",
      "recruiter_role",
      "permissions",
      "designation",
      "department",
      "is_primary",
    ]);

    const roleToAssign = payload.recruiter_role || "RECRUITER";
    const resolvedPermissions = assertRoleCeiling(ctx, roleToAssign, payload.permissions);

    let targetUser = null;
    let userModel = "tbl_user";

    if (payload.user_id) {
      assertValidId(payload.user_id, "user_id");
      targetUser = await User.findById(payload.user_id).lean();
      if (!targetUser) {
        const compOwner = await Company.findById(payload.user_id).lean();
        if (compOwner && String(compOwner._id) === String(ctx.company._id)) {
          targetUser = compOwner;
          userModel = "tbl_company";
        }
      }
      if (!targetUser) {
        throw new NotFoundError("Target platform user not found", RECRUITER_ERROR_CODES.USER_NOT_FOUND);
      }
    } else if (payload.email) {
      const normEmail = normalizeUserEmail(payload.email);
      if (!EMAIL_REGEX.test(normEmail)) {
        throw new BadRequestError("Valid email address is required", RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
      }
      targetUser = await User.findOne({ normalized_email: normEmail }).lean();
      if (!targetUser && normEmail === normalizeUserEmail(ctx.company.company_email || "")) {
        targetUser = ctx.company;
        userModel = "tbl_company";
      }
      if (!targetUser) {
        throw new BadRequestError(
          "No existing platform user found for this email. Send a recruiter invitation instead.",
          RECRUITER_ERROR_CODES.USER_NOT_FOUND,
        );
      }
    } else {
      throw new BadRequestError(
        "Either existing user_id or email is required to link a recruiter",
        RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA,
      );
    }

    if (userModel === "tbl_user" && (targetUser.is_active === false || targetUser.status !== "Active")) {
      throw new BadRequestError(
        "Target user account is inactive or suspended",
        RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA,
      );
    }

    const dup = await CompanyRecruiter.findOne({
      company_id: ctx.company._id,
      user_id: targetUser._id,
      is_deleted: { $ne: true },
    }).lean();
    if (dup) {
      throw new BadRequestError(
        "This user is already associated with this company",
        RECRUITER_ERROR_CODES.RECRUITER_ALREADY_EXISTS,
      );
    }

    const contact = await resolveValidatedContact(ctx.company._id, payload.contact_id);
    if (contact) {
      await linkContactToUserIfNeeded(contact, targetUser._id, actor, ctx.company._id, reqMeta);
    }

    const isRolePrimaryEligible = PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes(roleToAssign);
    if (payload.is_primary === true && !isRolePrimaryEligible) {
      throw new BadRequestError(
        `Role '${roleToAssign}' is not eligible for primary recruiter designation`,
        RECRUITER_ERROR_CODES.RECRUITER_NOT_ELIGIBLE,
      );
    }

    const activeCount = await CompanyRecruiter.countDocuments({
      company_id: ctx.company._id,
      status: RECRUITER_STATUS.ACTIVE,
      is_deleted: { $ne: true },
    });
    const wantPrimary = payload.is_primary === true || (activeCount === 0 && isRolePrimaryEligible);

    const createDoc = {
      company_id: ctx.company._id,
      user_id: targetUser._id,
      user_model: userModel,
      contact_id: contact ? contact._id : null,
      institute_id: ctx.instituteId || null,
      recruiter_role: roleToAssign,
      permissions: resolvedPermissions,
      designation: sanitizeText(payload.designation || "", 100),
      department: sanitizeText(payload.department || "", 100),
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: wantPrimary,
      joined_at: new Date(),
      activated_at: new Date(),
      is_deleted: false,
      created_by_id: actor.userId,
      updated_by_id: actor.userId,
    };

    let created;
    try {
      created = await runWithOptionalTransaction(async (sessionOpt) => {
        if (wantPrimary) {
          await CompanyRecruiter.updateMany(
            { company_id: ctx.company._id, is_primary: true, is_deleted: { $ne: true } },
            { $set: { is_primary: false, updated_by_id: actor.userId } },
            sessionOpt,
          );
        }
        const docs = sessionOpt.session
          ? await CompanyRecruiter.create([createDoc], sessionOpt)
          : [await CompanyRecruiter.create(createDoc)];
        return docs[0];
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new BadRequestError(
          "Duplicate recruiter association or concurrent primary recruiter conflict",
          RECRUITER_ERROR_CODES.RECRUITER_ALREADY_EXISTS,
        );
      }
      throw err;
    }

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: targetUser._id,
        targetModel: "tbl_company_recruiter",
        targetId: created._id,
        action: "RECRUITER_CREATED",
        changedFields: ["user_id", "recruiter_role", "permissions", "is_primary"],
        newValues: {
          company_id: ctx.company._id,
          recruiter_role: created.recruiter_role,
          is_primary: created.is_primary,
        },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    const [dto] = await hydrateRecruiters([created]);
    return { recruiter: dto };
  };

  const listRecruitersForCompany = async (actor, companyId, query = {}) => {
    const ctx = await resolveActorAccess(actor, companyId, { mode: "read" });

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const filter = { company_id: ctx.company._id };

    const canSeeRemoved = ctx.isAdmin || ctx.recruiterRole === "COMPANY_ADMIN";
    if (canSeeRemoved && query.include_removed === "true") {
      // include removed
    } else if (canSeeRemoved && query.status === RECRUITER_STATUS.REMOVED) {
      filter.status = RECRUITER_STATUS.REMOVED;
    } else {
      filter.is_deleted = { $ne: true };
    }

    if (ctx.isInstitutional) {
      filter.status = RECRUITER_STATUS.ACTIVE;
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { institute_id: null },
          ...(ctx.actorInstituteId ? [{ institute_id: ctx.actorInstituteId }] : []),
        ],
      });
    } else if (query.status && Object.values(RECRUITER_STATUS).includes(query.status)) {
      filter.status = query.status;
    }

    if (query.recruiter_role && RECRUITER_ROLES.includes(query.recruiter_role)) {
      filter.recruiter_role = query.recruiter_role;
    }
    if (query.is_primary === "true" || query.is_primary === "false") {
      filter.is_primary = query.is_primary === "true";
    }

    const searchStr = String(query.search || "").trim();
    if (searchStr) {
      const rx = new RegExp(escapeRegex(searchStr), "i");
      const matchingUsers = await User.find({
        $or: [{ full_name: rx }, { email: rx }, { normalized_email: rx }],
      })
        .select("_id")
        .lean();
      const matchedUserIds = matchingUsers.map((u) => u._id);
      if (
        rx.test(ctx.company.company_name || "") ||
        rx.test(ctx.company.company_email || "")
      ) {
        matchedUserIds.push(ctx.company._id);
      }

      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { designation: rx },
          { department: rx },
          { recruiter_role: rx },
          ...(matchedUserIds.length > 0 ? [{ user_id: { $in: matchedUserIds } }] : []),
        ],
      });
    }

    const sortMap = {
      primary_first: { is_primary: -1, createdAt: -1 },
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      "a-z": { recruiter_role: 1, createdAt: -1 },
      "z-a": { recruiter_role: -1, createdAt: -1 },
    };
    const sortSpec = sortMap[query.sort] || { is_primary: -1, createdAt: -1 };

    const [rows, total] = await Promise.all([
      CompanyRecruiter.find(filter)
        .sort(sortSpec)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      CompanyRecruiter.countDocuments(filter),
    ]);

    const recruiters = await hydrateRecruiters(rows);

    return {
      company: {
        id: ctx.company._id,
        company_name: ctx.company.company_name,
        lifecycle_status: ctx.company.lifecycle_status,
      },
      recruiters,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit) || 1,
      },
    };
  };

  const getRecruiterById = async (actor, recruiterId) => {
    assertValidId(recruiterId, "recruiterId");
    const assoc = await CompanyRecruiter.findById(recruiterId).lean();
    if (!assoc) {
      throw new NotFoundError("Recruiter association not found", RECRUITER_ERROR_CODES.RECRUITER_NOT_FOUND);
    }

    const ctx = await resolveActorAccess(actor, assoc.company_id, { mode: "read" });
    if (assoc.is_deleted && !ctx.isAdmin && ctx.recruiterRole !== "COMPANY_ADMIN") {
      throw new NotFoundError("Recruiter association not found", RECRUITER_ERROR_CODES.RECRUITER_NOT_FOUND);
    }
    if (ctx.isInstitutional) {
      if (assoc.status !== RECRUITER_STATUS.ACTIVE) {
        throw new NotFoundError("Recruiter association not found", RECRUITER_ERROR_CODES.RECRUITER_NOT_FOUND);
      }
      if (
        assoc.institute_id &&
        ctx.actorInstituteId &&
        String(assoc.institute_id) !== String(ctx.actorInstituteId)
      ) {
        throw new UnauthorizedError("Cross-institute access denied", RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED);
      }
    }

    const [dto] = await hydrateRecruiters([assoc]);
    return { recruiter: dto };
  };

  const updateRecruiter = async (actor, recruiterId, payload = {}, reqMeta = {}) => {
    assertValidId(recruiterId, "recruiterId");
    const existing = await CompanyRecruiter.findById(recruiterId);
    if (!existing || existing.is_deleted || existing.status === RECRUITER_STATUS.REMOVED) {
      throw new NotFoundError("Recruiter association not found", RECRUITER_ERROR_CODES.RECRUITER_NOT_FOUND);
    }

    const ctx = await resolveActorAccess(actor, existing.company_id, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
    });

    assertNoProtectedKeys(payload, ["designation", "department", "contact_id"]);

    const updates = { updated_by_id: actor.userId };
    if (payload.designation !== undefined) {
      updates.designation = sanitizeText(payload.designation, 100);
    }
    if (payload.department !== undefined) {
      updates.department = sanitizeText(payload.department, 100);
    }
    if (payload.contact_id !== undefined) {
      if (payload.contact_id === null || payload.contact_id === "") {
        updates.contact_id = null;
      } else {
        const contact = await resolveValidatedContact(existing.company_id, payload.contact_id);
        await linkContactToUserIfNeeded(contact, existing.user_id, actor, existing.company_id, reqMeta);
        updates.contact_id = contact._id;
      }
    }

    const updated = await CompanyRecruiter.findByIdAndUpdate(
      existing._id,
      { $set: updates },
      { new: true, runValidators: true },
    );

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: existing.user_id,
        targetModel: "tbl_company_recruiter",
        targetId: updated._id,
        companyId: existing.company_id,
        instituteId: updated.institute_id || null,
        action: "RECRUITER_UPDATED",
        changedFields: Object.keys(updates).filter((k) => k !== "updated_by_id"),
        previousValues: { designation: existing.designation, department: existing.department },
        newValues: { company_id: existing.company_id, designation: updated.designation, department: updated.department },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    const [dto] = await hydrateRecruiters([updated]);
    return { recruiter: dto };
  };

  const changeRecruiterRole = async (actor, recruiterId, payload = {}, reqMeta = {}) => {
    assertValidId(recruiterId, "recruiterId");
    const target = await CompanyRecruiter.findById(recruiterId);
    if (!target || target.is_deleted || target.status === RECRUITER_STATUS.REMOVED) {
      throw new NotFoundError("Recruiter association not found", RECRUITER_ERROR_CODES.RECRUITER_NOT_FOUND);
    }

    const ctx = await resolveActorAccess(actor, target.company_id, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
    });

    if (!ctx.isAdmin && String(target.user_id) === String(actor.userId) && payload.recruiter_role && payload.recruiter_role !== target.recruiter_role) {
      if (RECRUITER_ROLE_RANK[payload.recruiter_role] > RECRUITER_ROLE_RANK[target.recruiter_role]) {
        throw new UnauthorizedError(
          "Recruiters cannot promote their own role",
          RECRUITER_ERROR_CODES.PRIVILEGE_ESCALATION_DENIED,
        );
      }
    }

    if (!ctx.isAdmin && RECRUITER_ROLE_RANK[target.recruiter_role] > ctx.actorRank) {
      throw new UnauthorizedError(
        "Cannot modify a recruiter with higher authority than your own",
        RECRUITER_ERROR_CODES.PRIVILEGE_ESCALATION_DENIED,
      );
    }

    const nextRole = payload.recruiter_role || target.recruiter_role;
    const nextPermissions = assertRoleCeiling(ctx, nextRole, payload.permissions);

    if (target.recruiter_role === "COMPANY_ADMIN" && nextRole !== "COMPANY_ADMIN") {
      await assertNotLastActiveAdmin(target.company_id, target, "demote");
    }

    if (target.is_primary && !PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes(nextRole)) {
      throw new BadRequestError(
        `Cannot assign role '${nextRole}' to the primary recruiter; assign a new primary recruiter first`,
        RECRUITER_ERROR_CODES.RECRUITER_NOT_ELIGIBLE,
      );
    }

    const updated = await CompanyRecruiter.findByIdAndUpdate(
      target._id,
      {
        $set: {
          recruiter_role: nextRole,
          permissions: nextPermissions,
          updated_by_id: actor.userId,
        },
      },
      { new: true, runValidators: true },
    );

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: target.user_id,
        targetModel: "tbl_company_recruiter",
        targetId: target._id,
        companyId: target.company_id,
        instituteId: updated.institute_id || null,
        action: "RECRUITER_ROLE_CHANGED",
        changedFields: ["recruiter_role", "permissions"],
        previousValues: { recruiter_role: target.recruiter_role, permissions: target.permissions },
        newValues: { company_id: target.company_id, recruiter_role: nextRole, permissions: nextPermissions },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    const [dto] = await hydrateRecruiters([updated]);
    return { recruiter: dto };
  };

  const assertTargetPrimaryEligibility = async (target, companyId) => {
    if (!target || target.is_deleted || target.status === RECRUITER_STATUS.REMOVED) {
      throw new NotFoundError("Recruiter association not found", RECRUITER_ERROR_CODES.RECRUITER_NOT_FOUND);
    }
    if (companyId && String(target.company_id) !== String(companyId)) {
      throw new UnauthorizedError(
        "Recruiter does not belong to the target company",
        RECRUITER_ERROR_CODES.RECRUITER_NOT_IN_COMPANY,
      );
    }
    if (target.status !== RECRUITER_STATUS.ACTIVE) {
      throw new BadRequestError(
        `Only ACTIVE recruiters can become primary (current status: ${target.status})`,
        RECRUITER_ERROR_CODES.RECRUITER_NOT_ACTIVE,
      );
    }
    if (!PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes(target.recruiter_role)) {
      throw new BadRequestError(
        `Role '${target.recruiter_role}' is not eligible for primary recruiter designation`,
        RECRUITER_ERROR_CODES.RECRUITER_NOT_ELIGIBLE,
      );
    }
    if (target.user_model === "tbl_company") {
      const ownerCompany = await Company.findById(target.user_id).lean();
      if (!ownerCompany || ownerCompany.is_deleted || ownerCompany.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE) {
        throw new BadRequestError(
          "Company owner account is inactive",
          RECRUITER_ERROR_CODES.RECRUITER_NOT_ELIGIBLE,
        );
      }
    } else {
      const userAccount = await User.findById(target.user_id).lean();
      if (!userAccount || userAccount.is_active === false || userAccount.status !== "Active") {
        throw new BadRequestError(
          "Underlying recruiter user account is inactive or suspended",
          RECRUITER_ERROR_CODES.RECRUITER_NOT_ELIGIBLE,
        );
      }
    }
  };

  const getPrimaryRecruiter = async (actor, companyId) => {
    const ctx = await resolveActorAccess(actor, companyId, { mode: "read" });
    const filter = {
      company_id: ctx.company._id,
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: true,
      is_deleted: { $ne: true },
    };

    const primaryDoc = await CompanyRecruiter.findOne(filter).lean();
    if (!primaryDoc) {
      return {
        company: { id: ctx.company._id, company_name: ctx.company.company_name },
        has_primary: false,
        recruiter: null,
      };
    }

    if (
      ctx.isInstitutional &&
      primaryDoc.institute_id &&
      ctx.actorInstituteId &&
      String(primaryDoc.institute_id) !== String(ctx.actorInstituteId)
    ) {
      return {
        company: { id: ctx.company._id, company_name: ctx.company.company_name },
        has_primary: false,
        recruiter: null,
      };
    }

    const [dto] = await hydrateRecruiters([primaryDoc]);
    return {
      company: { id: ctx.company._id, company_name: ctx.company.company_name },
      has_primary: true,
      recruiter: dto,
    };
  };

  const setPrimaryRecruiter = async (
    actor,
    recruiterId,
    { expectedCompanyId = null, reason = "" } = {},
    reqMeta = {},
  ) => {
    assertValidId(recruiterId, "recruiterId");
    if (expectedCompanyId !== null) {
      assertValidId(expectedCompanyId, "companyId");
    }

    const target = await CompanyRecruiter.findById(recruiterId);
    if (!target || target.is_deleted || target.status === RECRUITER_STATUS.REMOVED) {
      throw new NotFoundError("Recruiter association not found", RECRUITER_ERROR_CODES.RECRUITER_NOT_FOUND);
    }

    if (expectedCompanyId && String(target.company_id) !== String(expectedCompanyId)) {
      throw new UnauthorizedError(
        "Recruiter does not belong to the specified company",
        RECRUITER_ERROR_CODES.RECRUITER_NOT_IN_COMPANY,
      );
    }

    const ctx = await resolveActorAccess(actor, target.company_id, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_PRIMARY_RECRUITER,
    });

    await assertTargetPrimaryEligibility(target, ctx.company._id);

    // Idempotent no-op: already active primary recruiter -> no duplicate audit write
    if (target.is_primary) {
      const [dto] = await hydrateRecruiters([target]);
      return { changed: false, recruiter: dto };
    }

    const prevPrimary = await CompanyRecruiter.findOne({
      company_id: ctx.company._id,
      is_primary: true,
      is_deleted: { $ne: true },
    }).lean();

    const cleanReason = sanitizeText(reason || "", 240);
    let updated = null;
    let attempt = 0;
    while (attempt < 2) {
      attempt += 1;
      try {
        updated = await runWithOptionalTransaction(async (sessionOpt) => {
          await CompanyRecruiter.updateMany(
            {
              company_id: ctx.company._id,
              _id: { $ne: target._id },
              is_primary: true,
              is_deleted: { $ne: true },
            },
            { $set: { is_primary: false, updated_by_id: actor.userId } },
            sessionOpt,
          );
          return CompanyRecruiter.findByIdAndUpdate(
            target._id,
            { $set: { is_primary: true, updated_by_id: actor.userId } },
            { new: true, ...sessionOpt },
          );
        });
        if (!updated || updated.status !== RECRUITER_STATUS.ACTIVE || updated.is_deleted) {
          throw new BadRequestError(
            "Recruiter became inactive during primary assignment",
            RECRUITER_ERROR_CODES.INVALID_PRIMARY_RECRUITER_STATE,
          );
        }
        break;
      } catch (err) {
        if (err?.code === 11000 && attempt < 2) {
          continue;
        }
        if (err?.code === 11000) {
          throw new BadRequestError(
            "Concurrent primary recruiter modification conflict; please retry",
            RECRUITER_ERROR_CODES.PRIMARY_RECRUITER_CONFLICT,
          );
        }
        throw err;
      }
    }

    const auditAction = prevPrimary ? "PRIMARY_RECRUITER_CHANGED" : "PRIMARY_RECRUITER_ASSIGNED";
    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: target.user_id,
        targetModel: "tbl_company_recruiter",
        targetId: updated._id,
        action: auditAction,
        changedFields: ["is_primary"],
        previousValues: { previous_primary_id: prevPrimary?._id || null },
        newValues: {
          new_primary_id: updated._id,
          company_id: ctx.company._id,
          ...(cleanReason ? { reason: cleanReason } : {}),
        },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    const [dto] = await hydrateRecruiters([updated]);
    return { changed: true, recruiter: dto };
  };

  const unassignPrimaryRecruiter = async (actor, companyId, { reason = "" } = {}, reqMeta = {}) => {
    const ctx = await resolveActorAccess(actor, companyId, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_PRIMARY_RECRUITER,
    });

    const currentPrimary = await CompanyRecruiter.findOne({
      company_id: ctx.company._id,
      is_primary: true,
      is_deleted: { $ne: true },
    });

    if (!currentPrimary) {
      throw new NotFoundError(
        "No active primary recruiter is currently assigned to this company",
        RECRUITER_ERROR_CODES.PRIMARY_RECRUITER_NOT_FOUND,
      );
    }

    const updated = await CompanyRecruiter.findByIdAndUpdate(
      currentPrimary._id,
      { $set: { is_primary: false, updated_by_id: actor.userId } },
      { new: true },
    );

    const cleanReason = sanitizeText(reason || "", 240);
    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: currentPrimary.user_id,
        targetModel: "tbl_company_recruiter",
        targetId: currentPrimary._id,
        action: "PRIMARY_RECRUITER_UNASSIGNED",
        changedFields: ["is_primary"],
        previousValues: { previous_primary_id: currentPrimary._id },
        newValues: {
          company_id: ctx.company._id,
          ...(cleanReason ? { reason: cleanReason } : {}),
        },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    const [dto] = await hydrateRecruiters([updated]);
    return { recruiter: dto };
  };

  const changeRecruiterStatus = async (
    actor,
    recruiterId,
    nextStatus,
    { replacementPrimaryRecruiterId = null } = {},
    reqMeta = {},
  ) => {
    assertValidId(recruiterId, "recruiterId");
    if (!Object.values(RECRUITER_STATUS).includes(nextStatus)) {
      throw new BadRequestError(
        `Invalid status. Allowed: ${Object.values(RECRUITER_STATUS).join(", ")}`,
        RECRUITER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    const target = await CompanyRecruiter.findById(recruiterId);
    if (!target) {
      throw new NotFoundError("Recruiter association not found", RECRUITER_ERROR_CODES.RECRUITER_NOT_FOUND);
    }

    const ctx = await resolveActorAccess(actor, target.company_id, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
    });

    const currentStatus = target.status;
    if (currentStatus === nextStatus) {
      const [dto] = await hydrateRecruiters([target]);
      return { recruiter: dto };
    }

    const allowed = ALLOWED_RECRUITER_STATUS_TRANSITIONS[currentStatus] || [];
    if (!allowed.includes(nextStatus)) {
      throw new BadRequestError(
        `Cannot transition recruiter from '${currentStatus}' to '${nextStatus}'`,
        RECRUITER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    if (nextStatus !== RECRUITER_STATUS.ACTIVE) {
      await assertNotLastActiveAdmin(ctx.company._id, target, "deactivate or remove");
    }

    if (target.is_primary && nextStatus !== RECRUITER_STATUS.ACTIVE) {
      const otherActiveCount = await CompanyRecruiter.countDocuments({
        company_id: ctx.company._id,
        _id: { $ne: target._id },
        status: RECRUITER_STATUS.ACTIVE,
        is_deleted: { $ne: true },
      });

      if (otherActiveCount > 0 && !replacementPrimaryRecruiterId) {
        throw new BadRequestError(
          "Cannot deactivate or remove primary recruiter while other active recruiters exist; assign replacement_primary_recruiter_id first",
          RECRUITER_ERROR_CODES.PRIMARY_RECRUITER_CONFLICT,
        );
      }

      if (replacementPrimaryRecruiterId) {
        assertValidId(replacementPrimaryRecruiterId, "replacement_primary_recruiter_id");
        const replacement = await CompanyRecruiter.findById(replacementPrimaryRecruiterId);
        if (
          !replacement ||
          String(replacement.company_id) !== String(ctx.company._id) ||
          replacement.is_deleted ||
          replacement.status !== RECRUITER_STATUS.ACTIVE ||
          String(replacement._id) === String(target._id)
        ) {
          throw new BadRequestError(
            "Replacement primary recruiter must be another active recruiter belonging to the same company",
            RECRUITER_ERROR_CODES.PRIMARY_RECRUITER_CONFLICT,
          );
        }
      }
    }

    const now = new Date();
    const updates = {
      status: nextStatus,
      updated_by_id: actor.userId,
    };
    if (nextStatus === RECRUITER_STATUS.ACTIVE) {
      updates.activated_at = now;
    } else if (nextStatus === RECRUITER_STATUS.INACTIVE) {
      updates.is_primary = false;
      updates.deactivated_at = now;
    } else if (nextStatus === RECRUITER_STATUS.SUSPENDED) {
      updates.is_primary = false;
      updates.suspended_at = now;
    } else if (nextStatus === RECRUITER_STATUS.REMOVED) {
      updates.is_primary = false;
      updates.is_deleted = true;
      updates.removed_at = now;
      updates.removed_by_id = actor.userId;
    }

    const updated = await runWithOptionalTransaction(async (sessionOpt) => {
      if (replacementPrimaryRecruiterId && target.is_primary) {
        await CompanyRecruiter.findByIdAndUpdate(
          target._id,
          { $set: { is_primary: false, updated_by_id: actor.userId } },
          sessionOpt,
        );
        await CompanyRecruiter.findByIdAndUpdate(
          replacementPrimaryRecruiterId,
          { $set: { is_primary: true, updated_by_id: actor.userId } },
          sessionOpt,
        );
      }
      return CompanyRecruiter.findByIdAndUpdate(
        target._id,
        { $set: updates },
        { new: true, ...sessionOpt },
      );
    });

    const auditAction =
      nextStatus === RECRUITER_STATUS.REMOVED
        ? "RECRUITER_REMOVED"
        : currentStatus === RECRUITER_STATUS.INACTIVE && nextStatus === RECRUITER_STATUS.ACTIVE
          ? "RECRUITER_REACTIVATED"
          : "RECRUITER_STATUS_CHANGED";

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: target.user_id,
        targetModel: "tbl_company_recruiter",
        targetId: target._id,
        companyId: ctx.company._id,
        instituteId: updated.institute_id || null,
        action: auditAction,
        changedFields: ["status", ...(updates.is_primary === false ? ["is_primary"] : [])],
        previousValues: { status: currentStatus, is_primary: Boolean(target.is_primary) },
        newValues: { company_id: ctx.company._id, status: nextStatus, is_primary: Boolean(updated.is_primary) },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    if (replacementPrimaryRecruiterId && target.is_primary) {
      await recordAuditLog(
        {
          actorId: actor.userId,
          actorRole: actor.role,
          targetUserId: replacementPrimaryRecruiterId,
          targetModel: "tbl_company_recruiter",
          targetId: replacementPrimaryRecruiterId,
          action: "RECRUITER_PRIMARY_CHANGED",
          changedFields: ["is_primary"],
          previousValues: { previous_primary_id: target._id },
          newValues: { new_primary_id: replacementPrimaryRecruiterId, company_id: ctx.company._id },
          ipAddress: reqMeta.ip || "",
          userAgent: reqMeta.userAgent || "",
        },
        AuditLog,
      );
    }

    const [dto] = await hydrateRecruiters([updated]);
    return { recruiter: dto };
  };

  const removeRecruiter = async (actor, recruiterId, body = {}, reqMeta = {}) =>
    changeRecruiterStatus(
      actor,
      recruiterId,
      RECRUITER_STATUS.REMOVED,
      { replacementPrimaryRecruiterId: body?.replacement_primary_recruiter_id || null },
      reqMeta,
    );

  // ---------------- Invitations ----------------
  const inviteRecruiter = async (actor, companyId, payload = {}, reqMeta = {}) => {
    const ctx = await resolveActorAccess(actor, companyId, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
    });

    assertNoProtectedKeys(payload, [
      "email",
      "invitee_name",
      "designation",
      "department",
      "contact_id",
      "recruiter_role",
      "permissions",
    ]);

    const normEmail = normalizeUserEmail(payload.email || "");
    if (!normEmail || normEmail.length > 160 || !EMAIL_REGEX.test(normEmail)) {
      throw new BadRequestError("A valid invitee email is required", RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
    }

    await assertNonRecruiterRoleCollision(normEmail);

    const existingUser = await User.findOne({ normalized_email: normEmail }).lean();
    if (existingUser) {
      const existingAssoc = await CompanyRecruiter.findOne({
        company_id: ctx.company._id,
        user_id: existingUser._id,
        is_deleted: { $ne: true },
      }).lean();
      if (existingAssoc) {
        throw new BadRequestError(
          "This user is already an associated recruiter for this company",
          RECRUITER_ERROR_CODES.RECRUITER_ALREADY_EXISTS,
        );
      }
    }

    const existingPending = await RecruiterInvitation.findOne({
      company_id: ctx.company._id,
      normalized_email: normEmail,
      status: RECRUITER_INVITATION_STATUS.PENDING,
    }).lean();
    if (existingPending && new Date(existingPending.expires_at).getTime() > Date.now()) {
      throw new BadRequestError(
        "A pending invitation already exists for this email",
        RECRUITER_ERROR_CODES.INVITATION_ALREADY_EXISTS,
      );
    }
    if (existingPending) {
      await RecruiterInvitation.findByIdAndUpdate(existingPending._id, {
        $set: { status: RECRUITER_INVITATION_STATUS.EXPIRED },
      });
    }

    const roleToAssign = payload.recruiter_role || "RECRUITER";
    const resolvedPermissions = assertRoleCeiling(ctx, roleToAssign, payload.permissions);
    const contact = await resolveValidatedContact(ctx.company._id, payload.contact_id);

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashInviteToken(rawToken);
    const expiresAt = new Date(Date.now() + DEFAULT_INVITE_TTL_MS);

    let invitation;
    try {
      invitation = await RecruiterInvitation.create({
        company_id: ctx.company._id,
        institute_id: ctx.instituteId || null,
        contact_id: contact ? contact._id : null,
        email: normEmail,
        normalized_email: normEmail,
        invitee_name: sanitizeText(payload.invitee_name || "", 140),
        designation: sanitizeText(payload.designation || "", 100),
        department: sanitizeText(payload.department || "", 100),
        recruiter_role: roleToAssign,
        permissions: resolvedPermissions,
        token_hash: tokenHash,
        status: RECRUITER_INVITATION_STATUS.PENDING,
        expires_at: expiresAt,
        last_sent_at: new Date(),
        invited_by_id: actor.userId,
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new BadRequestError(
          "A pending invitation already exists for this email",
          RECRUITER_ERROR_CODES.INVITATION_ALREADY_EXISTS,
        );
      }
      throw err;
    }

    const origin = reqMeta.origin || process.env.CLIENT_URL?.split(",")[0] || "http://localhost:5173";
    const acceptUrl = `${origin}/accept-recruiter-invite/${rawToken}`;
    await emailSender({
      to: normEmail,
      subject: `You're invited as ${roleToAssign} at ${ctx.company.company_name} - The Spot Campus`,
      text: `You have been invited to join ${ctx.company.company_name} on The Spot Campus as ${roleToAssign}. Accept your invitation before ${expiresAt.toISOString()}:\n\n${acceptUrl}`,
      html: `<p>You have been invited to join <strong>${ctx.company.company_name}</strong> on The Spot Campus as <strong>${roleToAssign}</strong>.</p><p><a href="${acceptUrl}">Accept Recruiter Invitation</a></p>`,
    }).catch(() => {});

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: existingUser?._id || invitation._id,
        targetModel: "tbl_recruiter_invitation",
        targetId: invitation._id,
        action: "RECRUITER_INVITED",
        changedFields: ["email", "recruiter_role", "expires_at"],
        newValues: {
          company_id: ctx.company._id,
          recruiter_role: invitation.recruiter_role,
          expires_at: expiresAt,
        },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    return { invitation: toInvitationDto(invitation) };
  };

  const listInvitationsForCompany = async (actor, companyId, query = {}) => {
    const ctx = await resolveActorAccess(actor, companyId, {
      mode: "read",
      permission: RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
    });
    if (ctx.isInstitutional) {
      throw new UnauthorizedError(
        "Institutional accounts cannot view internal recruiter invitations",
        RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
      );
    }

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const filter = { company_id: ctx.company._id };
    if (query.status && Object.values(RECRUITER_INVITATION_STATUS).includes(query.status)) {
      filter.status = query.status;
    }

    const [rows, total] = await Promise.all([
      RecruiterInvitation.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      RecruiterInvitation.countDocuments(filter),
    ]);

    return {
      invitations: rows.map(toInvitationDto),
      pagination: { page, limit, total, total_pages: Math.ceil(total / limit) || 1 },
    };
  };

  const resendInvitation = async (actor, invitationId, reqMeta = {}) => {
    assertValidId(invitationId, "invitationId");
    const inv = await RecruiterInvitation.findById(invitationId);
    if (!inv) {
      throw new NotFoundError("Invitation not found", RECRUITER_ERROR_CODES.INVITATION_NOT_FOUND);
    }

    const ctx = await resolveActorAccess(actor, inv.company_id, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
    });

    if (
      inv.status === RECRUITER_INVITATION_STATUS.ACCEPTED ||
      inv.status === RECRUITER_INVITATION_STATUS.REVOKED
    ) {
      throw new BadRequestError(
        `Cannot resend an invitation that is already '${inv.status}'`,
        RECRUITER_ERROR_CODES.INVITATION_INVALID,
      );
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashInviteToken(rawToken);
    const expiresAt = new Date(Date.now() + DEFAULT_INVITE_TTL_MS);

    const updated = await RecruiterInvitation.findByIdAndUpdate(
      inv._id,
      {
        $set: {
          token_hash: tokenHash,
          status: RECRUITER_INVITATION_STATUS.PENDING,
          expires_at: expiresAt,
          last_sent_at: new Date(),
        },
        $inc: { resend_count: 1 },
      },
      { new: true },
    );

    const origin = reqMeta.origin || process.env.CLIENT_URL?.split(",")[0] || "http://localhost:5173";
    const acceptUrl = `${origin}/accept-recruiter-invite/${rawToken}`;
    await emailSender({
      to: updated.email,
      subject: `Reminder: Recruiter invitation for ${ctx.company.company_name}`,
      text: `Accept your recruiter invitation before ${expiresAt.toISOString()}:\n\n${acceptUrl}`,
      html: `<p>Accept your recruiter invitation for <strong>${ctx.company.company_name}</strong>: <a href="${acceptUrl}">Accept Invitation</a></p>`,
    }).catch(() => {});

    return { invitation: toInvitationDto(updated) };
  };

  const revokeInvitation = async (actor, invitationId, reqMeta = {}) => {
    assertValidId(invitationId, "invitationId");
    const inv = await RecruiterInvitation.findById(invitationId);
    if (!inv) {
      throw new NotFoundError("Invitation not found", RECRUITER_ERROR_CODES.INVITATION_NOT_FOUND);
    }

    await resolveActorAccess(actor, inv.company_id, {
      mode: "write",
      permission: RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
    });

    if (inv.status === RECRUITER_INVITATION_STATUS.ACCEPTED) {
      throw new BadRequestError(
        "Cannot revoke an already accepted invitation",
        RECRUITER_ERROR_CODES.INVITATION_INVALID,
      );
    }

    const updated = await RecruiterInvitation.findByIdAndUpdate(
      inv._id,
      {
        $set: {
          status: RECRUITER_INVITATION_STATUS.REVOKED,
          revoked_by_id: actor.userId,
          revoked_at: new Date(),
        },
      },
      { new: true },
    );

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: updated._id,
        targetModel: "tbl_recruiter_invitation",
        targetId: updated._id,
        action: "RECRUITER_INVITATION_REVOKED",
        changedFields: ["status"],
        previousValues: { status: inv.status },
        newValues: { status: RECRUITER_INVITATION_STATUS.REVOKED },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    return { invitation: toInvitationDto(updated) };
  };

  const acceptInvitation = async (rawToken, payload = {}, authenticatedActor = null, reqMeta = {}) => {
    if (!rawToken || typeof rawToken !== "string" || rawToken.trim().length < 16) {
      throw new BadRequestError("Invalid invitation token", RECRUITER_ERROR_CODES.INVITATION_INVALID);
    }

    const tokenHash = hashInviteToken(rawToken.trim());
    const existingInvite = await RecruiterInvitation.findOne({ token_hash: tokenHash }).lean();
    if (!existingInvite) {
      throw new BadRequestError("Invalid or unknown invitation token", RECRUITER_ERROR_CODES.INVITATION_INVALID);
    }
    if (existingInvite.status === RECRUITER_INVITATION_STATUS.REVOKED) {
      throw new BadRequestError("This invitation has been revoked", RECRUITER_ERROR_CODES.INVITATION_REVOKED);
    }
    if (existingInvite.status === RECRUITER_INVITATION_STATUS.ACCEPTED) {
      throw new BadRequestError("This invitation has already been used", RECRUITER_ERROR_CODES.INVITATION_INVALID);
    }
    if (existingInvite.expires_at && new Date(existingInvite.expires_at).getTime() <= Date.now()) {
      await RecruiterInvitation.findByIdAndUpdate(existingInvite._id, {
        $set: { status: RECRUITER_INVITATION_STATUS.EXPIRED },
      });
      throw new BadRequestError("This invitation has expired", RECRUITER_ERROR_CODES.INVITATION_EXPIRED);
    }
    if (existingInvite.status !== RECRUITER_INVITATION_STATUS.PENDING) {
      throw new BadRequestError("Invitation is no longer valid", RECRUITER_ERROR_CODES.INVITATION_INVALID);
    }

    const company = await Company.findById(existingInvite.company_id).lean();
    if (!company || company.is_deleted || company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE) {
      throw new BadRequestError("Company is not active to accept invitations", RECRUITER_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    let user = await User.findOne({ normalized_email: existingInvite.normalized_email }).select("+password");
    if (user) {
      if (user.is_active === false || user.status !== "Active") {
        throw new UnauthorizedError("Existing user account is inactive", RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED);
      }
      const isAuthenticatedOwner =
        authenticatedActor &&
        authenticatedActor.role === "Recruiter" &&
        String(authenticatedActor.userId) === String(user._id);
      if (!isAuthenticatedOwner) {
        if (!payload.password) {
          throw new BadRequestError(
            "An account with this email already exists; provide your account password to accept this invitation",
            RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA,
          );
        }
        const ok = await comparePassword(String(payload.password), user.password);
        if (!ok) {
          throw new UnauthorizedError(
            "Invalid password for existing user account",
            RECRUITER_ERROR_CODES.RECRUITER_ACCESS_DENIED,
          );
        }
      }
    } else {
      await assertNonRecruiterRoleCollision(existingInvite.normalized_email);
      const fullName = sanitizeText(payload.full_name || existingInvite.invitee_name || "", 140);
      const password = String(payload.password || "");
      if (!fullName || fullName.length < 2) {
        throw new BadRequestError("Full name is required to activate account", RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
      }
      if (password.length < 6) {
        throw new BadRequestError("Password must be at least 6 characters", RECRUITER_ERROR_CODES.INVALID_RECRUITER_DATA);
      }
      const hashedPassword = await hashPassword(password);
      try {
        user = await User.create({
          full_name: fullName,
          email: existingInvite.normalized_email,
          normalized_email: existingInvite.normalized_email,
          phone: sanitizeText(payload.phone || "", 25),
          password: hashedPassword,
          role: "Recruiter",
          is_active: true,
          status: "Active",
          email_verified: true,
          created_by_id: existingInvite.invited_by_id,
        });
      } catch (err) {
        if (err?.code === 11000) {
          throw new BadRequestError(
            "Concurrent invitation acceptance detected; please sign in or retry",
            RECRUITER_ERROR_CODES.INVITATION_INVALID,
          );
        }
        throw err;
      }
    }

    // Atomic single-use claim to prevent concurrent double-acceptance race condition
    const claimed = await RecruiterInvitation.findOneAndUpdate(
      {
        _id: existingInvite._id,
        status: RECRUITER_INVITATION_STATUS.PENDING,
        expires_at: { $gt: new Date() },
      },
      {
        $set: {
          status: RECRUITER_INVITATION_STATUS.ACCEPTED,
          accepted_by_user_id: user._id,
          accepted_at: new Date(),
        },
      },
      { new: true },
    );

    if (!claimed) {
      throw new BadRequestError("Invitation has already been accepted or expired", RECRUITER_ERROR_CODES.INVITATION_INVALID);
    }

    const dupAssoc = await CompanyRecruiter.findOne({
      company_id: company._id,
      user_id: user._id,
      is_deleted: { $ne: true },
    }).lean();
    if (dupAssoc) {
      throw new BadRequestError(
        "User is already a recruiter for this company",
        RECRUITER_ERROR_CODES.RECRUITER_ALREADY_EXISTS,
      );
    }

    if (claimed.contact_id) {
      const contact = await CompanyContact.findById(claimed.contact_id).lean();
      if (contact && !contact.is_deleted && String(contact.company_id) === String(company._id) && !contact.user_id) {
        await CompanyContact.findByIdAndUpdate(contact._id, {
          $set: { user_id: user._id, updated_by_id: user._id },
        });
      }
    }

    const activeCount = await CompanyRecruiter.countDocuments({
      company_id: company._id,
      status: RECRUITER_STATUS.ACTIVE,
      is_deleted: { $ne: true },
    });

    const isRolePrimaryEligible = PRIMARY_ELIGIBLE_RECRUITER_ROLES.includes(claimed.recruiter_role);
    const association = await CompanyRecruiter.create({
      company_id: company._id,
      user_id: user._id,
      user_model: "tbl_user",
      contact_id: claimed.contact_id || null,
      institute_id: claimed.institute_id || null,
      recruiter_role: claimed.recruiter_role,
      permissions: claimed.permissions,
      designation: claimed.designation || "",
      department: claimed.department || "",
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: activeCount === 0 && isRolePrimaryEligible,
      invitation_id: claimed._id,
      joined_at: new Date(),
      activated_at: new Date(),
      is_deleted: false,
      created_by_id: claimed.invited_by_id,
      updated_by_id: user._id,
    });

    await recordAuditLog(
      {
        actorId: user._id,
        actorRole: "Recruiter",
        targetUserId: user._id,
        targetModel: "tbl_recruiter_invitation",
        targetId: claimed._id,
        action: "RECRUITER_INVITATION_ACCEPTED",
        changedFields: ["status", "accepted_by_user_id"],
        newValues: { company_id: company._id, recruiter_role: association.recruiter_role },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    const [dto] = await hydrateRecruiters([association]);
    return {
      recruiter: dto,
      invitation: toInvitationDto(claimed),
    };
  };

  return {
    getRecruiterMeta,
    listMyCompanyMemberships,
    addRecruiter,
    listRecruitersForCompany,
    getRecruiterById,
    getPrimaryRecruiter,
    updateRecruiter,
    changeRecruiterRole,
    setPrimaryRecruiter,
    unassignPrimaryRecruiter,
    changeRecruiterStatus,
    removeRecruiter,
    inviteRecruiter,
    listInvitationsForCompany,
    resendInvitation,
    revokeInvitation,
    acceptInvitation,
  };
};

export const companyRecruiterService = createCompanyRecruiterService();
