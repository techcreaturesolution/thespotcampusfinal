import crypto from "node:crypto";
import mongoose from "mongoose";
import {
  CALENDAR_EVENT_STATUSES,
  CALENDAR_EVENT_TYPES,
  tbl_trainer_profile,
  tbl_training_batch,
  tbl_training_calendar_event,
  tbl_training_enrollment,
  tbl_training_session,
} from "./training.model.js";
import tbl_assignment, { MODULE_SCOPE } from "../assignment/assignment.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_notification from "../notifications/notification.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import {
  cancelPendingTrainingRemindersByEntity,
  dispatchTrainingNotification,
  scheduleTrainingEventReminders,
} from "./trainingNotification.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);
const COORDINATOR_ROLES = new Set(["Admin", "TPO", "College"]);
const ACTIVE_ENROLLMENT_STATUSES = ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"];

function httpError(statusCode, message, code = null, details = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  if (details) err.details = details;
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

function resolveScope(actor = {}, payload = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!MANAGER_ROLES.has(actor.role) && actor.role !== "Student") {
    throw httpError(403, "Unauthorized calendar access");
  }
  const inst = payload.institute_id || payload.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && actor.role !== "Student" && !inst) {
    throw httpError(403, "Institute scope is not configured");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function sendNotificationSafe({ userId, title, message, meta = {} }) {
  if (!userId || !isModelActive(tbl_notification, "create")) return;
  try {
    await tbl_notification.create({ user_id: userId, title, message, type: "INFO", metadata: meta });
  } catch {
    // Non-blocking
  }
}

async function writeAuditSafe({ actor, action, targetId, details = {} }) {
  if (!isModelActive(tbl_audit_log, "create")) return;
  try {
    await tbl_audit_log.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "SYSTEM",
      action,
      entity_type: "TRAINING_CALENDAR",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

export async function checkCalendarConflicts({
  instituteId = null,
  trainerId = null,
  batchId = null,
  venue = "",
  startDatetime,
  endDatetime,
  excludeEventId = null,
}) {
  const start = new Date(startDatetime);
  const end = new Date(endDatetime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw httpError(400, "Valid start_datetime and end_datetime (end > start) are required");
  }

  const conflicts = [];

  // Trainer availability check
  if (trainerId && isModelActive(tbl_trainer_profile, "findOne")) {
    const tProfile = await resolveQuery(
      tbl_trainer_profile.findOne({ $or: [{ _id: trainerId }, { user_id: trainerId }] }),
    );
    if (tProfile && (tProfile.status === "INACTIVE" || tProfile.is_available === false)) {
      conflicts.push({
        type: "TRAINER_UNAVAILABLE",
        message: `Trainer "${tProfile.full_name || trainerId}" is currently unavailable`,
      });
    }
  }

  // Overlapping calendar events
  if (isModelActive(tbl_training_calendar_event, "find")) {
    const filter = {
      event_status: { $ne: "CANCELLED" },
      start_datetime: { $lt: end },
      end_datetime: { $gt: start },
      ...(instituteId ? { institute_id: instituteId } : {}),
    };
    if (excludeEventId) filter._id = { $ne: excludeEventId };
    const overlapping = await resolveQuery(tbl_training_calendar_event.find(filter));
    for (const ev of overlapping) {
      if (trainerId && ev.trainer_id && String(ev.trainer_id) === String(trainerId)) {
        conflicts.push({ type: "TRAINER_CONFLICT", event_id: String(ev._id), title: ev.title });
      }
      if (batchId && ev.batch_id && String(ev.batch_id) === String(batchId)) {
        conflicts.push({ type: "BATCH_CONFLICT", event_id: String(ev._id), title: ev.title });
      }
      if (venue && ev.venue && ev.venue.trim().toLowerCase() === venue.trim().toLowerCase()) {
        conflicts.push({ type: "VENUE_CONFLICT", event_id: String(ev._id), title: ev.title });
      }
    }
  }

  // Overlapping assessments for same batch
  if (batchId && isModelActive(tbl_exam, "find")) {
    const exams = await resolveQuery(
      tbl_exam.find({
        module_scope: "TRAINING",
        training_batch_id: batchId,
        lifecycle_status: { $ne: "CANCELLED" },
        window_start_at: { $lt: end },
        window_end_at: { $gt: start },
      }),
    );
    for (const ex of exams) {
      conflicts.push({ type: "ASSESSMENT_CONFLICT", exam_id: String(ex._id), title: ex.title });
    }
  }

  return { has_conflicts: conflicts.length > 0, conflicts };
}

export async function createTrainingCalendarEvent(payload = {}, actor = {}) {
  if (!MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Only authorized managers or trainers can schedule calendar events");
  }
  const instituteId = resolveScope(actor, payload);
  if (!payload.title || !String(payload.title).trim()) {
    throw httpError(400, "Event title is required");
  }
  const eventType = String(payload.event_type || "TRAINING_SESSION").toUpperCase();
  if (!CALENDAR_EVENT_TYPES.includes(eventType)) {
    throw httpError(400, `Unsupported event_type: ${eventType}`);
  }

  const start = new Date(payload.start_datetime);
  const end = new Date(payload.end_datetime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw httpError(400, "end_datetime must be later than start_datetime");
  }

  const programId = payload.program_id ? toObjectId(payload.program_id, "program_id") : null;
  const batchId = payload.batch_id ? toObjectId(payload.batch_id, "batch_id") : null;
  const trainerId = payload.trainer_id ? toObjectId(payload.trainer_id, "trainer_id") : null;

  const conflictCheck = await checkCalendarConflicts({
    instituteId,
    trainerId,
    batchId,
    venue: payload.venue || "",
    startDatetime: start,
    endDatetime: end,
  });

  if (conflictCheck.has_conflicts && !payload.override_conflicts) {
    throw httpError(
      409,
      `Scheduling conflict detected: ${conflictCheck.conflicts[0].type}`,
      "CALENDAR_CONFLICT",
      conflictCheck.conflicts,
    );
  }
  if (conflictCheck.has_conflicts && payload.override_conflicts && !COORDINATOR_ROLES.has(actor.role)) {
    throw httpError(403, "Only Coordinators or Admins can override scheduling conflicts");
  }

  // Recurrence expansion (NONE, DAILY, WEEKLY)
  const freq = String(payload.recurrence_rule?.frequency || "NONE").toUpperCase();
  const occurrences = [];
  if (freq === "DAILY" || freq === "WEEKLY") {
    const stepDays = freq === "DAILY" ? 1 : 7;
    const recEnd = payload.recurrence_rule?.end_date
      ? new Date(payload.recurrence_rule.end_date)
      : new Date(start.getTime() + stepDays * 86400000 * 3);
    const durationMs = end.getTime() - start.getTime();
    let cur = new Date(start);
    while (cur <= recEnd && occurrences.length < 30) {
      occurrences.push({ start: new Date(cur), end: new Date(cur.getTime() + durationMs) });
      cur = new Date(cur.getTime() + stepDays * 86400000);
    }
  } else {
    occurrences.push({ start, end });
  }

  const recurrenceGroupId = occurrences.length > 1 ? crypto.randomBytes(8).toString("hex") : null;
  const createdEvents = [];

  for (const occ of occurrences) {
    const ev = await tbl_training_calendar_event.create({
      institute_id: instituteId,
      program_id: programId,
      batch_id: batchId,
      trainer_id: trainerId,
      title: String(payload.title).trim(),
      description: payload.description || "",
      event_type: eventType,
      event_status: "SCHEDULED",
      start_datetime: occ.start,
      end_datetime: occ.end,
      timezone: payload.timezone || "Asia/Kolkata",
      venue: payload.venue || "",
      meeting_link: payload.meeting_link || "",
      recurrence_group_id: recurrenceGroupId,
      recurrence_rule: payload.recurrence_rule || { frequency: "NONE" },
      reminder_offsets_minutes: Array.isArray(payload.reminder_offsets_minutes)
        ? payload.reminder_offsets_minutes
        : [1440, 60],
      conflict_override: conflictCheck.has_conflicts
        ? {
            overridden: true,
            reason: payload.override_reason || "Authorized override",
            overridden_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
          }
        : { overridden: false },
      history: [
        {
          action: "CREATED",
          new_start: occ.start,
          new_end: occ.end,
          actor_id: actor.userId ? toObjectId(actor.userId, "userId") : null,
          at: new Date(),
        },
      ],
      created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    });
    createdEvents.push(ev);
  }

  // Notify batch students & trainer and schedule reminders for future events
  const notifyRecipients = [];
  if (batchId && isModelActive(tbl_training_enrollment, "find")) {
    const enrolls = await resolveQuery(
      tbl_training_enrollment.find({ batch_id: batchId, status: { $in: ACTIVE_ENROLLMENT_STATUSES } }),
    );
    for (const e of enrolls) {
      notifyRecipients.push({ recipientId: String(e.student_id), role: "Student" });
      await sendNotificationSafe({
        userId: e.student_id,
        title: "New Training Activity Scheduled",
        message: `"${payload.title}" scheduled on ${start.toLocaleString()}.`,
        meta: { event_id: String(createdEvents[0]._id), batch_id: String(batchId) },
      });
    }
  }
  if (trainerId) {
    notifyRecipients.push({ recipientId: String(trainerId), role: "Faculty" });
    await sendNotificationSafe({
      userId: trainerId,
      title: "New Training Session Assigned",
      message: `You are scheduled for "${payload.title}" on ${start.toLocaleString()}.`,
      meta: { event_id: String(createdEvents[0]._id) },
    });
  }

  if (instituteId && notifyRecipients.length > 0) {
    await dispatchTrainingNotification({
      instituteId,
      eventType: "TRAINING_SESSION_SCHEDULED",
      category: "TRAINING_SESSION",
      priority: "NORMAL",
      recipients: notifyRecipients,
      title: "New Training Activity Scheduled",
      message: `"${payload.title}" scheduled on ${start.toLocaleString()}.`,
      deepLink: "/student/training",
      relatedEntityType: "CALENDAR_EVENT",
      relatedEntityId: createdEvents[0]._id,
      idempotencyPrefix: `CAL_CREATED_${createdEvents[0]._id}`,
    }).catch(() => {});
  }

  const nowTs = new Date();
  for (const ev of createdEvents) {
    if (new Date(ev.start_datetime) > nowTs && ev.institute_id) {
      await scheduleTrainingEventReminders(
        ev._id,
        ev.reminder_offsets_minutes || [1440, 60],
        actor,
      ).catch(() => {});
    }
  }

  await writeAuditSafe({
    actor,
    action: "CALENDAR_EVENT_CREATED",
    targetId: createdEvents[0]._id,
    details: { count: createdEvents.length, title: payload.title },
  });

  return createdEvents.length === 1 ? createdEvents[0] : { events: createdEvents, recurrence_group_id: recurrenceGroupId };
}

export async function rescheduleCalendarEvent(eventId, payload = {}, actor = {}) {
  if (!MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Only authorized managers or trainers can reschedule events");
  }
  const instituteId = resolveScope(actor, payload);
  const ev = await tbl_training_calendar_event.findById(toObjectId(eventId, "eventId"));
  if (!ev) throw httpError(404, "Calendar event not found");
  if (actor.role !== "Admin" && instituteId && ev.institute_id && String(ev.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute calendar access denied");
  }
  if (["CANCELLED", "COMPLETED"].includes(ev.event_status)) {
    throw httpError(400, "Cancelled or completed event cannot be rescheduled");
  }

  const newStart = new Date(payload.start_datetime);
  const newEnd = new Date(payload.end_datetime);
  const conflictCheck = await checkCalendarConflicts({
    instituteId: ev.institute_id,
    trainerId: ev.trainer_id,
    batchId: ev.batch_id,
    venue: payload.venue ?? ev.venue,
    startDatetime: newStart,
    endDatetime: newEnd,
    excludeEventId: ev._id,
  });
  if (conflictCheck.has_conflicts && !payload.override_conflicts) {
    throw httpError(409, "Rescheduling conflict detected", "CALENDAR_CONFLICT", conflictCheck.conflicts);
  }

  const prevStart = ev.start_datetime;
  const prevEnd = ev.end_datetime;
  ev.start_datetime = newStart;
  ev.end_datetime = newEnd;
  if (payload.venue !== undefined) ev.venue = payload.venue;
  ev.event_status = "RESCHEDULED";
  ev.updated_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  ev.history.push({
    action: "RESCHEDULED",
    previous_start: prevStart,
    previous_end: prevEnd,
    new_start: newStart,
    new_end: newEnd,
    reason: payload.reason || "Rescheduled",
    actor_id: ev.updated_by,
    at: new Date(),
  });
  if (typeof ev.save === "function") await ev.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: ev._id,
    eventType: "TRAINING_SESSION_REMINDER",
  }).catch(() => {});

  if (newStart > new Date() && ev.institute_id) {
    await scheduleTrainingEventReminders(
      ev._id,
      ev.reminder_offsets_minutes || [1440, 60],
      actor,
    ).catch(() => {});
  }

  if (ev.institute_id) {
    const recips = [];
    if (ev.batch_id && isModelActive(tbl_training_enrollment, "find")) {
      const enrolls = await resolveQuery(
        tbl_training_enrollment.find({ batch_id: ev.batch_id, status: { $in: ACTIVE_ENROLLMENT_STATUSES } }),
      );
      enrolls.forEach((e) => recips.push({ recipientId: String(e.student_id), role: "Student" }));
    }
    if (ev.trainer_id) recips.push({ recipientId: String(ev.trainer_id), role: "Faculty" });
    if (recips.length > 0) {
      await dispatchTrainingNotification({
        instituteId: ev.institute_id,
        eventType: "TRAINING_SESSION_RESCHEDULED",
        category: "TRAINING_SESSION",
        priority: "HIGH",
        recipients: recips,
        title: `Session Rescheduled: ${ev.title}`,
        message: `"${ev.title}" was rescheduled to ${newStart.toLocaleString()}.`,
        deepLink: "/student/training",
        relatedEntityType: "CALENDAR_EVENT",
        relatedEntityId: ev._id,
        idempotencyPrefix: `CAL_RESCHED_${ev._id}_${newStart.getTime()}`,
      }).catch(() => {});
    }
  }

  await writeAuditSafe({ actor, action: "CALENDAR_EVENT_RESCHEDULED", targetId: ev._id, details: { reason: payload.reason || "" } });
  return ev;
}

export async function cancelCalendarEvent(eventId, reason = "", actor = {}) {
  if (!MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Only authorized managers or trainers can cancel events");
  }
  const instituteId = resolveScope(actor, {});
  const ev = await tbl_training_calendar_event.findById(toObjectId(eventId, "eventId"));
  if (!ev) throw httpError(404, "Calendar event not found");
  if (actor.role !== "Admin" && instituteId && ev.institute_id && String(ev.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute calendar access denied");
  }
  if (ev.event_status === "COMPLETED") {
    throw httpError(400, "Completed event cannot be cancelled");
  }

  ev.event_status = "CANCELLED";
  ev.updated_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  ev.history.push({
    action: "CANCELLED",
    reason: reason || "Cancelled",
    actor_id: ev.updated_by,
    at: new Date(),
  });
  if (typeof ev.save === "function") await ev.save();

  await cancelPendingTrainingRemindersByEntity({
    relatedEntityId: ev._id,
    eventType: "TRAINING_SESSION_REMINDER",
  }).catch(() => {});

  if (ev.institute_id) {
    const recips = [];
    if (ev.batch_id && isModelActive(tbl_training_enrollment, "find")) {
      const enrolls = await resolveQuery(
        tbl_training_enrollment.find({ batch_id: ev.batch_id, status: { $in: ACTIVE_ENROLLMENT_STATUSES } }),
      );
      enrolls.forEach((e) => recips.push({ recipientId: String(e.student_id), role: "Student" }));
    }
    if (ev.trainer_id) recips.push({ recipientId: String(ev.trainer_id), role: "Faculty" });
    if (recips.length > 0) {
      await dispatchTrainingNotification({
        instituteId: ev.institute_id,
        eventType: "TRAINING_SESSION_CANCELLED",
        category: "TRAINING_SESSION",
        priority: "HIGH",
        recipients: recips,
        title: `Session Cancelled: ${ev.title}`,
        message: `"${ev.title}" has been cancelled.${reason ? ` Reason: ${reason}` : ""}`,
        deepLink: "/student/training",
        relatedEntityType: "CALENDAR_EVENT",
        relatedEntityId: ev._id,
        idempotencyPrefix: `CAL_CANCEL_${ev._id}`,
      }).catch(() => {});
    }
  }

  await writeAuditSafe({ actor, action: "CALENDAR_EVENT_CANCELLED", targetId: ev._id, details: { reason } });
  return ev;
}

export async function completeCalendarEvent(eventId, actor = {}) {
  if (!MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Only authorized managers or trainers can mark events completed");
  }
  const ev = await tbl_training_calendar_event.findById(toObjectId(eventId, "eventId"));
  if (!ev) throw httpError(404, "Calendar event not found");
  if (ev.event_status === "CANCELLED") {
    throw httpError(400, "Cancelled event cannot be marked completed");
  }

  ev.event_status = "COMPLETED";
  ev.updated_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  ev.history.push({ action: "COMPLETED", actor_id: ev.updated_by, at: new Date() });
  if (typeof ev.save === "function") await ev.save();
  return ev;
}

export async function getUnifiedTrainingCalendar(query = {}, actor = {}) {
  const instituteId = resolveScope(actor, query);
  const instFilter = instituteId ? { institute_id: instituteId } : {};

  let studentBatchIds = null;
  if (actor.role === "Student") {
    const enrolls = isModelActive(tbl_training_enrollment, "find")
      ? await resolveQuery(
          tbl_training_enrollment.find({
            student_id: toObjectId(actor.userId, "student_id"),
            status: { $in: ACTIVE_ENROLLMENT_STATUSES },
          }),
        )
      : [];
    studentBatchIds = new Set(enrolls.map((e) => String(e.batch_id)));
  }

  const [calEvents, sessions, assignments, exams] = await Promise.all([
    isModelActive(tbl_training_calendar_event, "find") ? resolveQuery(tbl_training_calendar_event.find(instFilter)) : [],
    isModelActive(tbl_training_session, "find") ? resolveQuery(tbl_training_session.find(instFilter)) : [],
    isModelActive(tbl_assignment, "find")
      ? resolveQuery(tbl_assignment.find({ is_deleted: { $ne: true }, module_scope: MODULE_SCOPE.TRAINING, ...instFilter }))
      : [],
    isModelActive(tbl_exam, "find")
      ? resolveQuery(tbl_exam.find({ module_scope: "TRAINING", lifecycle_status: { $ne: "CANCELLED" }, ...instFilter }))
      : [],
  ]);

  const unified = [];

  for (const ev of calEvents) {
    unified.push({
      id: String(ev._id),
      source: "CALENDAR_EVENT",
      title: ev.title,
      event_type: ev.event_type,
      event_status: ev.event_status,
      program_id: ev.program_id ? String(ev.program_id) : null,
      batch_id: ev.batch_id ? String(ev.batch_id) : null,
      trainer_id: ev.trainer_id ? String(ev.trainer_id) : null,
      start_datetime: ev.start_datetime,
      end_datetime: ev.end_datetime,
      timezone: ev.timezone || "Asia/Kolkata",
      venue: ev.venue || "",
      meeting_link: ev.meeting_link || "",
    });
  }

  for (const s of sessions) {
    const dateStr = s.session_date ? new Date(s.session_date).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
    const startDt = new Date(`${dateStr}T${s.start_time || "10:00"}:00`);
    const endDt = new Date(`${dateStr}T${s.end_time || "11:00"}:00`);
    unified.push({
      id: String(s._id),
      source: "TRAINING_SESSION",
      title: s.title,
      event_type: "TRAINING_SESSION",
      event_status: s.status || "SCHEDULED",
      program_id: s.program_id ? String(s.program_id) : null,
      batch_id: s.batch_id ? String(s.batch_id) : null,
      trainer_id: s.trainer_id ? String(s.trainer_id) : null,
      start_datetime: startDt,
      end_datetime: endDt,
      timezone: "Asia/Kolkata",
      venue: s.venue || "",
      meeting_link: s.meeting_link || "",
    });
  }

  for (const a of assignments) {
    if (!a.due_at) continue;
    const due = new Date(a.due_at);
    unified.push({
      id: String(a._id),
      source: "TRAINING_ASSIGNMENT",
      title: `Deadline: ${a.title}`,
      event_type: "ASSIGNMENT_DEADLINE",
      event_status: a.status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
      program_id: a.training_program_id ? String(a.training_program_id) : null,
      batch_id: a.training_batch_id ? String(a.training_batch_id) : null,
      trainer_id: null,
      start_datetime: due,
      end_datetime: due,
      timezone: "Asia/Kolkata",
      venue: "",
      meeting_link: "",
    });
  }

  for (const ex of exams) {
    if (!ex.window_start_at) continue;
    unified.push({
      id: String(ex._id),
      source: "TRAINING_ASSESSMENT",
      title: `Assessment: ${ex.title}`,
      event_type: "TRAINING_ASSESSMENT",
      event_status: ex.lifecycle_status === "CANCELLED" ? "CANCELLED" : "SCHEDULED",
      program_id: ex.training_program_id ? String(ex.training_program_id) : null,
      batch_id: ex.training_batch_id ? String(ex.training_batch_id) : null,
      trainer_id: null,
      start_datetime: ex.window_start_at,
      end_datetime: ex.window_end_at || ex.window_start_at,
      timezone: "Asia/Kolkata",
      venue: ex.location_or_link || "",
      meeting_link: ex.delivery_mode === "ONLINE" ? ex.location_or_link || "" : "",
    });
  }

  // Apply role-based scoping & query filters
  const filtered = unified.filter((item) => {
    if (actor.role === "Student") {
      if (item.event_type !== "HOLIDAY" && (!item.batch_id || !studentBatchIds.has(item.batch_id))) {
        return false;
      }
    }
    if (actor.role === "Faculty") {
      if (item.trainer_id && String(item.trainer_id) !== String(actor.userId)) {
        // Still allow if trainer wants to see batch-level items only when assigned, otherwise restrict trainer_id mismatch
        if (item.source === "CALENDAR_EVENT") return false;
      }
    }
    if (query.program_id && item.program_id !== String(query.program_id)) return false;
    if (query.batch_id && item.batch_id !== String(query.batch_id)) return false;
    if (query.trainer_id && item.trainer_id !== String(query.trainer_id)) return false;
    if (query.event_type && item.event_type !== query.event_type) return false;
    if (query.event_status && item.event_status !== query.event_status) return false;
    if (query.start_date && new Date(item.end_datetime) < new Date(query.start_date)) return false;
    if (query.end_date && new Date(item.start_datetime) > new Date(query.end_date)) return false;
    if (query.search && !item.title.toLowerCase().includes(String(query.search).trim().toLowerCase())) return false;
    return true;
  });

  filtered.sort((a, b) => new Date(a.start_datetime) - new Date(b.start_datetime));
  return { events: filtered };
}
