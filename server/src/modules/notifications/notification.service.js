import mongoose from "mongoose";
import Notification, {
  NotificationPreference,
  tbl_training_notification_template,
} from "./notification.model.js";
import { renderDriveNotificationTemplate } from "./notification.templates.js";
import { sendEmail } from "../../utils/sendEmail.js";
import { resolveCanonicalStudentInstituteId, resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_student from "../student/student.model.js";
import { BadRequestError, NotFoundError, UnauthorizedError } from "../../errors/customErrors.js";

const CHANNEL_WEBHOOK_ENV = Object.freeze({
  SMS: "SMS_WEBHOOK_URL",
  WHATSAPP: "WHATSAPP_WEBHOOK_URL",
  PUSH: "PUSH_WEBHOOK_URL",
});

export async function deliverExternalChannel({ channel, to, title, message }) {
  const envKey = CHANNEL_WEBHOOK_ENV[channel];
  const webhookUrl = envKey ? process.env[envKey] : "";
  if (!webhookUrl) {
    return { ok: false, skipped: true, reason: `${channel}_PROVIDER_NOT_CONFIGURED` };
  }
  try {
    const resp = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel, to, title, message }),
    });
    if (!resp.ok) {
      return { ok: false, skipped: false, reason: `${channel}_HTTP_${resp.status}` };
    }
    return { ok: true, skipped: false, reason: "" };
  } catch (err) {
    return { ok: false, skipped: false, reason: err?.message || `${channel}_DELIVERY_FAILED` };
  }
}

function canExecuteModelOp(model, methodName) {
  if (mongoose.connection.readyState === 1) return true;
  return model[methodName] !== mongoose.Model[methodName];
}

async function resolveNotificationActorInstituteId(actor) {
  if (!actor || !actor.role) return null;
  if (actor.instituteId) return actor.instituteId;
  if (actor.role === "College") return actor.userId || null;
  if (actor.role === "TPO" && canExecuteModelOp(tbl_tpo, "findById")) {
    const tpo = await tbl_tpo.findById(actor.userId).select("institute_id tpo_college_id").lean();
    return resolveCanonicalTpoInstituteId(tpo);
  }
  if (actor.role === "Student" && canExecuteModelOp(tbl_student, "findById")) {
    const stu = await tbl_student.findById(actor.userId).select("institute_id college_id").lean();
    return resolveCanonicalStudentInstituteId(stu);
  }
  return null;
}

export async function dispatchDriveNotification({
  instituteId,
  driveId = null,
  eventType,
  recipients = [],
  context = {},
  idempotencySuffix = "",
  scheduledFor = null,
} = {}) {
  if (!instituteId || !mongoose.Types.ObjectId.isValid(instituteId)) return { dispatched: 0 };
  if (!Array.isArray(recipients) || recipients.length === 0) return { dispatched: 0 };
  if (!canExecuteModelOp(Notification, "findOneAndUpdate")) return { dispatched: 0 };

  const rendered = renderDriveNotificationTemplate(eventType, context);
  const instObjId = new mongoose.Types.ObjectId(instituteId);
  const driveObjId = driveId && mongoose.Types.ObjectId.isValid(driveId)
    ? new mongoose.Types.ObjectId(driveId)
    : null;

  const uniqueRecipients = [];
  const seenIds = new Set();
  for (const r of recipients) {
    const rId = String(r?.userId || r?.recipient_id || "").trim();
    if (!rId || !mongoose.Types.ObjectId.isValid(rId) || seenIds.has(rId)) continue;
    seenIds.add(rId);
    uniqueRecipients.push({
      userId: rId,
      role: r.role || r.recipient_role || "Student",
      email: typeof r.email === "string" ? r.email.trim() : "",
    });
  }
  if (uniqueRecipients.length === 0) return { dispatched: 0 };

  const prefMap = new Map();
  if (canExecuteModelOp(NotificationPreference, "find")) {
    const prefs = await NotificationPreference.find({
      institute_id: instObjId,
      user_id: { $in: uniqueRecipients.map((r) => new mongoose.Types.ObjectId(r.userId)) },
    }).lean();
    for (const p of prefs || []) {
      prefMap.set(String(p.user_id), p);
    }
  }

  let dispatched = 0;
  let deduplicated = 0;
  const suffix = idempotencySuffix ? String(idempotencySuffix) : "default";

  for (const rec of uniqueRecipients) {
    const pref = prefMap.get(rec.userId) || {
      in_app_enabled: true,
      email_enabled: true,
      reminders_enabled: true,
    };

    if (eventType === "DRIVE_REMINDER" && pref.reminders_enabled === false) {
      continue;
    }

    const allowInApp = rendered.isMandatory || pref.in_app_enabled !== false;
    const allowEmail = Boolean(rec.email) && (rendered.isMandatory || pref.email_enabled !== false);

    if (allowInApp) {
      const idempotencyKey = `${eventType}:${driveObjId || "none"}:${rec.userId}:${suffix}:IN_APP`.slice(0, 200);
      const isScheduled = Boolean(scheduledFor);
      try {
        const res = await Notification.findOneAndUpdate(
          { institute_id: instObjId, idempotency_key: idempotencyKey },
          {
            $setOnInsert: {
              institute_id: instObjId,
              recipient_id: new mongoose.Types.ObjectId(rec.userId),
              recipient_role: rec.role,
              drive_id: driveObjId,
              event_type: eventType,
              idempotency_key: idempotencyKey,
              title: rendered.title,
              message: rendered.message,
              deep_link: rendered.deepLink,
              channel: "IN_APP",
              delivery_status: isScheduled ? "PENDING" : "SENT",
              scheduled_for: scheduledFor || null,
              is_mandatory: rendered.isMandatory,
              metadata: {
                drive_name: context.driveName || "",
                company_name: context.companyName || "",
                stage_name: context.stageName || "",
              },
            },
          },
          { upsert: true, new: true },
        );
        if (res) dispatched += 1;
      } catch (err) {
        if (err?.code === 11000) deduplicated += 1;
      }
    }

    if (allowEmail && !scheduledFor) {
      const emailKey = `${eventType}:${driveObjId || "none"}:${rec.userId}:${suffix}:EMAIL`.slice(0, 200);
      try {
        const existingEmail = canExecuteModelOp(Notification, "findOne")
          ? await Notification.findOne({ institute_id: instObjId, idempotency_key: emailKey }).lean()
          : null;
        if (existingEmail) {
          deduplicated += 1;
          continue;
        }
        let deliveryStatus = "SENT";
        let failureReason = "";
        try {
          await sendEmail({
            to: rec.email,
            subject: rendered.title,
            html: rendered.html,
            text: rendered.text,
          });
        } catch (mailErr) {
          deliveryStatus = "FAILED";
          failureReason = String(mailErr?.message || "Email delivery failed").slice(0, 500);
        }

        await Notification.findOneAndUpdate(
          { institute_id: instObjId, idempotency_key: emailKey },
          {
            $setOnInsert: {
              institute_id: instObjId,
              recipient_id: new mongoose.Types.ObjectId(rec.userId),
              recipient_role: rec.role,
              drive_id: driveObjId,
              event_type: eventType,
              idempotency_key: emailKey,
              title: rendered.title,
              message: rendered.message,
              deep_link: rendered.deepLink,
              channel: "EMAIL",
              delivery_status: deliveryStatus,
              is_mandatory: rendered.isMandatory,
              failure_reason: failureReason,
              retry_count: deliveryStatus === "FAILED" ? 1 : 0,
            },
          },
          { upsert: true, new: true },
        );
      } catch {
        // Non-fatal
      }
    }
  }

  return { dispatched, deduplicated };
}

/**
 * S6-10: Dispatches permission-aware, idempotent application lifecycle notifications
 * reusing the canonical Notification & NotificationPreference infrastructure.
 */
export async function dispatchApplicationNotification({
  instituteId,
  applicationId,
  driveId = null,
  eventType,
  recipients = [],
  context = {},
  idempotencySuffix = "",
} = {}) {
  if (!instituteId || !mongoose.Types.ObjectId.isValid(instituteId)) return { dispatched: 0 };
  if (!applicationId || !mongoose.Types.ObjectId.isValid(applicationId)) return { dispatched: 0 };
  if (!Array.isArray(recipients) || recipients.length === 0) return { dispatched: 0 };
  if (!canExecuteModelOp(Notification, "findOneAndUpdate")) return { dispatched: 0 };

  const instObjId = new mongoose.Types.ObjectId(instituteId);
  const appObjId = new mongoose.Types.ObjectId(applicationId);
  const driveObjId = driveId && mongoose.Types.ObjectId.isValid(driveId)
    ? new mongoose.Types.ObjectId(driveId)
    : null;

  const uniqueRecipients = [];
  const seenIds = new Set();
  for (const r of recipients) {
    const rId = String(r?.userId || r?.recipient_id || "").trim();
    if (!rId || !mongoose.Types.ObjectId.isValid(rId) || seenIds.has(rId)) continue;
    seenIds.add(rId);
    uniqueRecipients.push({
      userId: rId,
      role: r.role || r.recipient_role || "Student",
      email: typeof r.email === "string" ? r.email.trim() : "",
    });
  }
  if (uniqueRecipients.length === 0) return { dispatched: 0 };

  const prefMap = new Map();
  if (canExecuteModelOp(NotificationPreference, "find")) {
    const prefs = await NotificationPreference.find({
      institute_id: instObjId,
      user_id: { $in: uniqueRecipients.map((r) => new mongoose.Types.ObjectId(r.userId)) },
    }).lean();
    for (const p of prefs || []) {
      prefMap.set(String(p.user_id), p);
    }
  }

  let dispatched = 0;
  let deduplicated = 0;
  const suffix = idempotencySuffix ? String(idempotencySuffix) : "default";

  for (const rec of uniqueRecipients) {
    const rendered = renderDriveNotificationTemplate(eventType, {
      ...context,
      recipientRole: rec.role,
    });
    const pref = prefMap.get(rec.userId) || {
      in_app_enabled: true,
      email_enabled: true,
    };

    const allowInApp = rendered.isMandatory || pref.in_app_enabled !== false;
    const allowEmail = Boolean(rec.email) && (rendered.isMandatory || pref.email_enabled !== false);

    if (allowInApp) {
      const idempotencyKey = `${eventType}:app-${appObjId}:${rec.userId}:${suffix}:IN_APP`.slice(0, 200);
      try {
        const res = await Notification.findOneAndUpdate(
          { institute_id: instObjId, idempotency_key: idempotencyKey },
          {
            $setOnInsert: {
              institute_id: instObjId,
              recipient_id: new mongoose.Types.ObjectId(rec.userId),
              recipient_role: rec.role,
              drive_id: driveObjId,
              application_id: appObjId,
              event_type: eventType,
              idempotency_key: idempotencyKey,
              title: rendered.title,
              message: rendered.message,
              deep_link: rendered.deepLink,
              channel: "IN_APP",
              delivery_status: "SENT",
              is_mandatory: rendered.isMandatory,
              metadata: {
                application_id: String(appObjId),
                opportunity_id: context.opportunityId ? String(context.opportunityId) : null,
                company_name: context.companyName || "",
                job_title: context.jobTitle || "",
                previous_status: context.previousStatus || null,
                new_status: context.newStatus || null,
                stage_name: context.stageName || "",
              },
            },
          },
          { upsert: true, new: true },
        );
        if (res) dispatched += 1;
      } catch (err) {
        if (err?.code === 11000) deduplicated += 1;
      }
    }

    if (allowEmail) {
      const emailKey = `${eventType}:app-${appObjId}:${rec.userId}:${suffix}:EMAIL`.slice(0, 200);
      try {
        const existingEmail = canExecuteModelOp(Notification, "findOne")
          ? await Notification.findOne({ institute_id: instObjId, idempotency_key: emailKey }).lean()
          : null;
        if (existingEmail) {
          deduplicated += 1;
          continue;
        }
        let deliveryStatus = "SENT";
        let failureReason = "";
        try {
          await sendEmail({
            to: rec.email,
            subject: rendered.title,
            html: rendered.html,
            text: rendered.text,
          });
        } catch (mailErr) {
          deliveryStatus = "FAILED";
          failureReason = String(mailErr?.message || "Email delivery failed").slice(0, 500);
        }

        await Notification.findOneAndUpdate(
          { institute_id: instObjId, idempotency_key: emailKey },
          {
            $setOnInsert: {
              institute_id: instObjId,
              recipient_id: new mongoose.Types.ObjectId(rec.userId),
              recipient_role: rec.role,
              drive_id: driveObjId,
              application_id: appObjId,
              event_type: eventType,
              idempotency_key: emailKey,
              title: rendered.title,
              message: rendered.message,
              deep_link: rendered.deepLink,
              channel: "EMAIL",
              delivery_status: deliveryStatus,
              is_mandatory: rendered.isMandatory,
              failure_reason: failureReason,
              retry_count: deliveryStatus === "FAILED" ? 1 : 0,
            },
          },
          { upsert: true, new: true },
        );
      } catch {
        // Non-fatal
      }
    }
  }

  return { dispatched, deduplicated };
}

const NON_INSTITUTE_BOUND_NOTIFICATION_ROLES = new Set([
  "Admin",
  "Super Admin",
  "Company",
  "Recruiter",
  "University",
]);

function requiresInstituteNotificationScope(actor) {
  return !NON_INSTITUTE_BOUND_NOTIFICATION_ROLES.has(actor?.role) &&
    !NON_INSTITUTE_BOUND_NOTIFICATION_ROLES.has(actor?.canonicalRole);
}

export async function getUnreadNotificationCount(actor) {
  if (!actor || !actor.userId || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!mongoose.Types.ObjectId.isValid(actor.userId)) {
    throw new UnauthorizedError("Invalid authenticated user ID");
  }
  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (requiresInstituteNotificationScope(actor) && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }
  if (!canExecuteModelOp(Notification, "countDocuments")) {
    return { unread_count: 0 };
  }
  const filter = {
    recipient_id: new mongoose.Types.ObjectId(actor.userId),
    is_read: false,
    delivery_status: { $ne: "CANCELLED" },
  };
  if (instituteId) {
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }
  const unreadCount = await Notification.countDocuments(filter);
  return { unread_count: unreadCount || 0 };
}

export async function cancelPendingDriveReminders(driveId, instituteId) {
  if (!driveId || !instituteId || !canExecuteModelOp(Notification, "updateMany")) {
    return { cancelled: 0 };
  }
  const res = await Notification.updateMany(
    {
      institute_id: new mongoose.Types.ObjectId(instituteId),
      drive_id: new mongoose.Types.ObjectId(driveId),
      event_type: "DRIVE_REMINDER",
      delivery_status: "PENDING",
    },
    { $set: { delivery_status: "CANCELLED" } },
  );
  return { cancelled: res?.modifiedCount || 0 };
}

export async function listUserNotifications(actor, query = {}) {
  if (!actor || !actor.userId || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!mongoose.Types.ObjectId.isValid(actor.userId)) {
    throw new UnauthorizedError("Invalid authenticated user ID");
  }

  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (requiresInstituteNotificationScope(actor) && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  const filter = {
    recipient_id: new mongoose.Types.ObjectId(actor.userId),
    delivery_status: { $ne: "CANCELLED" },
  };
  if (instituteId) {
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }
  if (query.unreadOnly === "true" || query.unreadOnly === true) {
    filter.is_read = false;
  }

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);

  if (!canExecuteModelOp(Notification, "find")) {
    return { notifications: [], total: 0, unread_count: 0, page: safePage, limit: safeLimit };
  }

  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    canExecuteModelOp(Notification, "countDocuments")
      ? Notification.countDocuments(filter)
      : Promise.resolve(0),
    canExecuteModelOp(Notification, "countDocuments")
      ? Notification.countDocuments({ ...filter, is_read: false })
      : Promise.resolve(0),
  ]);

  return {
    notifications,
    total,
    unread_count: unreadCount,
    page: safePage,
    limit: safeLimit,
  };
}

export async function markNotificationRead(notificationId, actor) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!notificationId || !mongoose.Types.ObjectId.isValid(notificationId)) {
    throw new BadRequestError("Invalid notification ID");
  }

  const instituteId = await resolveNotificationActorInstituteId(actor);
  const filter = {
    _id: new mongoose.Types.ObjectId(notificationId),
    recipient_id: new mongoose.Types.ObjectId(actor.userId),
  };
  if (requiresInstituteNotificationScope(actor)) {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  } else if (instituteId) {
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const now = new Date();
  const updated = await Notification.findOneAndUpdate(
    filter,
    { $set: { is_read: true, read_at: now } },
    { new: true },
  ).lean();

  if (!updated) {
    throw new NotFoundError("Notification not found");
  }
  return updated;
}

export async function markAllNotificationsRead(actor) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }

  const instituteId = await resolveNotificationActorInstituteId(actor);
  const filter = {
    recipient_id: new mongoose.Types.ObjectId(actor.userId),
    is_read: false,
  };
  if (requiresInstituteNotificationScope(actor)) {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  } else if (instituteId) {
    filter.institute_id = new mongoose.Types.ObjectId(instituteId);
  }

  const res = canExecuteModelOp(Notification, "updateMany")
    ? await Notification.updateMany(filter, { $set: { is_read: true, read_at: new Date() } })
    : { modifiedCount: 0 };

  return { marked_read_count: res?.modifiedCount || 0 };
}

export async function getNotificationPreferences(actor) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }
  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (requiresInstituteNotificationScope(actor) && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  const filter = { user_id: new mongoose.Types.ObjectId(actor.userId) };
  if (instituteId) filter.institute_id = new mongoose.Types.ObjectId(instituteId);

  const pref = canExecuteModelOp(NotificationPreference, "findOne")
    ? await NotificationPreference.findOne(filter).lean()
    : null;

  return (
    pref || {
      user_id: String(actor.userId),
      institute_id: instituteId ? String(instituteId) : null,
      in_app_enabled: true,
      email_enabled: true,
      sms_enabled: false,
      whatsapp_enabled: false,
      push_enabled: true,
      phone_number: "",
      push_tokens: [],
      reminders_enabled: true,
    }
  );
}

export async function updateNotificationPreferences(payload = {}, actor) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }
  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (requiresInstituteNotificationScope(actor) && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  const setFields = { user_role: actor.role };
  if (payload.in_app_enabled !== undefined) {
    setFields.in_app_enabled = Boolean(payload.in_app_enabled);
  }
  if (payload.email_enabled !== undefined) {
    setFields.email_enabled = Boolean(payload.email_enabled);
  }
  if (payload.sms_enabled !== undefined) {
    setFields.sms_enabled = Boolean(payload.sms_enabled);
  }
  if (payload.whatsapp_enabled !== undefined) {
    setFields.whatsapp_enabled = Boolean(payload.whatsapp_enabled);
  }
  if (payload.push_enabled !== undefined) {
    setFields.push_enabled = Boolean(payload.push_enabled);
  }
  if (payload.phone_number !== undefined) {
    setFields.phone_number = String(payload.phone_number || "").trim().slice(0, 32);
  }
  if (Array.isArray(payload.push_tokens)) {
    setFields.push_tokens = payload.push_tokens.map((t) => String(t).trim()).filter(Boolean).slice(0, 10);
  }
  if (payload.reminders_enabled !== undefined) {
    setFields.reminders_enabled = Boolean(payload.reminders_enabled);
  }

  const prefFilter = { user_id: new mongoose.Types.ObjectId(actor.userId) };
  if (instituteId) prefFilter.institute_id = new mongoose.Types.ObjectId(instituteId);

  const updated = await NotificationPreference.findOneAndUpdate(
    prefFilter,
    { $set: setFields },
    { upsert: true, new: true },
  ).lean();

  return updated;
}

export async function listNotificationTemplates(actor) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }
  const instituteId = await resolveNotificationActorInstituteId(actor);
  const filter = instituteId
    ? { $or: [{ institute_id: new mongoose.Types.ObjectId(instituteId) }, { institute_id: null }] }
    : {};
  return tbl_training_notification_template.find(filter).sort({ createdAt: -1 }).lean();
}

export async function createNotificationTemplate(payload = {}, actor) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }
  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (actor.role !== "Admin" && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }
  const name = String(payload.name || "").trim();
  const category = String(payload.category || "GENERAL").trim();
  const title_template = String(payload.title_template || "").trim();
  const message_template = String(payload.message_template || "").trim();
  if (!name || !title_template || !message_template) {
    throw new BadRequestError("name, title_template, and message_template are required");
  }
  return tbl_training_notification_template.create({
    institute_id: instituteId ? new mongoose.Types.ObjectId(instituteId) : null,
    name,
    category,
    title_template,
    message_template,
    action_url_template: String(payload.action_url_template || "/dashboard/notifications").trim(),
    priority: ["LOW", "NORMAL", "HIGH", "CRITICAL"].includes(payload.priority) ? payload.priority : "NORMAL",
    is_active: payload.is_active !== false,
    created_by: mongoose.Types.ObjectId.isValid(actor.userId) ? new mongoose.Types.ObjectId(actor.userId) : null,
  });
}

export async function updateNotificationTemplate(templateId, payload = {}, actor) {
  if (!mongoose.Types.ObjectId.isValid(templateId)) {
    throw new BadRequestError("Invalid template ID");
  }
  const existing = await tbl_training_notification_template.findById(templateId);
  if (!existing) throw new NotFoundError("Notification template not found");

  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (actor.role !== "Admin" && existing.institute_id && String(existing.institute_id) !== String(instituteId)) {
    throw new UnauthorizedError("Cross-institute template access denied");
  }

  for (const field of ["name", "category", "title_template", "message_template", "action_url_template"]) {
    if (payload[field] !== undefined) existing[field] = String(payload[field]).trim();
  }
  if (["LOW", "NORMAL", "HIGH", "CRITICAL"].includes(payload.priority)) {
    existing.priority = payload.priority;
  }
  if (payload.is_active !== undefined) {
    existing.is_active = Boolean(payload.is_active);
  }
  await existing.save();
  return existing;
}

export async function deleteNotificationTemplate(templateId, actor) {
  if (!mongoose.Types.ObjectId.isValid(templateId)) {
    throw new BadRequestError("Invalid template ID");
  }
  const existing = await tbl_training_notification_template.findById(templateId);
  if (!existing) throw new NotFoundError("Notification template not found");

  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (actor.role !== "Admin" && existing.institute_id && String(existing.institute_id) !== String(instituteId)) {
    throw new UnauthorizedError("Cross-institute template access denied");
  }
  await tbl_training_notification_template.findByIdAndDelete(templateId);
  return { deleted: true };
}

function interpolateTemplate(tpl = "", variables = {}) {
  return String(tpl || "").replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key) => {
    const val = variables[key];
    return val !== undefined && val !== null ? String(val) : "";
  });
}

export async function sendCustomNotification(payload = {}, actor = {}, { io = null } = {}) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }

  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (actor.role !== "Admin" && !instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  let title = String(payload.title || "").trim();
  let message = String(payload.message || "").trim();
  let category = String(payload.category || "GENERAL").trim().toUpperCase();
  let deepLink = String(payload.deep_link || payload.action_url || "/dashboard/notifications").trim();
  let priority = ["LOW", "NORMAL", "HIGH", "CRITICAL"].includes(payload.priority)
    ? payload.priority
    : "NORMAL";

  if (payload.template_id) {
    if (!mongoose.Types.ObjectId.isValid(payload.template_id)) {
      throw new BadRequestError("Invalid template_id");
    }
    const tpl = await tbl_training_notification_template.findById(payload.template_id).lean();
    if (!tpl) {
      throw new NotFoundError("Notification template not found");
    }
    const vars = payload.variables && typeof payload.variables === "object" ? payload.variables : {};
    title = title || interpolateTemplate(tpl.title_template, vars);
    message = message || interpolateTemplate(tpl.message_template, vars);
    category = tpl.category || category;
    deepLink = payload.deep_link || tpl.action_url_template || deepLink;
    priority = payload.priority || tpl.priority || priority;
  }

  if (!title || !message) {
    throw new BadRequestError("title and message are required");
  }

  const allowedChannels = new Set(["IN_APP", "EMAIL", "PUSH", "SMS", "WHATSAPP"]);
  const requestedChannels = Array.isArray(payload.channels) && payload.channels.length > 0
    ? payload.channels.map((c) => String(c || "").trim().toUpperCase()).filter((c) => allowedChannels.has(c))
    : ["IN_APP", "PUSH"];

  const channels = requestedChannels.length > 0 ? requestedChannels : ["IN_APP", "PUSH"];

  let recipients = [];
  if (Array.isArray(payload.recipient_ids) && payload.recipient_ids.length > 0) {
    const validIds = payload.recipient_ids.filter((id) => mongoose.Types.ObjectId.isValid(id));
    recipients = validIds.map((id) => ({
      userId: String(id),
      role: payload.target_role || "Student",
      email: "",
      phone: "",
    }));
  } else if (canExecuteModelOp(tbl_student, "find")) {
    const stuFilter = { is_deleted: { $ne: true } };
    if (instituteId && mongoose.Types.ObjectId.isValid(instituteId)) {
      const instObj = new mongoose.Types.ObjectId(instituteId);
      stuFilter.$or = [{ institute_id: instObj }, { college_id: instObj }];
    }
    const students = await tbl_student
      .find(stuFilter)
      .select("_id student_email student_mobile")
      .limit(500)
      .lean();
    recipients = (students || []).map((s) => ({
      userId: String(s._id),
      role: "Student",
      email: s.student_email || "",
      phone: s.student_mobile || "",
    }));
  }

  if (recipients.length === 0) {
    return { sent: 0, push_dispatched: 0, email_dispatched: 0, sms_dispatched: 0, whatsapp_dispatched: 0, channels };
  }

  let sent = 0;
  let pushDispatched = 0;
  let emailDispatched = 0;
  let smsDispatched = 0;
  let whatsappDispatched = 0;
  const instObjId =
    instituteId && mongoose.Types.ObjectId.isValid(instituteId)
      ? new mongoose.Types.ObjectId(instituteId)
      : new mongoose.Types.ObjectId();
  const batchKey = Date.now();
  const primaryChannel = channels[0] || "IN_APP";

  for (const r of recipients) {
    const doc = await Notification.create({
      institute_id: instObjId,
      recipient_id: new mongoose.Types.ObjectId(r.userId),
      recipient_role: r.role || "Student",
      notification_category: category,
      event_type: "CUSTOM_ANNOUNCEMENT",
      idempotency_key: `custom-${batchKey}-${r.userId}`,
      priority,
      title,
      message,
      deep_link: deepLink,
      channel: primaryChannel,
      is_read: false,
      delivery_status: "SENT",
      metadata: { channels },
    });
    sent += 1;

    if (channels.includes("PUSH")) {
      if (io) {
        io.to(`user-${r.userId}`).emit("notification:new", {
          _id: doc._id,
          title: doc.title,
          message: doc.message,
          category: doc.notification_category,
          priority: doc.priority,
          deep_link: doc.deep_link,
          createdAt: doc.createdAt,
        });
        pushDispatched += 1;
      }
      if (process.env.PUSH_WEBHOOK_URL) {
        await deliverExternalChannel({
          channel: "PUSH",
          to: r.userId,
          title,
          message,
        }).catch(() => {});
      }
    }

    if (channels.includes("EMAIL") && r.email) {
      await sendEmail({
        to: r.email,
        subject: title,
        text: message,
      }).then(() => {
        emailDispatched += 1;
      }).catch(() => {});
    }

    if (channels.includes("SMS") && r.phone) {
      await deliverExternalChannel({
        channel: "SMS",
        to: r.phone,
        title,
        message,
      }).then(() => {
        smsDispatched += 1;
      }).catch(() => {});
    }

    if (channels.includes("WHATSAPP") && r.phone) {
      await deliverExternalChannel({
        channel: "WHATSAPP",
        to: r.phone,
        title,
        message,
      }).then(() => {
        whatsappDispatched += 1;
      }).catch(() => {});
    }
  }

  return {
    sent,
    push_dispatched: pushDispatched,
    email_dispatched: emailDispatched,
    sms_dispatched: smsDispatched,
    whatsapp_dispatched: whatsappDispatched,
    channels,
  };
}
