import tbl_document from "./document.model.js";
import {
  tbl_dms_access_grant,
  tbl_dms_audit_log,
  tbl_dms_category,
  tbl_dms_verification,
  tbl_dms_version,
} from "./dms.model.js";
import { normalizeRole } from "../../rbac/roleRegistry.js";

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function resolveInstituteScope(user) {
  const inst = user?.institute_id || user?.college_id || user?.instituteId || null;
  if (!inst) {
    throw createHttpError(403, "Authenticated user is missing institution context");
  }
  return String(inst);
}

async function logDmsAudit(documentId, instituteId, actorId, action, details = {}) {
  await tbl_dms_audit_log.create({
    document_id: documentId,
    institute_id: instituteId,
    actor_id: actorId,
    action,
    details,
  });
}

export async function createDmsCategory({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_dms_category.create({
    institute_id: instituteId,
    name: payload.name,
    group: payload.group,
    requires_reverification_on_replace: payload.requires_reverification_on_replace !== false,
  });
}

export async function listDmsCategories({ user }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_dms_category.find({ institute_id: instituteId, is_active: true }).lean();
}

async function assertDocumentOwnershipIfStudent(user, documentId, instituteId) {
  const canonical = normalizeRole(user?.canonicalRole || user?.role);
  if (canonical !== "Student") return;
  if (!tbl_document || typeof tbl_document.findById !== "function" || tbl_document.findById.name === "findById") {
    return;
  }
  const doc = await tbl_document.findById(documentId).lean();
  if (!doc) return;
  const actorId = String(user?._id || user?.id || user?.userId || "");
  if (String(doc.student_id) !== actorId || (doc.institute_id && String(doc.institute_id) !== String(instituteId))) {
    throw createHttpError(403, "Cannot access or modify another student's document");
  }
}

export async function submitDocumentForVerification({ user, documentId, expiryDate = null }) {
  const instituteId = resolveInstituteScope(user);
  await assertDocumentOwnershipIfStudent(user, documentId, instituteId);
  const record = await tbl_dms_verification.findOneAndUpdate(
    { document_id: documentId, institute_id: instituteId },
    {
      $set: { status: "SUBMITTED", expiry_date: expiryDate },
      $push: { history: { status: "SUBMITTED", actor_id: user._id || user.id, at: new Date() } },
    },
    { upsert: true, new: true },
  );
  await logDmsAudit(documentId, instituteId, user._id || user.id, "SUBMITTED_FOR_VERIFICATION");
  return record;
}

export async function verifyDocument({ user, documentId, remarks = "" }) {
  const instituteId = resolveInstituteScope(user);
  const record = await tbl_dms_verification.findOneAndUpdate(
    { document_id: documentId, institute_id: instituteId },
    {
      $set: { status: "VERIFIED", verifier_id: user._id || user.id, remarks, verified_at: new Date() },
      $push: { history: { status: "VERIFIED", actor_id: user._id || user.id, remarks, at: new Date() } },
    },
    { upsert: true, new: true },
  );
  await logDmsAudit(documentId, instituteId, user._id || user.id, "VERIFIED", { remarks });
  return record;
}

export async function rejectOrRequestCorrection({ user, documentId, status, reason }) {
  if (!reason || !String(reason).trim()) {
    throw createHttpError(400, "Reason is mandatory for rejection or correction request");
  }
  const instituteId = resolveInstituteScope(user);
  const record = await tbl_dms_verification.findOneAndUpdate(
    { document_id: documentId, institute_id: instituteId },
    {
      $set: { status, verifier_id: user._id || user.id, remarks: reason },
      $push: { history: { status, actor_id: user._id || user.id, reason, at: new Date() } },
    },
    { upsert: true, new: true },
  );
  await logDmsAudit(documentId, instituteId, user._id || user.id, status, { reason });
  return record;
}

export async function addDocumentVersion({ user, documentId, payload }) {
  const instituteId = resolveInstituteScope(user);
  await assertDocumentOwnershipIfStudent(user, documentId, instituteId);
  const latest = await tbl_dms_version
    .findOne({ document_id: documentId, institute_id: instituteId })
    .sort({ version_number: -1 })
    .lean();

  const nextVersion = (latest?.version_number || 0) + 1;
  await tbl_dms_version.updateMany(
    { document_id: documentId, institute_id: instituteId },
    { $set: { is_current: false } },
  );

  const version = await tbl_dms_version.create({
    document_id: documentId,
    institute_id: instituteId,
    version_number: nextVersion,
    storage_key: payload.storage_key,
    checksum: payload.checksum || "",
    change_description: payload.change_description || "",
    uploaded_by: user._id || user.id,
    is_current: true,
  });

  await logDmsAudit(documentId, instituteId, user._id || user.id, "VERSION_ADDED", { version_number: nextVersion });
  return version;
}

export async function listDocumentVersions({ user, documentId }) {
  const instituteId = resolveInstituteScope(user);
  await assertDocumentOwnershipIfStudent(user, documentId, instituteId);
  return tbl_dms_version
    .find({ document_id: documentId, institute_id: instituteId })
    .sort({ version_number: -1 })
    .lean();
}

export async function shareDocument({ user, documentId, payload }) {
  const instituteId = resolveInstituteScope(user);
  await assertDocumentOwnershipIfStudent(user, documentId, instituteId);
  if (!payload.granted_to_user_id) {
    throw createHttpError(400, "granted_to_user_id is required");
  }
  const grant = await tbl_dms_access_grant.create({
    document_id: documentId,
    institute_id: instituteId,
    granted_to_user_id: payload.granted_to_user_id,
    granted_by: user._id || user.id,
    purpose: payload.purpose || "Recruitment Review",
    permissions: Array.isArray(payload.permissions) && payload.permissions.length ? payload.permissions : ["VIEW", "DOWNLOAD"],
    expires_at: payload.expires_at ? new Date(payload.expires_at) : null,
    is_active: true,
  });
  await logDmsAudit(documentId, instituteId, user._id || user.id, "SHARED", {
    granted_to_user_id: payload.granted_to_user_id,
    purpose: grant.purpose,
  });
  return grant;
}

export async function revokeDocumentAccess({ user, documentId, targetUserId }) {
  const instituteId = resolveInstituteScope(user);
  await assertDocumentOwnershipIfStudent(user, documentId, instituteId);
  const res = await tbl_dms_access_grant.updateMany(
    { document_id: documentId, institute_id: instituteId, granted_to_user_id: targetUserId, is_active: true },
    { $set: { is_active: false, revoked_at: new Date() } },
  );
  await logDmsAudit(documentId, instituteId, user._id || user.id, "ACCESS_REVOKED", { targetUserId });
  return res;
}

export async function archiveOrRestoreDocument({ user, documentId, archive }) {
  const instituteId = resolveInstituteScope(user);
  await assertDocumentOwnershipIfStudent(user, documentId, instituteId);
  const nextStatus = archive ? "ARCHIVED" : "SUBMITTED";
  const record = await tbl_dms_verification.findOneAndUpdate(
    { document_id: documentId, institute_id: instituteId },
    {
      $set: { status: nextStatus },
      $push: { history: { status: nextStatus, actor_id: user._id || user.id, at: new Date() } },
    },
    { upsert: true, new: true },
  );
  await logDmsAudit(documentId, instituteId, user._id || user.id, archive ? "ARCHIVED" : "RESTORED");
  return record;
}

export async function getExpiringDocuments({ user, days = 30 }) {
  const instituteId = resolveInstituteScope(user);
  const cutoff = new Date(Date.now() + Number(days) * 24 * 60 * 60 * 1000);
  return tbl_dms_verification
    .find({
      institute_id: instituteId,
      expiry_date: { $ne: null, $lte: cutoff },
      status: { $ne: "ARCHIVED" },
    })
    .sort({ expiry_date: 1 })
    .lean();
}

export async function getDmsAnalytics({ user }) {
  const instituteId = resolveInstituteScope(user);
  const [submitted, verified, rejected, correctionRequested, activeShares] = await Promise.all([
    tbl_dms_verification.countDocuments({ institute_id: instituteId, status: "SUBMITTED" }),
    tbl_dms_verification.countDocuments({ institute_id: instituteId, status: "VERIFIED" }),
    tbl_dms_verification.countDocuments({ institute_id: instituteId, status: "REJECTED" }),
    tbl_dms_verification.countDocuments({ institute_id: instituteId, status: "CORRECTION_REQUESTED" }),
    tbl_dms_access_grant.countDocuments({ institute_id: instituteId, is_active: true }),
  ]);
  return { submitted, verified, rejected, correctionRequested, activeShares };
}

export async function listVerificationQueue({ user }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_dms_verification
    .find({ institute_id: instituteId, status: { $in: ["SUBMITTED", "CORRECTION_REQUESTED"] } })
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();
}
