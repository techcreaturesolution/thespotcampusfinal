import { tbl_recruiter_activity_log, tbl_recruiter_company_membership } from "./recruiterPortal.model.js";

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function resolveRecruiterContext(user) {
  const companyId = user?.company_id || user?.companyId || null;
  const instituteId = user?.institute_id || user?.college_id || user?.instituteId || null;
  if (!companyId || !instituteId) {
    throw createHttpError(403, "Recruiter must belong to a verified company and institution");
  }
  return { companyId: String(companyId), instituteId: String(instituteId) };
}

export function assertRecruiterPermission(membership, requiredPermission) {
  if (!membership || membership.status !== "ACTIVE") {
    throw createHttpError(403, "Active company membership required");
  }
  if (membership.team_role === "COMPANY_ADMIN") return true;
  if (!Array.isArray(membership.permissions) || !membership.permissions.includes(requiredPermission)) {
    throw createHttpError(403, `Missing recruiter permission: ${requiredPermission}`);
  }
  return true;
}

export async function logRecruiterActivity({ companyId, instituteId, actorUserId, action, targetType = "", targetId = "", details = {} }) {
  return tbl_recruiter_activity_log.create({
    company_id: companyId,
    institute_id: instituteId,
    actor_user_id: actorUserId,
    action,
    target_type: targetType,
    target_id: targetId,
    details,
  });
}

export async function getRecruiterDashboard({ user }) {
  const { companyId, instituteId } = resolveRecruiterContext(user);
  const [teamCount, recentActivity] = await Promise.all([
    tbl_recruiter_company_membership.countDocuments({ company_id: companyId, institute_id: instituteId, status: "ACTIVE" }),
    tbl_recruiter_activity_log.find({ company_id: companyId, institute_id: instituteId }).sort({ createdAt: -1 }).limit(10).lean(),
  ]);
  return {
    company_id: companyId,
    institute_id: instituteId,
    teamCount,
    recentActivity,
  };
}

export async function listRecruiterTeam({ user }) {
  const { companyId, instituteId } = resolveRecruiterContext(user);
  return tbl_recruiter_company_membership.find({ company_id: companyId, institute_id: instituteId }).lean();
}

const ASSIGNABLE_RECRUITER_PERMISSIONS = new Set([
  "VIEW_APPLICATIONS",
  "SUBMIT_FEEDBACK",
  "MANAGE_JOBS",
  "MANAGE_STAGES",
  "SCHEDULE_INTERVIEWS",
  "PREPARE_OFFERS",
  "VIEW_ANALYTICS",
]);

export async function updateTeamMemberPermissions({ user, memberId, teamRole, permissions }) {
  const { companyId, instituteId } = resolveRecruiterContext(user);
  const actingMembership = await tbl_recruiter_company_membership.findOne({
    user_id: user._id || user.id,
    company_id: companyId,
    institute_id: instituteId,
    status: "ACTIVE",
  });
  if (!actingMembership || actingMembership.team_role !== "COMPANY_ADMIN") {
    throw createHttpError(403, "Only an active COMPANY_ADMIN can update recruiter team permissions");
  }

  const member = await tbl_recruiter_company_membership.findOne({
    _id: memberId,
    company_id: companyId,
    institute_id: instituteId,
  });
  if (!member) throw createHttpError(404, "Team member not found in your company");
  if (teamRole) member.team_role = teamRole;
  if (Array.isArray(permissions)) {
    const invalid = permissions.filter((p) => !ASSIGNABLE_RECRUITER_PERMISSIONS.has(p));
    if (invalid.length > 0) {
      throw createHttpError(400, `Unsupported recruiter permissions: ${invalid.join(", ")}`);
    }
    member.permissions = permissions;
  }
  await member.save();
  await logRecruiterActivity({
    companyId,
    instituteId,
    actorUserId: user._id || user.id,
    action: "TEAM_PERMISSIONS_UPDATED",
    targetType: "RecruiterCompanyMembership",
    targetId: String(member._id),
    details: { teamRole: member.team_role, permissions: member.permissions },
  });
  return member;
}

export async function getRecruiterAnalytics({ user }) {
  const { companyId, instituteId } = resolveRecruiterContext(user);
  const totalActions = await tbl_recruiter_activity_log.countDocuments({ company_id: companyId, institute_id: instituteId });
  return {
    company_id: companyId,
    institute_id: instituteId,
    totalActions,
    note: "Company-side recruitment analytics; official placement confirmations remain governed by institutional TPO workflows.",
  };
}
