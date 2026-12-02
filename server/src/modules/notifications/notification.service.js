import mongoose from "mongoose";
import Notification, { NotificationPreference } from "./notification.model.js";
import { renderDriveNotificationTemplate } from "./notification.templates.js";
import { sendEmail } from "../../utils/sendEmail.js";
import { resolveCanonicalStudentInstituteId, resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_student from "../student/student.model.js";
import { BadRequestError, NotFoundError, UnauthorizedError } from "../../errors/customErrors.js";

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

export async function getUnreadNotificationCount(actor) {
  if (!actor || !actor.userId || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!mongoose.Types.ObjectId.isValid(actor.userId)) {
    throw new UnauthorizedError("Invalid authenticated user ID");
  }
  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (actor.role !== "Admin" && !instituteId) {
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
  if (actor.role !== "Admin" && !instituteId) {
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
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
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
  if (actor.role !== "Admin") {
    if (!instituteId) throw new UnauthorizedError("Unable to resolve institute scope");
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
  if (actor.role !== "Admin" && !instituteId) {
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
      reminders_enabled: true,
    }
  );
}

export async function updateNotificationPreferences(payload = {}, actor) {
  if (!actor || !actor.userId) {
    throw new UnauthorizedError("Authentication required");
  }
  const instituteId = await resolveNotificationActorInstituteId(actor);
  if (!instituteId) {
    throw new UnauthorizedError("Unable to resolve institute scope");
  }

  const setFields = { user_role: actor.role };
  if (payload.in_app_enabled !== undefined) {
    setFields.in_app_enabled = Boolean(payload.in_app_enabled);
  }
  if (payload.email_enabled !== undefined) {
    setFields.email_enabled = Boolean(payload.email_enabled);
  }
  if (payload.reminders_enabled !== undefined) {
    setFields.reminders_enabled = Boolean(payload.reminders_enabled);
  }

  const updated = await NotificationPreference.findOneAndUpdate(
    {
      institute_id: new mongoose.Types.ObjectId(instituteId),
      user_id: new mongoose.Types.ObjectId(actor.userId),
    },
    { $set: setFields },
    { upsert: true, new: true },
  ).lean();

  return updated;
}
