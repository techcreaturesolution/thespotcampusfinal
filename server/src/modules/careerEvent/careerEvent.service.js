import mongoose from "mongoose";
import tbl_audit_log from "../audit/auditLog.model.js";
import tbl_student from "../student/student.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import { normalizeRole } from "../../rbac/roleRegistry.js";
import { tbl_career_event, tbl_career_event_registration } from "./careerEvent.model.js";

const MANAGER_ROLES = new Set(["Super Admin", "TPO / Placement Officer", "College Admin", "Academic & Training Coordinator"]);

function isManagerRole(role) {
  const canonical = normalizeRole(role);
  return Boolean(canonical && MANAGER_ROLES.has(canonical));
}

function isSuperAdmin(role) {
  return normalizeRole(role) === "Super Admin";
}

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
  if (!isSuperAdmin(actor.role) && !inst) {
    throw httpError(403, "Institute scope is required");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function writeAuditSafe({ actor, action, targetId, details = {} }) {
  if (!isModelActive(tbl_audit_log, "create")) return;
  try {
    await tbl_audit_log.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "SYSTEM",
      action,
      entity_type: "CAREER_EVENT",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking audit
  }
}

export async function createCareerEvent(payload = {}, actor = {}) {
  if (!actor || !isManagerRole(actor.role)) {
    throw httpError(403, "Only Admin, TPO, College, or Academic & Training Coordinator can create career events");
  }
  const instituteId = isSuperAdmin(actor.role) && payload.institute_id
    ? toObjectId(payload.institute_id, "institute_id")
    : resolveActorInstitute(actor);

  const title = String(payload.title || "").trim();
  if (!title) throw httpError(400, "Event title is required");

  const event = await tbl_career_event.create({
    institute_id: instituteId,
    created_by: toObjectId(actor.userId, "user_id"),
    title,
    description: String(payload.description || "").trim(),
    category: String(payload.category || "CAREER_FAIR").trim(),
    status: "DRAFT",
    event_date: payload.event_date ? new Date(payload.event_date) : new Date(),
    start_time: payload.start_time || "10:00",
    end_time: payload.end_time || "13:00",
    registration_open_at: payload.registration_open_at ? new Date(payload.registration_open_at) : null,
    registration_close_at: payload.registration_close_at ? new Date(payload.registration_close_at) : null,
    venue: String(payload.venue || "").trim(),
    online_meeting_url: String(payload.online_meeting_url || "").trim(),
    capacity: Math.max(1, Number(payload.capacity || 100)),
    waitlist_enabled: payload.waitlist_enabled !== undefined ? Boolean(payload.waitlist_enabled) : true,
    visibility: payload.visibility || "INSTITUTE",
    eligibility: payload.eligibility || {},
    organizers: Array.isArray(payload.organizers) ? payload.organizers : [],
    companies: Array.isArray(payload.companies) ? payload.companies : [],
    approval_history: [{ action: "CREATED", actor_id: actor.userId, actor_role: actor.role, timestamp: new Date() }],
  });

  await writeAuditSafe({ actor, action: "CAREER_EVENT_CREATED", targetId: event._id, details: { title } });
  return { event };
}

export async function updateCareerEventStatus(eventId, status, actor = {}) {
  if (!actor || !isManagerRole(actor.role)) {
    throw httpError(403, "Only authorized institutional users can change event status");
  }
  if (!["DRAFT", "PUBLISHED", "CANCELLED", "ARCHIVED"].includes(status)) {
    throw httpError(400, "Invalid event status");
  }
  const eId = toObjectId(eventId, "event_id");
  const event = await tbl_career_event.findById(eId);
  if (!event) throw httpError(404, "Career event not found");

  if (!isSuperAdmin(actor.role) && String(event.institute_id) !== String(resolveActorInstitute(actor))) {
    throw httpError(403, "Cross-institution event access denied");
  }

  event.status = status;
  event.approval_history.push({ action: status, actor_id: actor.userId, actor_role: actor.role, timestamp: new Date() });
  await event.save();

  await writeAuditSafe({ actor, action: `CAREER_EVENT_${status}`, targetId: eId });
  return { event };
}

export async function listCareerEvents(query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const filter = {};
  const isStudent = normalizeRole(actor.role) === "Student";
  if (isStudent) {
    filter.status = "PUBLISHED";
    if (actor.instituteId) filter.institute_id = toObjectId(actor.instituteId, "institute_id");
  } else if (!isSuperAdmin(actor.role)) {
    filter.institute_id = resolveActorInstitute(actor);
  } else if (query.institute_id) {
    filter.institute_id = toObjectId(query.institute_id, "institute_id");
  }

  if (query.category) filter.category = String(query.category);
  if (query.status && !isStudent) filter.status = String(query.status);

  const events = isModelActive(tbl_career_event, "find")
    ? await resolveQuery(tbl_career_event.find(filter).sort({ event_date: 1 }).limit(50))
    : [];
  return { events: events || [] };
}

export async function registerForCareerEvent(eventId, actor = {}) {
  if (!actor || actor.role !== "Student") {
    throw httpError(403, "Only authenticated students can register for career events");
  }
  const studentId = toObjectId(actor.userId, "student_id");
  const eId = toObjectId(eventId, "event_id");
  const event = await resolveQuery(tbl_career_event.findById(eId));
  if (!event) throw httpError(404, "Career event not found");
  if (event.status !== "PUBLISHED") throw httpError(400, "Event is not open for registration");
  if (actor.instituteId && String(event.institute_id) !== String(actor.instituteId)) {
    throw httpError(403, "Cross-institution event registration denied");
  }
  if (event.registration_close_at && new Date() > new Date(event.registration_close_at)) {
    throw httpError(400, "Registration deadline has passed");
  }

  // Backend eligibility check
  const stu = isModelActive(tbl_student, "findById")
    ? await resolveQuery(tbl_student.findById(studentId).select("academic_batch academic_year student_total_backlog"))
    : null;
  if (event.eligibility?.batches?.length > 0 && stu?.academic_batch && !event.eligibility.batches.includes(stu.academic_batch)) {
    throw httpError(403, "You do not meet the batch eligibility criteria for this event");
  }
  if (event.eligibility?.max_backlogs !== undefined && stu?.student_total_backlog !== undefined) {
    if (Number(stu.student_total_backlog) > Number(event.eligibility.max_backlogs)) {
      throw httpError(403, "You do not meet the backlog eligibility criteria for this event");
    }
  }

  const existing = isModelActive(tbl_career_event_registration, "findOne")
    ? await resolveQuery(tbl_career_event_registration.findOne({ event_id: eId, student_id: studentId }))
    : null;
  if (existing && existing.status !== "CANCELLED") {
    throw httpError(409, "Already registered for this career event");
  }

  const activeCount = isModelActive(tbl_career_event_registration, "countDocuments")
    ? await tbl_career_event_registration.countDocuments({ event_id: eId, status: "REGISTERED" })
    : 0;

  let regStatus = "REGISTERED";
  if (activeCount >= Number(event.capacity || 100)) {
    if (!event.waitlist_enabled) throw httpError(400, "Event capacity reached");
    regStatus = "WAITLISTED";
  }

  const registration = await tbl_career_event_registration.create({
    event_id: eId,
    student_id: studentId,
    institute_id: event.institute_id,
    status: regStatus,
    registered_at: new Date(),
  });

  return { registration };
}

export async function cancelCareerEventRegistration(eventId, actor = {}) {
  if (!actor || actor.role !== "Student") throw httpError(403, "Only students can cancel their registration");
  const studentId = toObjectId(actor.userId, "student_id");
  const eId = toObjectId(eventId, "event_id");

  const updated = await resolveQuery(
    tbl_career_event_registration.findOneAndUpdate(
      { event_id: eId, student_id: studentId, status: { $in: ["REGISTERED", "WAITLISTED"] } },
      { $set: { status: "CANCELLED", cancelled_at: new Date() } },
      { new: true }
    )
  );
  if (!updated) throw httpError(404, "Active registration not found");
  return { registration: updated };
}

export async function listEventRegistrations(eventId, actor = {}) {
  if (!actor || !isManagerRole(actor.role)) {
    throw httpError(403, "Only authorized institutional users can view event registrations");
  }
  const eId = toObjectId(eventId, "event_id");
  const event = await resolveQuery(tbl_career_event.findById(eId));
  if (!event) throw httpError(404, "Career event not found");
  if (!isSuperAdmin(actor.role) && String(event.institute_id) !== String(resolveActorInstitute(actor))) {
    throw httpError(403, "Cross-institution access denied");
  }

  const registrations = await resolveQuery(
    tbl_career_event_registration.find({ event_id: eId }).sort({ registered_at: 1 }).limit(500)
  );
  return { registrations: registrations || [] };
}

export async function markEventAttendance(eventId, records = [], actor = {}) {
  if (!actor || !isManagerRole(actor.role)) {
    throw httpError(403, "Only authorized organizers can mark attendance");
  }
  const eId = toObjectId(eventId, "event_id");
  const event = await resolveQuery(tbl_career_event.findById(eId));
  if (!event) throw httpError(404, "Career event not found");
  if (!isSuperAdmin(actor.role) && String(event.institute_id) !== String(resolveActorInstitute(actor))) {
    throw httpError(403, "Cross-institution attendance modification denied");
  }

  let updatedCount = 0;
  for (const r of records || []) {
    if (!["ATTENDED", "ABSENT"].includes(r.status)) continue;
    await tbl_career_event_registration.updateOne(
      { event_id: eId, student_id: toObjectId(r.student_id, "student_id") },
      { $set: { status: r.status, attendance_marked_at: new Date(), attendance_marked_by: toObjectId(actor.userId, "user_id") } }
    );
    updatedCount += 1;
  }

  await writeAuditSafe({ actor, action: "CAREER_EVENT_ATTENDANCE_MARKED", targetId: eId, details: { updatedCount } });
  return { updated_count: updatedCount };
}

export async function submitEventFeedback(eventId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const eId = toObjectId(eventId, "event_id");

  if (actor.role === "Student") {
    const studentId = toObjectId(actor.userId, "student_id");
    const reg = await tbl_career_event_registration.findOne({ event_id: eId, student_id: studentId });
    if (!reg) throw httpError(404, "Registration not found for this event");
    reg.student_feedback = {
      rating: Math.min(5, Math.max(1, Number(payload.rating || 5))),
      usefulness: String(payload.usefulness || "Helpful"),
      comments: String(payload.comments || "").trim().slice(0, 1000),
      submitted_at: new Date(),
    };
    await reg.save();
    return { feedback: reg.student_feedback };
  }

  if (!isManagerRole(actor.role)) throw httpError(403, "Unauthorized feedback submission");
  const event = await tbl_career_event.findById(eId);
  if (!event) throw httpError(404, "Career event not found");
  event.organizer_feedback = {
    participation_summary: String(payload.participation_summary || ""),
    completion_status: String(payload.completion_status || "COMPLETED"),
    observations: String(payload.observations || ""),
  };
  await event.save();
  return { organizer_feedback: event.organizer_feedback };
}

export async function getEventOutcomeReport(eventId, actor = {}) {
  const { registrations } = await listEventRegistrations(eventId, actor);
  return {
    total_registrations: registrations.length,
    registered: registrations.filter((r) => r.status === "REGISTERED").length,
    waitlisted: registrations.filter((r) => r.status === "WAITLISTED").length,
    attended: registrations.filter((r) => r.status === "ATTENDED").length,
    absent: registrations.filter((r) => r.status === "ABSENT").length,
    cancelled: registrations.filter((r) => r.status === "CANCELLED").length,
  };
}
