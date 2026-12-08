import mongoose from "mongoose";
import Notification, {
  NotificationPreference,
  tbl_training_notification_template,
} from "../notifications/notification.model.js";
import {
  tbl_trainer_profile,
  tbl_training_batch,
  tbl_training_calendar_event,
  tbl_training_enrollment,
} from "./training.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);
const COORDINATOR_ROLES = new Set(["Admin", "TPO", "College"]);
const ACTIVE_ENROLLMENT_STATUSES = ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"];

export const ALLOWED_NOTIFICATION_PLACEHOLDERS = [
  "student_name",
  "trainer_name",
  "program_name",
  "batch_name",
  "session_title",
  "session_date",
  "venue",
  "assignment_title",
  "assignment_deadline",
  "assessment_title",
  "assessment_date",
  "progress_percentage",
  "completion_status",
  "certificate_id",
];

const CATEGORY_TO_PREF_KEY = {
  TRAINING_PROGRAM: "programs",
  TRAINING_BATCH: "programs",
  TRAINING_SESSION: "sessions",
  TRAINING_ATTENDANCE: "attendance",
  TRAINING_ASSIGNMENT: "assignments",
  TRAINING_ASSESSMENT: "assessments",
  TRAINING_PROGRESS: "progress",
  TRAINING_CERTIFICATE: "certificates",
};

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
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

function resolveInstituteId(actor = {}, payload = {}) {
  const inst = payload.institute_id || payload.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && !inst && MANAGER_ROLES.has(actor.role)) {
    throw httpError(403, "Institute scope is not configured");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

export function validateTemplatePlaceholders(text = "") {
  const allowed = new Set(ALLOWED_NOTIFICATION_PLACEHOLDERS);
  const matches = [...String(text || "").matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)];
  const unknown = matches.map((m) => m[1]).filter((k) => !allowed.has(k));
  if (unknown.length > 0) {
    throw httpError(400, `Unsupported notification placeholders: ${[...new Set(unknown)].join(", ")}`);
  }
  return true;
}

// ==================== TEMPLATES ====================

export async function createTrainingNotificationTemplate(payload = {}, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Coordinators or Admins can manage notification templates");
  }
  const instituteId = resolveInstituteId(actor, payload);
  if (!payload.name || !payload.title_template || !payload.message_template) {
    throw httpError(400, "name, title_template, and message_template are required");
  }
  validateTemplatePlaceholders(payload.title_template);
  validateTemplatePlaceholders(payload.message_template);

  return tbl_training_notification_template.create({
    institute_id: instituteId,
    name: String(payload.name).trim(),
    category: payload.category || "TRAINING_ANNOUNCEMENT",
    title_template: String(payload.title_template).trim(),
    message_template: String(payload.message_template).trim(),
    action_url_template: payload.action_url_template || "/student/training",
    priority: payload.priority || "NORMAL",
    is_active: payload.is_active !== false,
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  });
}

export async function listTrainingNotificationTemplates(query = {}, actor = {}) {
  if (!MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized template access");
  }
  const instituteId = resolveInstituteId(actor, query);
  const filter = {};
  if (instituteId) filter.institute_id = instituteId;
  if (query.category) filter.category = query.category;
  const templates = isModelActive(tbl_training_notification_template, "find")
    ? await resolveQuery(tbl_training_notification_template.find(filter).sort({ createdAt: -1 }))
    : [];
  return { templates };
}

export async function toggleTrainingNotificationTemplateStatus(id, isActive, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Coordinators or Admins can toggle notification templates");
  }
  const tpl = await tbl_training_notification_template.findById(toObjectId(id, "templateId"));
  if (!tpl) throw httpError(404, "Template not found");
  tpl.is_active = Boolean(isActive);
  if (typeof tpl.save === "function") await tpl.save();
  return tpl;
}

// ==================== CORE DISPATCH & PREFERENCES ====================

export async function dispatchTrainingNotification({
  instituteId,
  eventType = "TRAINING_ANNOUNCEMENT",
  category = "TRAINING_ANNOUNCEMENT",
  priority = "NORMAL",
  recipients = [],
  title,
  message,
  deepLink = "/student/training",
  relatedEntityType = "",
  relatedEntityId = null,
  idempotencyPrefix = "",
  isMandatory = false,
  scheduledFor = null,
} = {}) {
  if (!instituteId || !Array.isArray(recipients) || recipients.length === 0) {
    return { dispatched: 0, skippedDuplicate: 0, skippedPreference: 0 };
  }

  const instId = toObjectId(instituteId, "institute_id");
  const prefKey = CATEGORY_TO_PREF_KEY[category] || null;
  let dispatched = 0;
  let skippedDuplicate = 0;
  let skippedPreference = 0;
  const seen = new Set();

  for (const r of recipients) {
    const rid = r?.recipientId ? String(r.recipientId) : null;
    if (!rid || seen.has(rid)) continue;
    seen.add(rid);

    // Check preferences unless mandatory
    if (!isMandatory && isModelActive(NotificationPreference, "findOne")) {
      const pref = await resolveQuery(
        NotificationPreference.findOne({ institute_id: instId, user_id: toObjectId(rid, "recipientId") }),
      );
      if (pref) {
        if (pref.in_app_enabled === false) {
          skippedPreference += 1;
          continue;
        }
        if (eventType.includes("REMINDER") && pref.reminders_enabled === false) {
          skippedPreference += 1;
          continue;
        }
        if (prefKey && pref.training_categories && pref.training_categories[prefKey] === false) {
          skippedPreference += 1;
          continue;
        }
      }
    }

    const idemKey = `${idempotencyPrefix || eventType}:${rid}:${relatedEntityId || "GEN"}`;
    const existing = isModelActive(Notification, "findOne")
      ? await resolveQuery(Notification.findOne({ institute_id: instId, idempotency_key: idemKey }))
      : null;
    if (existing) {
      skippedDuplicate += 1;
      continue;
    }

    await Notification.create({
      institute_id: instId,
      recipient_id: toObjectId(rid, "recipientId"),
      recipient_role: r.role || "Student",
      notification_category: category,
      related_entity_type: relatedEntityType,
      related_entity_id: relatedEntityId ? toObjectId(relatedEntityId, "relatedEntityId") : null,
      priority,
      event_type: eventType,
      idempotency_key: idemKey,
      title: String(title || "Training Notification").slice(0, 200),
      message: String(message || "").slice(0, 1000),
      deep_link: deepLink,
      channel: "IN_APP",
      delivery_status: scheduledFor ? "PENDING" : "SENT",
      scheduled_for: scheduledFor || null,
      is_mandatory: Boolean(isMandatory),
      is_read: false,
    });
    dispatched += 1;
  }

  return { dispatched, skippedDuplicate, skippedPreference };
}

export async function listMyTrainingNotifications(query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const filter = {
    recipient_id: toObjectId(actor.userId, "userId"),
    notification_category: { $regex: "^TRAINING_" },
  };
  if (query.category) filter.notification_category = query.category;
  if (query.is_read !== undefined) filter.is_read = query.is_read === true || query.is_read === "true";

  const notifications = isModelActive(Notification, "find")
    ? await resolveQuery(Notification.find(filter).sort({ createdAt: -1 }))
    : [];
  const unreadCount = notifications.filter((n) => !n.is_read).length;
  return { notifications, unreadCount };
}

export async function markTrainingNotificationRead(id, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const notif = await Notification.findById(toObjectId(id, "notificationId"));
  if (!notif) throw httpError(404, "Notification not found");
  if (String(notif.recipient_id) !== String(actor.userId)) {
    throw httpError(403, "You can only mark your own notifications as read");
  }
  notif.is_read = true;
  notif.read_at = new Date();
  if (typeof notif.save === "function") await notif.save();
  return notif;
}

export async function markAllTrainingNotificationsRead(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (isModelActive(Notification, "updateMany")) {
    await Notification.updateMany(
      { recipient_id: toObjectId(actor.userId, "userId"), is_read: false },
      { $set: { is_read: true, read_at: new Date() } },
    );
  }
  return { markedAllRead: true };
}

export async function getMyTrainingNotificationPreferences(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const instId = actor.instituteId || actor.collegeId || null;
  const pref = isModelActive(NotificationPreference, "findOne")
    ? await resolveQuery(
        NotificationPreference.findOne({
          user_id: toObjectId(actor.userId, "userId"),
          ...(instId ? { institute_id: toObjectId(instId, "institute_id") } : {}),
        }),
      )
    : null;
  return (
    pref || {
      in_app_enabled: true,
      email_enabled: true,
      reminders_enabled: true,
      training_categories: {
        programs: true,
        sessions: true,
        attendance: true,
        assignments: true,
        assessments: true,
        progress: true,
        certificates: true,
      },
    }
  );
}

export async function updateMyTrainingNotificationPreferences(payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const instId = actor.instituteId || actor.collegeId;
  if (!instId) throw httpError(400, "Institute context is required to update preferences");

  return NotificationPreference.findOneAndUpdate(
    { institute_id: toObjectId(instId, "institute_id"), user_id: toObjectId(actor.userId, "userId") },
    {
      institute_id: toObjectId(instId, "institute_id"),
      user_id: toObjectId(actor.userId, "userId"),
      user_role: actor.role || "Student",
      ...(payload.in_app_enabled !== undefined ? { in_app_enabled: Boolean(payload.in_app_enabled) } : {}),
      ...(payload.email_enabled !== undefined ? { email_enabled: Boolean(payload.email_enabled) } : {}),
      ...(payload.reminders_enabled !== undefined ? { reminders_enabled: Boolean(payload.reminders_enabled) } : {}),
      ...(payload.training_categories ? { training_categories: payload.training_categories } : {}),
    },
    { upsert: true, new: true },
  );
}

// ==================== BULK ANNOUNCEMENTS & REMINDERS ====================

export async function resolveAnnouncementRecipients(payload = {}, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Admin, TPO, or College Coordinator can send bulk training announcements");
  }
  const instituteId = resolveInstituteId(actor, payload);
  const recipients = [];

  if (payload.batch_id && isModelActive(tbl_training_enrollment, "find")) {
    const enrolls = await resolveQuery(
      tbl_training_enrollment.find({
        batch_id: toObjectId(payload.batch_id, "batch_id"),
        status: { $in: ACTIVE_ENROLLMENT_STATUSES },
      }),
    );
    for (const e of enrolls) {
      recipients.push({ recipientId: String(e.student_id), role: "Student" });
    }
  } else if (payload.program_id && isModelActive(tbl_training_enrollment, "find")) {
    const enrolls = await resolveQuery(
      tbl_training_enrollment.find({
        program_id: toObjectId(payload.program_id, "program_id"),
        status: { $in: ACTIVE_ENROLLMENT_STATUSES },
      }),
    );
    for (const e of enrolls) {
      recipients.push({ recipientId: String(e.student_id), role: "Student" });
    }
  }

  if (Array.isArray(payload.student_ids)) {
    for (const sid of payload.student_ids) {
      recipients.push({ recipientId: String(toObjectId(sid, "student_id")), role: "Student" });
    }
  }
  if (payload.include_trainers && payload.batch_id && isModelActive(tbl_training_batch, "findById")) {
    const batch = await resolveQuery(tbl_training_batch.findById(toObjectId(payload.batch_id, "batch_id")));
    if (batch?.assigned_trainer_id) {
      recipients.push({ recipientId: String(batch.assigned_trainer_id), role: "Faculty" });
    }
  }

  const deduped = [];
  const seen = new Set();
  for (const r of recipients) {
    if (!seen.has(r.recipientId)) {
      seen.add(r.recipientId);
      deduped.push(r);
    }
  }

  return { instituteId, recipient_count: deduped.length, recipients: deduped };
}

export async function sendBulkTrainingAnnouncement(payload = {}, actor = {}) {
  if (!payload.title || !payload.message) {
    throw httpError(400, "Announcement title and message are required");
  }
  const { instituteId, recipient_count, recipients } = await resolveAnnouncementRecipients(payload, actor);
  if (recipient_count === 0) throw httpError(400, "No eligible recipients found");

  const result = await dispatchTrainingNotification({
    instituteId,
    eventType: "TRAINING_ANNOUNCEMENT",
    category: "TRAINING_ANNOUNCEMENT",
    priority: payload.priority || "NORMAL",
    recipients,
    title: payload.title,
    message: payload.message,
    deepLink: payload.deep_link || "/student/training",
    relatedEntityType: payload.batch_id ? "BATCH" : "PROGRAM",
    relatedEntityId: payload.batch_id || payload.program_id || null,
    idempotencyPrefix: payload.idempotency_key || `ANN_${Date.now()}`,
    isMandatory: Boolean(payload.is_mandatory),
  });

  if (isModelActive(tbl_audit_log, "create")) {
    await tbl_audit_log
      .create({
        actor_id: actor?.userId || null,
        actor_role: actor?.role || "SYSTEM",
        action: "TRAINING_BULK_ANNOUNCEMENT_SENT",
        entity_type: "TRAINING_NOTIFICATION",
        details: { recipient_count, dispatched: result.dispatched, title: payload.title },
      })
      .catch(() => {});
  }

  return { recipient_count, ...result };
}

export async function scheduleTrainingEventReminders(eventId, offsetsMinutes = [1440, 60], actor = {}) {
  if (!MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized reminder scheduling");
  }
  const ev = await resolveQuery(tbl_training_calendar_event.findById(toObjectId(eventId, "eventId")));
  if (!ev) throw httpError(404, "Calendar event not found");
  if (ev.event_status === "CANCELLED") throw httpError(400, "Cannot schedule reminders for cancelled event");

  const enrolls = ev.batch_id && isModelActive(tbl_training_enrollment, "find")
    ? await resolveQuery(
        tbl_training_enrollment.find({ batch_id: ev.batch_id, status: { $in: ACTIVE_ENROLLMENT_STATUSES } }),
      )
    : [];
  const recipients = enrolls.map((e) => ({ recipientId: String(e.student_id), role: "Student" }));
  if (ev.trainer_id) recipients.push({ recipientId: String(ev.trainer_id), role: "Faculty" });

  let scheduledCount = 0;
  for (const offset of offsetsMinutes) {
    const remindAt = new Date(new Date(ev.start_datetime).getTime() - Number(offset) * 60000);
    const res = await dispatchTrainingNotification({
      instituteId: ev.institute_id,
      eventType: "TRAINING_SESSION_REMINDER",
      category: "TRAINING_SESSION",
      priority: "NORMAL",
      recipients,
      title: `Reminder: ${ev.title}`,
      message: `"${ev.title}" starts at ${new Date(ev.start_datetime).toLocaleString()}.`,
      deepLink: "/student/training",
      relatedEntityType: "CALENDAR_EVENT",
      relatedEntityId: ev._id,
      idempotencyPrefix: `REM_${ev._id}_${offset}`,
      scheduledFor: remindAt,
    });
    scheduledCount += res.dispatched;
  }
  return { scheduledCount };
}

export async function cancelObsoleteEventReminders(eventId, actor = {}) {
  if (!MANAGER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized reminder cancellation");
  }
  return cancelPendingTrainingRemindersByEntity({
    relatedEntityId: eventId,
    eventType: "TRAINING_SESSION_REMINDER",
  });
}

export async function cancelPendingTrainingRemindersByEntity({
  relatedEntityId,
  eventType = null,
  recipientId = null,
} = {}) {
  if (!relatedEntityId || !isModelActive(Notification, "updateMany")) {
    return { cancelled: false };
  }
  const filter = {
    related_entity_id: toObjectId(relatedEntityId, "relatedEntityId"),
    delivery_status: { $in: ["PENDING", "PROCESSING"] },
  };
  if (eventType) filter.event_type = eventType;
  if (recipientId) filter.recipient_id = toObjectId(recipientId, "recipientId");

  await Notification.updateMany(filter, { $set: { delivery_status: "CANCELLED" } });
  return { cancelled: true };
}

export async function processDueTrainingReminders(
  now = new Date(),
  { deliverFn = null, maxRetries = 3, batchLimit = 50 } = {},
) {
  if (!isModelActive(Notification, "findOneAndUpdate")) {
    return { processed: 0, sent: 0, cancelled: 0, retried: 0, failed: 0 };
  }

  let processed = 0;
  let sent = 0;
  let cancelled = 0;
  let retried = 0;
  let failed = 0;
  const attemptedIds = [];

  for (let i = 0; i < batchLimit; i += 1) {
    const claimed = await Notification.findOneAndUpdate(
      {
        ...(attemptedIds.length > 0 ? { _id: { $nin: attemptedIds } } : {}),
        delivery_status: "PENDING",
        scheduled_for: { $lte: now },
        notification_category: { $regex: "^TRAINING_" },
      },
      { $set: { delivery_status: "PROCESSING" } },
      { new: true },
    );
    if (!claimed) break;
    attemptedIds.push(claimed._id);
    processed += 1;

    try {
      // Cancel obsolete reminders if linked calendar event was cancelled/completed
      if (
        claimed.related_entity_type === "CALENDAR_EVENT" &&
        claimed.related_entity_id &&
        isModelActive(tbl_training_calendar_event, "findById")
      ) {
        const ev = await resolveQuery(tbl_training_calendar_event.findById(claimed.related_entity_id));
        if (!ev || ["CANCELLED", "COMPLETED"].includes(ev.event_status)) {
          claimed.delivery_status = "CANCELLED";
          if (typeof claimed.save === "function") await claimed.save();
          cancelled += 1;
          continue;
        }
      }

      // Re-check user preference unless mandatory
      if (!claimed.is_mandatory && isModelActive(NotificationPreference, "findOne")) {
        const pref = await resolveQuery(
          NotificationPreference.findOne({
            institute_id: claimed.institute_id,
            user_id: claimed.recipient_id,
          }),
        );
        if (pref && (pref.in_app_enabled === false || pref.reminders_enabled === false)) {
          claimed.delivery_status = "CANCELLED";
          if (typeof claimed.save === "function") await claimed.save();
          cancelled += 1;
          continue;
        }
      }

      if (typeof deliverFn === "function") {
        await deliverFn(claimed);
      }

      claimed.delivery_status = "SENT";
      claimed.failure_reason = "";
      if (typeof claimed.save === "function") await claimed.save();
      sent += 1;
    } catch (err) {
      const nextRetry = Number(claimed.retry_count || 0) + 1;
      claimed.retry_count = nextRetry;
      claimed.failure_reason = String(err?.message || "Delivery failed").slice(0, 500);
      if (nextRetry >= maxRetries) {
        claimed.delivery_status = "FAILED";
        failed += 1;
      } else {
        claimed.delivery_status = "PENDING";
        retried += 1;
      }
      if (typeof claimed.save === "function") await claimed.save();
    }
  }

  return { processed, sent, cancelled, retried, failed };
}

export async function getNotificationDeliveryStatus(query = {}, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Coordinators or Admins can view delivery status");
  }
  const instituteId = resolveInstituteId(actor, query);
  const filter = { notification_category: { $regex: "^TRAINING_" } };
  if (instituteId) filter.institute_id = instituteId;
  if (query.delivery_status) filter.delivery_status = query.delivery_status;

  const records = isModelActive(Notification, "find")
    ? await resolveQuery(Notification.find(filter).sort({ createdAt: -1 }))
    : [];

  return {
    summary: {
      total: records.length,
      sent: records.filter((r) => r.delivery_status === "SENT").length,
      pending: records.filter((r) => r.delivery_status === "PENDING").length,
      failed: records.filter((r) => r.delivery_status === "FAILED").length,
      cancelled: records.filter((r) => r.delivery_status === "CANCELLED").length,
    },
    records: records.map((r) => ({
      _id: r._id,
      recipient_id: r.recipient_id,
      event_type: r.event_type,
      notification_category: r.notification_category,
      priority: r.priority,
      delivery_status: r.delivery_status,
      scheduled_for: r.scheduled_for || null,
      retry_count: r.retry_count || 0,
      failure_reason: r.failure_reason || "",
      is_read: r.is_read,
      createdAt: r.createdAt,
    })),
  };
}
