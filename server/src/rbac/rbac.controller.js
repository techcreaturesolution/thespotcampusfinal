import { StatusCodes } from "http-status-codes";
import tbl_user from "../modules/auth/user.model.js";
import tbl_admin from "../modules/auth/admin.model.js";
import tbl_student from "../modules/student/student.model.js";
import tbl_company from "../modules/company/company.model.js";
import tbl_college from "../modules/college/college.model.js";
import tbl_university from "../modules/university/university.model.js";
import tbl_tpo from "../modules/tpo/tpo.model.js";
import tbl_branch from "../modules/branch/branch.model.js";
import tbl_exam from "../modules/exam/exam.model.js";
import tbl_interview from "../modules/interview/interview.model.js";
import tbl_placement_drive from "../modules/placementDrive/placementDrive.model.js";
import tbl_audit_log from "../modules/audit/auditLog.model.js";
import { recordAuditLog } from "../modules/audit/audit.service.js";
import { hashPassword } from "../utils/passwordUtils.js";
import { sendEmail } from "../utils/sendEmail.js";
import { BadRequestError, NotFoundError, UnauthorizedError } from "../errors/customErrors.js";
import {
  ALL_PERMISSION_LIST,
  CANONICAL_ROLES,
  CANONICAL_ROLE_LIST,
  CREATOR_ALLOWED_TARGET_ROLES,
  LEGACY_TO_CANONICAL_ROLE,
  PERMISSIONS,
  ROLE_PERMISSION_CATALOG,
  getAllowedTargetRolesForCreator,
  normalizeRole,
} from "./roleRegistry.js";
import {
  enforceResourceScope,
  enforceTargetUserManagementAuthority,
  ensureUniqueEmailAcrossCollections,
  extractUserPermissions,
  extractUserScope,
  generateInvitationTokenPair,
  hashInvitationToken,
  resolveAndValidateProvisioningScope,
  validateActorCanProvisionTarget,
  validatePasswordStrength,
  validatePermissionsGrantableByActor,
} from "./rbac.service.js";

const DEFAULT_MODELS = {
  User: tbl_user,
  Admin: tbl_admin,
  Student: tbl_student,
  Company: tbl_company,
  College: tbl_college,
  University: tbl_university,
  TPO: tbl_tpo,
  Branch: tbl_branch,
  Exam: tbl_exam,
  Interview: tbl_interview,
  AuditLog: tbl_audit_log,
};

function resolveModels(maybeModels) {
  return maybeModels && typeof maybeModels === "object" && maybeModels.User
    ? maybeModels
    : DEFAULT_MODELS;
}

function sanitizeUserResponse(userDoc) {
  if (!userDoc) return null;
  const obj = typeof userDoc.toObject === "function" ? userDoc.toObject() : { ...userDoc };
  delete obj.password;
  delete obj.invite_token_hash;
  return obj;
}

export async function getRbacMeHandler(req, res) {
  return res.status(StatusCodes.OK).json({
    userId: req.user.userId,
    role: req.user.role,
    canonicalRole: req.user.canonicalRole || normalizeRole(req.user.role),
    permissions: req.user.permissions || [],
    scope: req.user.scope || {},
  });
}

export async function getRbacRegistryHandler(req, res) {
  const actorCanonical = normalizeRole(req.user?.canonicalRole || req.user?.role);
  return res.status(StatusCodes.OK).json({
    canonicalRoles: CANONICAL_ROLE_LIST,
    legacyMapping: LEGACY_TO_CANONICAL_ROLE,
    permissions: PERMISSIONS,
    allPermissions: ALL_PERMISSION_LIST,
    rolePermissionCatalog: ROLE_PERMISSION_CATALOG,
    creatorRoleMatrix: CREATOR_ALLOWED_TARGET_ROLES,
    allowedTargetRoles: getAllowedTargetRolesForCreator(actorCanonical),
  });
}

export async function getRbacScopeOptionsHandler(req, res) {
  const actorCanonical = normalizeRole(req.user?.canonicalRole || req.user?.role);
  const scope = req.user?.scope || {};

  const uniFilter = {};
  const collegeFilter = {};
  if (actorCanonical === CANONICAL_ROLES.UNIVERSITY_ADMIN) {
    if (!scope.universityId) throw new UnauthorizedError("University scope required");
    uniFilter._id = scope.universityId;
    collegeFilter.college_university_id = scope.universityId;
  } else if (
    actorCanonical === CANONICAL_ROLES.COLLEGE_ADMIN ||
    actorCanonical === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER
  ) {
    if (!scope.collegeId) throw new UnauthorizedError("College scope required");
    collegeFilter._id = scope.collegeId;
    if (scope.universityId) uniFilter._id = scope.universityId;
  }

  const [universities, colleges] = await Promise.all([
    tbl_university.find(uniFilter).select("_id university_name university_code").sort({ university_name: 1 }).lean(),
    tbl_college.find(collegeFilter).select("_id college_name college_code college_university_id").sort({ college_name: 1 }).lean(),
  ]);

  const collegeIds = colleges.map((c) => c._id);
  const requestedCollegeId = req.query.college_id && collegeIds.some((id) => String(id) === String(req.query.college_id))
    ? req.query.college_id
    : null;
  const scopedCollegeFilter = requestedCollegeId ? { college_id: requestedCollegeId } : { college_id: { $in: collegeIds } };
  const instituteFilter = requestedCollegeId ? { institute_id: requestedCollegeId } : { institute_id: { $in: collegeIds } };

  const [branches, exams, interviews, students, batches] = collegeIds.length
    ? await Promise.all([
        tbl_branch.find(scopedCollegeFilter).select("_id branch_name branch_code college_id").sort({ branch_name: 1 }).lean(),
        tbl_exam.find(instituteFilter).select("_id title exam_name institute_id round_type").sort({ createdAt: -1 }).limit(100).lean(),
        tbl_interview.find(instituteFilter).select("_id interview_title round_type institute_id scheduled_at").sort({ createdAt: -1 }).limit(100).lean(),
        tbl_student.find(scopedCollegeFilter).select("_id student_name student_email college_id branch_id academic_batch").sort({ student_name: 1 }).limit(200).lean(),
        tbl_student.distinct("academic_batch", scopedCollegeFilter),
      ])
    : [[], [], [], [], []];

  return res.status(StatusCodes.OK).json({
    universities,
    colleges,
    branches,
    batches: (batches || []).filter(Boolean).sort(),
    exams,
    interviews,
    students,
  });
}

export async function listRbacUsersHandler(req, res) {
  const canonical = normalizeRole(req.user.canonicalRole || req.user.role);
  const filter = {};
  if (canonical === CANONICAL_ROLES.UNIVERSITY_ADMIN) {
    const universityId = req.user.scope?.universityId;
    if (!universityId) {
      throw new UnauthorizedError("University scope required to list users");
    }
    filter.university_id = universityId;
  } else if (canonical !== CANONICAL_ROLES.SUPER_ADMIN) {
    const collegeId = req.user.scope?.collegeId;
    if (!collegeId) {
      throw new UnauthorizedError("College scope required to list users");
    }
    filter.college_id = collegeId;
  }

  if (req.query.role) {
    const targetCanonical = normalizeRole(req.query.role);
    if (targetCanonical) filter.canonical_role = targetCanonical;
  }
  if (req.query.status && ["Active", "Inactive", "Suspended"].includes(req.query.status)) {
    filter.status = req.query.status;
  }
  if (req.query.search && String(req.query.search).trim()) {
    const escaped = String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(escaped, "i");
    filter.$or = [{ full_name: regex }, { email: regex }];
  }

  const users = await tbl_user
    .find(filter)
    .select("-password -invite_token_hash")
    .populate("university_id", "university_name university_code")
    .populate("college_id", "college_name college_code")
    .populate("department_ids", "branch_name branch_code")
    .sort({ createdAt: -1 })
    .lean();

  return res.status(StatusCodes.OK).json({ users });
}

export async function getRbacUserDetailHandler(req, res) {
  const { userId } = req.params;
  const user = await tbl_user
    .findById(userId)
    .select("-password -invite_token_hash")
    .populate("university_id", "university_name university_code")
    .populate("college_id", "college_name college_code")
    .populate("department_ids", "branch_name branch_code")
    .populate("assigned_exam_ids", "exam_name round_type")
    .populate("assigned_interview_ids", "interview_title round_type scheduled_at")
    .populate("assigned_student_ids", "student_name student_email academic_batch")
    .lean();

  if (!user) throw new NotFoundError("User not found");

  const actorCanonical = normalizeRole(req.user.canonicalRole || req.user.role);
  if (actorCanonical !== CANONICAL_ROLES.SUPER_ADMIN) {
    enforceTargetUserManagementAuthority(req.user, {
      ...user,
      university_id: user.university_id?._id || user.university_id,
      college_id: user.college_id?._id || user.college_id,
    });
  }

  const auditLogs = await tbl_audit_log
    .find({ target_user_id: user._id })
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();

  return res.status(StatusCodes.OK).json({ user, auditLogs });
}

export async function createRbacUserHandler(req, res, maybeModels) {
  const models = resolveModels(maybeModels);
  const {
    full_name,
    email,
    phone = "",
    password,
    role,
    permissions = [],
    provisioning_mode,
  } = req.body || {};

  const canonicalRole = validateActorCanProvisionTarget(req.user, role);
  if (!full_name || !email) {
    throw new BadRequestError("full_name and email are required");
  }

  const mode =
    provisioning_mode === "INVITATION" || (!password && provisioning_mode !== "DIRECT_PASSWORD")
      ? "INVITATION"
      : "DIRECT_PASSWORD";

  if (mode === "DIRECT_PASSWORD") {
    validatePasswordStrength(password);
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  await ensureUniqueEmailAcrossCollections(normalizedEmail, models);

  const validatedPermissions = validatePermissionsGrantableByActor(
    req.user,
    canonicalRole,
    Array.isArray(permissions) ? permissions : [],
  );

  const validatedScope = await resolveAndValidateProvisioningScope(req.user, req.body || {}, models);

  let hashedPassword = null;
  let inviteFields = {
    provisioning_mode: mode,
    is_active: true,
    status: "Active",
  };
  let rawInviteToken = null;

  if (mode === "DIRECT_PASSWORD") {
    hashedPassword = await hashPassword(password);
  } else {
    const pair = generateInvitationTokenPair(48);
    rawInviteToken = pair.rawToken;
    // Placeholder unguessable hash until user completes invitation password setup
    hashedPassword = await hashPassword(pair.rawToken + String(Date.now()));
    inviteFields = {
      provisioning_mode: "INVITATION",
      is_active: false,
      status: "Inactive",
      invite_token_hash: pair.tokenHash,
      invite_expires_at: pair.expiresAt,
      invite_used_at: null,
      invite_sent_at: new Date(),
    };
  }

  const created = await models.User.create({
    full_name: String(full_name).trim(),
    email: normalizedEmail,
    phone: String(phone || "").trim(),
    password: hashedPassword,
    role: canonicalRole,
    canonical_role: canonicalRole,
    legacy_role: role !== canonicalRole ? role : null,
    permissions: validatedPermissions,
    ...validatedScope,
    ...inviteFields,
    created_by_id: req.user.userId,
  });

  await recordAuditLog(
    {
      actorId: req.user.userId,
      actorRole: req.user.canonicalRole || req.user.role,
      targetUserId: created._id,
      targetModel: "tbl_user",
      targetId: created._id,
      collegeId: validatedScope.college_id,
      universityId: validatedScope.university_id,
      action: "RBAC_USER_CREATED",
      eventCategory: "SECURITY_AUDIT",
      relatedEntityType: "RBAC_USER",
      relatedEntityId: created._id,
      changedFields: ["role", "permissions", "scope", "provisioning_mode"],
      newValues: {
        email: normalizedEmail,
        canonical_role: canonicalRole,
        permissions: validatedPermissions,
        provisioning_mode: mode,
        university_id: validatedScope.university_id,
        college_id: validatedScope.college_id,
      },
      ipAddress: req.ip || "",
      userAgent: req.headers?.["user-agent"] || "",
    },
    models.AuditLog,
  );

  let emailSent = false;
  if (mode === "DIRECT_PASSWORD") {
    const signInUrl = `${process.env.CLIENT_URL || "http://localhost:5173"}/sign-in`;
    const subject = `Your ${canonicalRole} Account Credentials - The Spot Campus`;
    const text = `Hello ${created.full_name},\n\nAn account has been created for you on The Spot Campus as ${canonicalRole}.\n\nLogin ID (Email): ${normalizedEmail}\nPassword: ${password}\n\nSign in here: ${signInUrl}\n\nPlease change your password after logging in.`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
        <h2 style="color: #3730a3; margin: 0 0 8px 0;">The Spot Campus</h2>
        <p style="color: #334155; font-size: 14px;">Hello <strong>${created.full_name}</strong>,</p>
        <p style="color: #334155; font-size: 14px;">Your <strong>${canonicalRole}</strong> account has been created. Use the credentials below to log in:</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin: 16px 0; font-size: 14px;">
          <div><strong>Login ID (Email):</strong> ${normalizedEmail}</div>
          <div style="margin-top: 6px;"><strong>Password:</strong> ${password}</div>
        </div>
        <a href="${signInUrl}" style="display: inline-block; background: #3730a3; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 8px; font-weight: bold; font-size: 14px;">Sign In to Portal</a>
        <p style="color: #64748b; font-size: 12px; margin-top: 16px;">For security, please update your password after your first login.</p>
      </div>
    `;
    try {
      await sendEmail({ to: normalizedEmail, subject, text, html });
      emailSent = true;
    } catch (err) {
      console.warn("Failed to send RBAC credentials email:", err?.message || err);
    }
  }

  const responseBody = {
    msg:
      mode === "INVITATION"
        ? "User provisioned and invitation generated"
        : emailSent
          ? "User created and credentials emailed"
          : "User created with canonical role",
    user: sanitizeUserResponse(created),
    ...(mode === "DIRECT_PASSWORD" ? { emailSent } : {}),
  };

  if (mode === "INVITATION") {
    responseBody.invitation = {
      expiresAt: inviteFields.invite_expires_at,
      invitePath: `/accept-rbac-invite/${rawInviteToken}`,
      ...(process.env.NODE_ENV !== "production" ? { rawToken: rawInviteToken } : {}),
    };
  }

  return res.status(StatusCodes.CREATED).json(responseBody);
}

export async function updateUserPermissionsHandler(req, res, maybeModels) {
  const models = resolveModels(maybeModels);
  const { userId } = req.params;
  const user = await models.User.findById(userId);
  if (!user) throw new NotFoundError("User not found");

  const canonicalRole = enforceTargetUserManagementAuthority(req.user, user);
  const previousPermissions = [...(user.permissions || [])];
  let nextPermissions = new Set(extractUserPermissions(user, canonicalRole));

  if (Array.isArray(req.body?.permissions)) {
    nextPermissions = new Set(req.body.permissions);
  }
  if (Array.isArray(req.body?.grant)) {
    for (const p of req.body.grant) nextPermissions.add(p);
  }
  if (Array.isArray(req.body?.revoke)) {
    for (const p of req.body.revoke) nextPermissions.delete(p);
  }

  user.permissions = validatePermissionsGrantableByActor(req.user, canonicalRole, [
    ...nextPermissions,
  ]);
  await user.save();

  await recordAuditLog(
    {
      actorId: req.user.userId,
      actorRole: req.user.canonicalRole || req.user.role,
      targetUserId: user._id,
      targetModel: "tbl_user",
      targetId: user._id,
      collegeId: user.college_id,
      universityId: user.university_id,
      action: "RBAC_USER_PERMISSIONS_UPDATED",
      eventCategory: "SECURITY_AUDIT",
      changedFields: ["permissions"],
      previousValues: { permissions: previousPermissions },
      newValues: { permissions: user.permissions },
      ipAddress: req.ip || "",
      userAgent: req.headers?.["user-agent"] || "",
    },
    models.AuditLog,
  );

  return res.status(StatusCodes.OK).json({
    msg: "Permissions updated",
    userId: user._id,
    canonicalRole,
    permissions: user.permissions,
  });
}

export async function updateUserScopeHandler(req, res, maybeModels) {
  const models = resolveModels(maybeModels);
  const { userId } = req.params;
  const user = await models.User.findById(userId);
  if (!user) throw new NotFoundError("User not found");

  enforceTargetUserManagementAuthority(req.user, user);
  const previousScope = extractUserScope(user);

  const mergedScopeInput = {
    university_id:
      req.body?.university_id !== undefined ? req.body.university_id : user.university_id,
    college_id: req.body?.college_id !== undefined ? req.body.college_id : user.college_id,
    department_ids:
      req.body?.department_ids !== undefined ? req.body.department_ids : user.department_ids,
    assigned_batches:
      req.body?.assigned_batches !== undefined ? req.body.assigned_batches : user.assigned_batches,
    assigned_student_ids:
      req.body?.assigned_student_ids !== undefined
        ? req.body.assigned_student_ids
        : user.assigned_student_ids,
    assigned_exam_ids:
      req.body?.assigned_exam_ids !== undefined
        ? req.body.assigned_exam_ids
        : user.assigned_exam_ids,
    assigned_interview_ids:
      req.body?.assigned_interview_ids !== undefined
        ? req.body.assigned_interview_ids
        : user.assigned_interview_ids,
  };

  const validatedScope = await resolveAndValidateProvisioningScope(
    req.user,
    mergedScopeInput,
    models,
  );

  Object.assign(user, validatedScope);
  await user.save();

  const nextScope = extractUserScope(user);
  await recordAuditLog(
    {
      actorId: req.user.userId,
      actorRole: req.user.canonicalRole || req.user.role,
      targetUserId: user._id,
      targetModel: "tbl_user",
      targetId: user._id,
      collegeId: user.college_id,
      universityId: user.university_id,
      action: "RBAC_USER_SCOPE_UPDATED",
      eventCategory: "SECURITY_AUDIT",
      changedFields: ["scope"],
      previousValues: previousScope,
      newValues: nextScope,
      ipAddress: req.ip || "",
      userAgent: req.headers?.["user-agent"] || "",
    },
    models.AuditLog,
  );

  return res.status(StatusCodes.OK).json({
    msg: "User scope updated",
    userId: user._id,
    scope: nextScope,
  });
}

export async function updateUserStatusHandler(req, res, maybeModels) {
  const models = resolveModels(maybeModels);
  const { userId } = req.params;
  const { status, reason = "" } = req.body || {};

  if (!["Active", "Inactive", "Suspended"].includes(status)) {
    throw new BadRequestError("status must be Active, Inactive, or Suspended");
  }
  if (String(userId) === String(req.user.userId) && status !== "Active") {
    throw new BadRequestError("You cannot deactivate or suspend your own account");
  }

  const user = await models.User.findById(userId);
  if (!user) throw new NotFoundError("User not found");

  enforceTargetUserManagementAuthority(req.user, user);

  if (
    status === "Active" &&
    user.provisioning_mode === "INVITATION" &&
    !user.invite_used_at
  ) {
    throw new BadRequestError(
      "Invited user must complete password setup via invitation link before activation",
    );
  }

  const previousStatus = user.status;
  user.status = status;
  user.is_active = status === "Active";
  user.status_reason = String(reason || "").trim().slice(0, 300);
  user.status_updated_at = new Date();
  user.status_updated_by = req.user.userId;
  await user.save();

  await recordAuditLog(
    {
      actorId: req.user.userId,
      actorRole: req.user.canonicalRole || req.user.role,
      targetUserId: user._id,
      targetModel: "tbl_user",
      targetId: user._id,
      collegeId: user.college_id,
      universityId: user.university_id,
      action: "RBAC_USER_STATUS_UPDATED",
      eventCategory: "SECURITY_AUDIT",
      changedFields: ["status", "is_active"],
      previousValues: { status: previousStatus },
      newValues: { status, is_active: user.is_active, reason: user.status_reason },
      ipAddress: req.ip || "",
      userAgent: req.headers?.["user-agent"] || "",
    },
    models.AuditLog,
  );

  return res.status(StatusCodes.OK).json({
    msg: `User status updated to ${status}`,
    user: sanitizeUserResponse(user),
  });
}

export async function resendRbacInvitationHandler(req, res, maybeModels) {
  const models = resolveModels(maybeModels);
  const { userId } = req.params;
  const user = await models.User.findById(userId);
  if (!user) throw new NotFoundError("User not found");

  enforceTargetUserManagementAuthority(req.user, user);
  if (user.invite_used_at) {
    throw new BadRequestError("User has already accepted the invitation");
  }

  const pair = generateInvitationTokenPair(48);
  user.provisioning_mode = "INVITATION";
  user.invite_token_hash = pair.tokenHash;
  user.invite_expires_at = pair.expiresAt;
  user.invite_used_at = null;
  user.invite_sent_at = new Date();
  user.is_active = false;
  user.status = "Inactive";
  await user.save();

  await recordAuditLog(
    {
      actorId: req.user.userId,
      actorRole: req.user.canonicalRole || req.user.role,
      targetUserId: user._id,
      targetModel: "tbl_user",
      targetId: user._id,
      collegeId: user.college_id,
      universityId: user.university_id,
      action: "RBAC_USER_INVITATION_RESENT",
      eventCategory: "SECURITY_AUDIT",
      changedFields: ["invite_sent_at", "invite_expires_at"],
      newValues: { invite_expires_at: pair.expiresAt },
      ipAddress: req.ip || "",
      userAgent: req.headers?.["user-agent"] || "",
    },
    models.AuditLog,
  );

  return res.status(StatusCodes.OK).json({
    msg: "Invitation regenerated",
    invitation: {
      expiresAt: pair.expiresAt,
      invitePath: `/accept-rbac-invite/${pair.rawToken}`,
      ...(process.env.NODE_ENV !== "production" ? { rawToken: pair.rawToken } : {}),
    },
  });
}

export async function acceptRbacInvitationHandler(req, res, maybeModels) {
  const models = resolveModels(maybeModels);
  const { token } = req.params;
  const { password, confirm_password } = req.body || {};

  if (!token) throw new BadRequestError("Invitation token is required");
  if (confirm_password !== undefined && password !== confirm_password) {
    throw new BadRequestError("Passwords do not match");
  }
  validatePasswordStrength(password);

  const tokenHash = hashInvitationToken(token);
  const user = await models.User.findOne({ invite_token_hash: tokenHash }).select(
    "+invite_token_hash +password",
  );
  if (!user) {
    throw new BadRequestError("Invalid or already used invitation token");
  }
  if (user.invite_used_at) {
    throw new BadRequestError("Invitation token has already been used");
  }
  if (!user.invite_expires_at || new Date(user.invite_expires_at) < new Date()) {
    throw new BadRequestError("Invitation token has expired");
  }

  user.password = await hashPassword(password);
  user.invite_used_at = new Date();
  user.invite_token_hash = null;
  user.is_active = true;
  user.status = "Active";
  user.email_verified = true;
  await user.save();

  await recordAuditLog(
    {
      actorId: user._id,
      actorRole: user.canonical_role || user.role,
      targetUserId: user._id,
      targetModel: "tbl_user",
      targetId: user._id,
      collegeId: user.college_id,
      universityId: user.university_id,
      action: "RBAC_USER_INVITATION_ACCEPTED",
      eventCategory: "SECURITY_AUDIT",
      changedFields: ["password", "status", "is_active", "email_verified"],
      newValues: { status: "Active", email_verified: true },
      ipAddress: req.ip || "",
      userAgent: req.headers?.["user-agent"] || "",
    },
    models.AuditLog,
  );

  return res.status(StatusCodes.OK).json({
    msg: "Account activated successfully. You may now sign in.",
    user: sanitizeUserResponse(user),
  });
}

export async function getCoordinatorOverviewHandler(req, res) {
  const perms = new Set(req.user.permissions || []);
  const scope = req.user.scope || {};

  return res.status(StatusCodes.OK).json({
    role: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
    permissions: [...perms],
    scope,
    modules: {
      exams: perms.has(PERMISSIONS.EXAM_MANAGE),
      questionBank: perms.has(PERMISSIONS.QUESTION_BANK_MANAGE),
      testSeries: perms.has(PERMISSIONS.TEST_SERIES_MANAGE),
      practiceTests: perms.has(PERMISSIONS.PRACTICE_TEST_MANAGE),
      assignments: perms.has(PERMISSIONS.ASSIGNMENT_MANAGE),
      examEvaluation: perms.has(PERMISSIONS.EXAM_EVALUATION_MANAGE),
      trainingPrograms: perms.has(PERMISSIONS.TRAINING_PROGRAM_MANAGE),
      trainingBatches: perms.has(PERMISSIONS.TRAINING_BATCH_MANAGE),
      attendance: perms.has(PERMISSIONS.ATTENDANCE_MANAGE),
      trainingAssessments: perms.has(PERMISSIONS.TRAINING_ASSESSMENT_MANAGE),
      certificates: perms.has(PERMISSIONS.CERTIFICATE_MANAGE),
      studentPerformance: perms.has(PERMISSIONS.STUDENT_PERFORMANCE_VIEW),
    },
  });
}

export async function getScopedCoordinatorExamHandler(req, res) {
  const exam = await tbl_exam.findById(req.params.examId).lean();
  if (!exam) throw new NotFoundError("Exam not found");

  enforceResourceScope(req.user, {
    collegeId: exam.college_id || exam.institute_id || null,
    departmentId: exam.department_id || exam.branch_id || null,
  });

  return res.status(StatusCodes.OK).json({ exam });
}

export async function getEvaluatorMentorOverviewHandler(req, res) {
  const perms = new Set(req.user.permissions || []);
  const scope = req.user.scope || {};

  return res.status(StatusCodes.OK).json({
    role: CANONICAL_ROLES.EVALUATOR_MENTOR,
    permissions: [...perms],
    scope,
    modules: {
      assignedExamEvaluation: perms.has(PERMISSIONS.ASSIGNED_EXAM_EVALUATE),
      assignedInterviewEvaluation: perms.has(PERMISSIONS.ASSIGNED_INTERVIEW_EVALUATE),
      candidateScoring: perms.has(PERMISSIONS.CANDIDATE_SCORING),
      interviewFeedback: perms.has(PERMISSIONS.INTERVIEW_FEEDBACK_WRITE),
      assignedStudentMentoring: perms.has(PERMISSIONS.ASSIGNED_STUDENT_MENTOR),
      careerGuidance: perms.has(PERMISSIONS.CAREER_GUIDANCE_WRITE),
      improvementPlans: perms.has(PERMISSIONS.IMPROVEMENT_PLAN_MANAGE),
      evaluationHistory: perms.has(PERMISSIONS.EVALUATION_HISTORY_VIEW),
    },
  });
}

export async function getScopedEvaluatorExamHandler(req, res) {
  enforceResourceScope(req.user, { examId: req.params.examId });
  const exam = await tbl_exam.findById(req.params.examId).lean();
  if (!exam) throw new NotFoundError("Exam not found");
  return res.status(StatusCodes.OK).json({ exam });
}

export async function getScopedEvaluatorInterviewHandler(req, res) {
  enforceResourceScope(req.user, { interviewId: req.params.interviewId });
  const interview = await tbl_interview.findById(req.params.interviewId).lean();
  if (!interview) throw new NotFoundError("Interview not found");
  return res.status(StatusCodes.OK).json({ interview });
}

export async function getScopedMentorStudentHandler(req, res) {
  enforceResourceScope(req.user, { studentId: req.params.studentId });
  const student = await tbl_student
    .findById(req.params.studentId)
    .select("student_name student_email college_id branch_id")
    .lean();
  if (!student) throw new NotFoundError("Student not found");
  return res.status(StatusCodes.OK).json({ student });
}

export async function getDepartmentCoordinatorOverviewHandler(req, res) {
  const scope = req.user.scope || {};
  const perms = new Set(req.user.permissions || []);
  const studentFilter = {};
  if (scope.collegeId) studentFilter.college_id = scope.collegeId;
  if (Array.isArray(scope.departmentIds) && scope.departmentIds.length > 0) {
    studentFilter.branch_id = { $in: scope.departmentIds };
  }

  const [studentCount, verifiedCount] = await Promise.all([
    tbl_student.countDocuments(studentFilter),
    tbl_student.countDocuments({ ...studentFilter, isVerifiedByTPO: true }),
  ]);

  let students = [];
  if (
    perms.has(PERMISSIONS.DEPARTMENT_STUDENT_VIEW) ||
    perms.has(PERMISSIONS.DEPARTMENT_ELIGIBILITY_VIEW) ||
    perms.has(PERMISSIONS.DEPARTMENT_REPORT_VIEW)
  ) {
    students = await tbl_student
      .find(studentFilter)
      .select("student_name student_email cgpa isVerifiedByTPO branch_id degree_id")
      .populate("branch_id", "branch_name branch_code")
      .populate("degree_id", "degree_name degree_code")
      .sort({ student_name: 1 })
      .limit(200)
      .lean();
  }

  let drives = [];
  if (perms.has(PERMISSIONS.DEPARTMENT_DRIVE_COORDINATE) && scope.collegeId) {
    drives = await tbl_placement_drive
      .find({ institute_id: scope.collegeId })
      .select("title status mode start_date company_id")
      .populate("company_id", "company_name")
      .sort({ start_date: -1 })
      .limit(50)
      .lean();
  }

  return res.status(StatusCodes.OK).json({
    role: CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR,
    permissions: req.user.permissions || [],
    scope,
    metrics: {
      scopedStudents: studentCount,
      verifiedStudents: verifiedCount,
      activeDrives: drives.filter((d) => ["PUBLISHED", "ONGOING", "Scheduled"].includes(String(d.status))).length,
      totalDrives: drives.length,
    },
    students,
    drives,
  });
}
