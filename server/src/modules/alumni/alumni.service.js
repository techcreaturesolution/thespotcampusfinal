import mongoose from "mongoose";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  tbl_alumni_connection,
  tbl_alumni_mentorship,
  tbl_alumni_profile,
  tbl_alumni_referral,
} from "./alumni.model.js";

const VERIFIER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isModelActive(model, method = "find") {
  if (!model || typeof model[method] !== "function") return false;
  if (model[method].name !== method) return true;
  return mongoose.connection.readyState === 1;
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

function resolveActorInstitute(actor = {}) {
  const inst = actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && !inst) throw httpError(403, "Institute scope is required");
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function writeAuditSafe({ actor, action, targetId, details = {} }) {
  if (!isModelActive(tbl_audit_log, "create")) return;
  try {
    await tbl_audit_log.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "SYSTEM",
      action,
      entity_type: "ALUMNI",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

export async function registerAlumni(payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const isStaff = VERIFIER_ROLES.has(actor.role);
  const userId = isStaff
    ? (payload.user_id ? toObjectId(payload.user_id, "user_id") : new mongoose.Types.ObjectId())
    : toObjectId(actor.userId, "user_id");
  const instituteId = resolveActorInstitute(actor);

  if (!isStaff) {
    const existing = isModelActive(tbl_alumni_profile, "findOne")
      ? await resolveQuery(tbl_alumni_profile.findOne({ user_id: userId }))
      : null;
    if (existing) throw httpError(409, "Alumni profile already exists for this user");
  }

  const fullName = String(payload.full_name || "").trim();
  if (!fullName) throw httpError(400, "Full name is required");

  const initialStatus = isStaff && payload.auto_verify !== false ? "VERIFIED" : "PENDING_VERIFICATION";
  const profile = await tbl_alumni_profile.create({
    user_id: userId,
    student_id: actor.role === "Student" ? userId : null,
    institute_id: instituteId,
    full_name: fullName,
    department: String(payload.department || ""),
    branch: String(payload.branch || ""),
    degree: String(payload.degree || ""),
    graduation_year: payload.graduation_year ? Number(payload.graduation_year) : null,
    passing_batch: String(payload.passing_batch || ""),
    current_role: String(payload.current_role || ""),
    current_company: String(payload.current_company || ""),
    current_location: String(payload.current_location || ""),
    is_mentor: Boolean(payload.is_mentor),
    bio: String(payload.bio || ""),
    verification_status: initialStatus,
    verification_history: [
      {
        status: initialStatus,
        timestamp: new Date(),
        remarks: isStaff ? "Added and verified by institutional coordinator" : "Submitted for institutional review",
      },
    ],
  });

  await writeAuditSafe({ actor, action: "ALUMNI_REGISTERED", targetId: profile._id });
  return { profile };
}

export async function verifyAlumniProfile(alumniId, payload = {}, actor = {}) {
  if (!actor || !VERIFIER_ROLES.has(actor.role)) {
    throw httpError(403, "Only authorized institutional users can verify alumni profiles");
  }
  const status = String(payload.status || "").toUpperCase();
  if (!["VERIFIED", "REJECTED", "REQUIRES_INFO", "SUSPENDED"].includes(status)) {
    throw httpError(400, "Invalid verification status");
  }
  const aId = toObjectId(alumniId, "alumni_id");
  const profile = await tbl_alumni_profile.findById(aId);
  if (!profile) throw httpError(404, "Alumni profile not found");
  if (actor.role !== "Admin" && String(profile.institute_id) !== String(resolveActorInstitute(actor))) {
    throw httpError(403, "Cross-institution alumni verification denied");
  }

  profile.verification_status = status;
  profile.verification_history.push({
    status,
    verified_by: actor.userId,
    remarks: String(payload.remarks || ""),
    timestamp: new Date(),
  });
  await profile.save();

  await writeAuditSafe({ actor, action: `ALUMNI_${status}`, targetId: aId });
  return { profile };
}

export async function searchAlumniDirectory(query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const filter = {};
  if (actor.role !== "Admin") {
    filter.institute_id = resolveActorInstitute(actor);
  } else if (query.institute_id) {
    filter.institute_id = toObjectId(query.institute_id, "institute_id");
  }

  if (!VERIFIER_ROLES.has(actor.role)) {
    filter.verification_status = "VERIFIED";
    filter.visibility = { $ne: "PRIVATE" };
  } else if (query.verification_status) {
    filter.verification_status = String(query.verification_status);
  }

  if (query.graduation_year) filter.graduation_year = Number(query.graduation_year);
  if (query.is_mentor === "true") filter.is_mentor = true;

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(50, Math.max(1, Number(query.limit || 20)));

  const rows = isModelActive(tbl_alumni_profile, "find")
    ? await resolveQuery(tbl_alumni_profile.find(filter).sort({ graduation_year: -1 }).limit(100))
    : [];

  const sanitized = (rows || []).map((r) => ({
    _id: r._id,
    full_name: r.full_name,
    department: r.department,
    branch: r.branch,
    graduation_year: r.graduation_year,
    current_location: r.current_location,
    is_mentor: r.is_mentor,
    mentor_expertise: r.mentor_expertise,
    verification_status: r.verification_status,
    professional_email: r.hide_contact_details && !VERIFIER_ROLES.has(actor.role) ? undefined : r.professional_email,
  }));

  return {
    alumni: sanitized.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, total: sanitized.length },
  };
}

export async function requestMentorship(mentorAlumniId, payload = {}, actor = {}) {
  if (!actor || actor.role !== "Student") throw httpError(403, "Only students can request alumni mentorship");
  const mId = toObjectId(mentorAlumniId, "mentor_alumni_id");
  const mentor = await resolveQuery(tbl_alumni_profile.findById(mId));
  if (!mentor || mentor.verification_status !== "VERIFIED" || !mentor.is_mentor) {
    throw httpError(400, "Selected alumni is not an active verified mentor");
  }
  if (actor.instituteId && String(mentor.institute_id) !== String(actor.instituteId)) {
    throw httpError(403, "Cross-institution mentorship request denied");
  }

  const reqDoc = await tbl_alumni_mentorship.create({
    mentor_alumni_id: mId,
    mentee_student_id: toObjectId(actor.userId, "student_id"),
    institute_id: mentor.institute_id,
    topic: String(payload.topic || "Career Guidance").trim(),
    status: "REQUESTED",
  });
  return { mentorship: reqDoc };
}

export async function submitJobReferral(payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const profile = await resolveQuery(tbl_alumni_profile.findOne({ user_id: toObjectId(actor.userId, "user_id") }));
  if (!profile || profile.verification_status !== "VERIFIED") {
    throw httpError(403, "Only verified alumni can submit job referrals");
  }

  const referral = await tbl_alumni_referral.create({
    alumni_id: profile._id,
    institute_id: profile.institute_id,
    company_name: String(payload.company_name || "").trim(),
    job_title: String(payload.job_title || "").trim(),
    job_description: String(payload.job_description || "").trim(),
    application_deadline: payload.application_deadline ? new Date(payload.application_deadline) : null,
    status: "PENDING_TPO_REVIEW",
  });
  return { referral };
}

export async function reviewJobReferral(referralId, status, actor = {}) {
  if (!actor || !VERIFIER_ROLES.has(actor.role)) {
    throw httpError(403, "Only TPO or Admin can approve or reject alumni referrals");
  }
  if (!["APPROVED", "REJECTED"].includes(status)) throw httpError(400, "Invalid referral status");
  const rId = toObjectId(referralId, "referral_id");
  const ref = await tbl_alumni_referral.findById(rId);
  if (!ref) throw httpError(404, "Referral not found");
  if (actor.role !== "Admin" && String(ref.institute_id) !== String(resolveActorInstitute(actor))) {
    throw httpError(403, "Cross-institution referral review denied");
  }
  ref.status = status;
  await ref.save();
  return { referral: ref };
}

export async function getAlumniAnalytics(actor = {}) {
  if (!actor || !VERIFIER_ROLES.has(actor.role)) {
    throw httpError(403, "Only authorized institutional users can view alumni analytics");
  }
  const instId = actor.role === "Admin" ? null : resolveActorInstitute(actor);
  const filter = instId ? { institute_id: instId } : {};

  const [profiles, referrals] = await Promise.all([
    isModelActive(tbl_alumni_profile, "find") ? resolveQuery(tbl_alumni_profile.find(filter).select("verification_status is_mentor")) : [],
    isModelActive(tbl_alumni_referral, "find") ? resolveQuery(tbl_alumni_referral.find(filter).select("status")) : [],
  ]);

  return {
    total_alumni: (profiles || []).length,
    verified_alumni: (profiles || []).filter((p) => p.verification_status === "VERIFIED").length,
    pending_verification: (profiles || []).filter((p) => p.verification_status === "PENDING_VERIFICATION").length,
    active_mentors: (profiles || []).filter((p) => p.verification_status === "VERIFIED" && p.is_mentor).length,
    total_referrals: (referrals || []).length,
  };
}
