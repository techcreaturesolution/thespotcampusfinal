import {
  tbl_eam_access_policy,
  tbl_eam_access_review,
  tbl_eam_audit_log,
  tbl_eam_delegation,
  tbl_eam_role_permission,
} from "./enterpriseAccess.model.js";

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function resolveInstituteScope(user) {
  if (String(user?.role || "").toLowerCase() === "superadmin") {
    return user?.institute_id || user?.college_id || null;
  }
  const inst = user?.institute_id || user?.college_id || user?.instituteId || null;
  if (!inst) {
    throw createHttpError(403, "Authenticated user is missing institution context");
  }
  return String(inst);
}

async function logEamAudit({ instituteId = null, actorId, action, targetId = "", outcome = "SUCCESS", details = {} }) {
  await tbl_eam_audit_log.create({
    institute_id: instituteId,
    actor_id: actorId,
    action,
    target_id: targetId,
    outcome,
    details,
  });
}

export async function listRolePermissions({ user }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_eam_role_permission.find({ institute_id: instituteId }).lean();
}

export async function upsertRolePermissions({ user, roleName, permissions = [] }) {
  if (String(roleName).toLowerCase() === "superadmin" && String(user?.role || "").toLowerCase() !== "superadmin") {
    throw createHttpError(403, "Only SuperAdmin can modify SuperAdmin role permissions");
  }
  const instituteId = resolveInstituteScope(user);
  const doc = await tbl_eam_role_permission.findOneAndUpdate(
    { institute_id: instituteId, role_name: roleName },
    { $set: { permissions, updated_by: user._id || user.id } },
    { upsert: true, new: true },
  );
  await logEamAudit({
    instituteId,
    actorId: user._id || user.id,
    action: "ROLE_PERMISSIONS_UPDATED",
    targetId: roleName,
    details: { permissions },
  });
  return doc;
}

export async function getAccessPolicies({ user }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_eam_access_policy.find({ institute_id: instituteId }).sort({ version: -1 }).lean();
}

export async function createAccessPolicy({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const latest = await tbl_eam_access_policy.findOne({ institute_id: instituteId }).sort({ version: -1 }).lean();
  const nextVersion = (latest?.version || 0) + 1;

  const policy = await tbl_eam_access_policy.create({
    institute_id: instituteId,
    version: nextVersion,
    mfa_required_roles: Array.isArray(payload.mfa_required_roles) ? payload.mfa_required_roles : ["SuperAdmin", "Admin"],
    session_timeout_minutes: Math.max(15, Number(payload.session_timeout_minutes || 480)),
    idle_timeout_minutes: Math.max(5, Number(payload.idle_timeout_minutes || 60)),
    invitation_expiry_hours: Math.max(1, Number(payload.invitation_expiry_hours || 72)),
    updated_by: user._id || user.id,
  });

  await logEamAudit({
    instituteId,
    actorId: user._id || user.id,
    action: "ACCESS_POLICY_CREATED",
    targetId: String(policy._id),
    details: { version: nextVersion },
  });
  return policy;
}

export async function createDelegation({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const expiresAt = new Date(payload.expires_at);
  if (Number.isNaN(expiresAt.getTime()) || expiresAt <= new Date()) {
    throw createHttpError(400, "Valid future expires_at timestamp is required for temporary delegation");
  }
  if (!payload.reason || !String(payload.reason).trim()) {
    throw createHttpError(400, "Delegation reason is mandatory");
  }

  const delegation = await tbl_eam_delegation.create({
    institute_id: instituteId,
    grantor_id: user._id || user.id,
    grantee_id: payload.grantee_id,
    scopes: Array.isArray(payload.scopes) ? payload.scopes : [],
    reason: payload.reason,
    expires_at: expiresAt,
    status: "ACTIVE",
  });

  await logEamAudit({
    instituteId,
    actorId: user._id || user.id,
    action: "DELEGATION_GRANTED",
    targetId: String(delegation._id),
    details: { grantee_id: payload.grantee_id, expires_at: expiresAt },
  });
  return delegation;
}

export async function revokeDelegation({ user, delegationId }) {
  const instituteId = resolveInstituteScope(user);
  const delegation = await tbl_eam_delegation.findOneAndUpdate(
    { _id: delegationId, institute_id: instituteId },
    { $set: { status: "REVOKED", revoked_by: user._id || user.id } },
    { new: true },
  );
  if (!delegation) throw createHttpError(404, "Delegation not found");
  await logEamAudit({
    instituteId,
    actorId: user._id || user.id,
    action: "DELEGATION_REVOKED",
    targetId: String(delegation._id),
  });
  return delegation;
}

export async function listDelegations({ user }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_eam_delegation.find({ institute_id: instituteId }).sort({ createdAt: -1 }).lean();
}

export async function createAccessReview({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const review = await tbl_eam_access_review.create({
    institute_id: instituteId,
    target_user_id: payload.target_user_id,
    reviewer_id: user._id || user.id,
    decision: payload.decision,
    reason: payload.reason || "",
  });
  await logEamAudit({
    instituteId,
    actorId: user._id || user.id,
    action: "ACCESS_REVIEW_RECORDED",
    targetId: String(payload.target_user_id),
    details: { decision: payload.decision },
  });
  return review;
}

export async function listAccessReviews({ user }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_eam_access_review.find({ institute_id: instituteId }).sort({ createdAt: -1 }).lean();
}

export async function listEamAuditLogs({ user }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_eam_audit_log.find({ institute_id: instituteId }).sort({ createdAt: -1 }).limit(100).lean();
}
