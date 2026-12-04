import mongoose from "mongoose";
import Notification, { NotificationPreference } from "./notification.model.js";
import tbl_test_notification_job, {
  TEST_NOTIFICATION_EVENT_TYPE,
  TEST_NOTIFICATION_JOB_STATUS,
} from "./testNotificationJob.model.js";
import tbl_practice_schedule, {
  PRACTICE_SCHEDULE_STATUS,
} from "../scheduledPractice/scheduledPractice.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import { sendEmail } from "../../utils/sendEmail.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import { toObjectId } from "../exam/aptitude.service.js";

const MANDATORY_TEST_EVENTS = new Set([
  TEST_NOTIFICATION_EVENT_TYPE.TEST_CANCELLED,
  TEST_NOTIFICATION_EVENT_TYPE.TEST_RESCHEDULED,
]);

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "findOne") {
  if (!model || typeof model[method] !== "function") return false;
  if (mongoose.connection.readyState === 1) return true;
  return model[method] !== mongoose.Model[method];
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

export function formatInTimezone(dateValue, timezone = "UTC") {
  const dt = new Date(dateValue);
  if (Number.isNaN(dt.getTime())) return "TBD";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(dt);
  } catch {
    return dt.toISOString();
  }
}

export function buildTestNotificationIdempotencyKey({
  scheduleId,
  studentId,
  scheduleVersion = 1,
  eventType,
  intervalMinutes = 0,
  channel = "IN_APP",
}) {
  return `TEST:${String(scheduleId)}:${String(studentId)}:v${scheduleVersion}:${eventType}:${intervalMinutes}:${channel}`;
}

export function renderTestNotificationTemplate(eventType, context = {}) {
  const testName = String(context.title || "Practice Test").trim();
  const tz = context.timezone || "UTC";
  const whenText = context.start_at ? formatInTimezone(context.start_at, tz) : "scheduled time";
  const oldWhenText = context.old_start_at ? formatInTimezone(context.old_start_at, tz) : "";
  const interval = Number(context.interval_minutes || 0);
  const reason = context.reason ? ` Reason: ${context.reason}.` : "";
  const deepLink = "/dashboard/student/preparation/scheduled-tests";

  switch (eventType) {
    case TEST_NOTIFICATION_EVENT_TYPE.TEST_SCHEDULED:
      return {
        title: "New Practice Test Scheduled",
        message: `A new practice test, ${testName}, has been scheduled for ${whenText}.`,
        actionLabel: "View Test",
        deepLink,
        isMandatory: false,
      };
    case TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER:
      if (interval === 1440) {
        return {
          title: "Practice Test Tomorrow",
          message: `Your practice test ${testName} is scheduled for tomorrow (${whenText}).`,
          actionLabel: "View Schedule",
          deepLink,
          isMandatory: false,
        };
      }
      if (interval === 60) {
        return {
          title: "Practice Test Starting Soon",
          message: `Your practice test ${testName} starts in approximately one hour.`,
          actionLabel: "View Test",
          deepLink,
          isMandatory: false,
        };
      }
      return {
        title: "Upcoming Practice Test Reminder",
        message: `Your practice test ${testName} starts in ${interval} minutes (${whenText}).`,
        actionLabel: "View Test",
        deepLink,
        isMandatory: false,
      };
    case TEST_NOTIFICATION_EVENT_TYPE.TEST_STARTING:
      return {
        title: "Your Practice Test Is Now Available",
        message: `${testName} is now available. Open the test details to begin if you are eligible.`,
        actionLabel: "Start Test",
        deepLink,
        isMandatory: false,
      };
    case TEST_NOTIFICATION_EVENT_TYPE.TEST_RESCHEDULED:
      return {
        title: "Practice Test Rescheduled",
        message: `Your test ${testName} has been rescheduled from ${oldWhenText || "earlier time"} to ${whenText}.${reason}`,
        actionLabel: "View Updated Schedule",
        deepLink,
        isMandatory: true,
      };
    case TEST_NOTIFICATION_EVENT_TYPE.TEST_CANCELLED:
      return {
        title: "Practice Test Cancelled",
        message: `Your scheduled test ${testName} (${whenText}) has been cancelled.${reason}`,
        actionLabel: "View Details",
        deepLink,
        isMandatory: true,
      };
    default:
      return {
        title: "Practice Test Details Updated",
        message: `Important details for ${testName} (${whenText}) have been updated.`,
        actionLabel: "View Test",
        deepLink,
        isMandatory: false,
      };
  }
}

export function validateReminderIntervals(intervals = []) {
  if (!Array.isArray(intervals)) throw httpError(400, "reminder_intervals_minutes must be an array");
  const clean = [];
  const seen = new Set();
  for (const raw of intervals) {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0 || num > 10080) {
      throw httpError(400, `Invalid reminder interval: ${raw}`);
    }
    if (!seen.has(num)) {
      seen.add(num);
      clean.push(num);
    }
  }
  return clean.sort((a, b) => b - a);
}

async function resolveManagerInstitute(actor = {}, bodyOrQuery = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!["Admin", "TPO", "College"].includes(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College can manage test notifications");
  }
  if (actor.role === "Admin") {
    const inst = bodyOrQuery.institute_id || bodyOrQuery.instituteId || actor.instituteId || null;
    return inst ? toObjectId(inst, "institute_id") : null;
  }
  if (actor.role === "TPO") {
    const tpo = isModelActive(tbl_tpo, "findById")
      ? await tbl_tpo.findById(actor.userId).lean()
      : null;
    const tpoInst = tpo ? resolveCanonicalTpoInstituteId(tpo) : actor.instituteId || null;
    if (!tpoInst) throw httpError(403, "TPO institute scope is not configured");
    return toObjectId(tpoInst, "institute_id");
  }
  const inst = actor.instituteId || actor.collegeId || actor.userId;
  if (!inst) throw httpError(403, "Institute scope is not configured");
  return toObjectId(inst, "institute_id");
}

async function getStudentPreferenceSafe(instituteId, studentId) {
  if (!isModelActive(NotificationPreference, "findOne")) {
    return { in_app_enabled: true, email_enabled: true, reminders_enabled: true };
  }
  const pref = await resolveQuery(
    NotificationPreference.findOne({ institute_id: instituteId, user_id: studentId }),
  );
  return (
    pref || {
      in_app_enabled: true,
      email_enabled: true,
      reminders_enabled: true,
    }
  );
}

async function deliverNotificationRecord({
  instituteId,
  studentId,
  schedule,
  scheduleVersion,
  eventType,
  intervalMinutes = 0,
  channel = "IN_APP",
  oldStartAt = null,
  reason = "",
  emailSender = null,
}) {
  const isMandatory = MANDATORY_TEST_EVENTS.has(eventType);
  const pref = await getStudentPreferenceSafe(instituteId, studentId);

  if (!isMandatory) {
    if (eventType === TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER && pref.reminders_enabled === false) {
      return { skipped: true, reason: "REMINDERS_DISABLED" };
    }
    if (channel === "IN_APP" && pref.in_app_enabled === false) {
      return { skipped: true, reason: "IN_APP_DISABLED" };
    }
    if (channel === "EMAIL" && pref.email_enabled === false) {
      return { skipped: true, reason: "EMAIL_DISABLED" };
    }
  }

  const idempotencyKey = buildTestNotificationIdempotencyKey({
    scheduleId: schedule._id,
    studentId,
    scheduleVersion,
    eventType,
    intervalMinutes,
    channel,
  });

  if (isModelActive(Notification, "findOne")) {
    const existing = await Notification.findOne({
      institute_id: instituteId,
      idempotency_key: idempotencyKey,
    });
    if (existing) return { duplicate: true, notification: existing };
  }

  const tpl = renderTestNotificationTemplate(eventType, {
    title: schedule.title,
    start_at: schedule.start_at,
    old_start_at: oldStartAt,
    timezone: schedule.timezone || "UTC",
    interval_minutes: intervalMinutes,
    reason,
  });

  let deliveryStatus = "SENT";
  let failureReason = "";

  if (channel === "EMAIL") {
    try {
      if (typeof emailSender === "function") {
        await emailSender({
          toStudentId: studentId,
          subject: tpl.title,
          text: tpl.message,
        });
      } else if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
        const stu = isModelActive(tbl_student, "findById")
          ? await resolveQuery(tbl_student.findById(studentId))
          : null;
        const toEmail = stu?.student_email || stu?.email;
        if (!toEmail) throw new Error("Student email address not found");
        await sendEmail({ to: toEmail, subject: tpl.title, text: tpl.message });
      } else {
        throw new Error("Email provider is not configured");
      }
    } catch (err) {
      deliveryStatus = "FAILED";
      failureReason = err.message || "Email provider failure";
    }
  }

  const notif = isModelActive(Notification, "create")
    ? await Notification.create({
        institute_id: instituteId,
        recipient_id: studentId,
        recipient_role: "Student",
        event_type: eventType,
        idempotency_key: idempotencyKey,
        title: tpl.title,
        message: tpl.message,
        deep_link: tpl.deepLink,
        channel,
        delivery_status: deliveryStatus,
        is_mandatory: tpl.isMandatory,
        failure_reason: failureReason,
        metadata: {
          schedule_id: String(schedule._id),
          schedule_version: scheduleVersion,
          interval_minutes: intervalMinutes,
          action_label: tpl.actionLabel,
        },
      })
    : { idempotency_key: idempotencyKey, delivery_status: deliveryStatus };

  if (deliveryStatus === "FAILED") {
    throw new Error(failureReason);
  }
  return { delivered: true, notification: notif };
}

export async function cancelPendingTestNotificationJobs(scheduleId) {
  if (!isModelActive(tbl_test_notification_job, "updateMany")) return { cancelledCount: 0 };
  const res = await tbl_test_notification_job.updateMany(
    {
      schedule_id: toObjectId(scheduleId, "scheduleId"),
      status: TEST_NOTIFICATION_JOB_STATUS.PENDING,
    },
    { $set: { status: TEST_NOTIFICATION_JOB_STATUS.CANCELLED } },
  );
  return { cancelledCount: res?.modifiedCount ?? 0 };
}

export async function scheduleTestNotificationsForEvent({
  schedule,
  studentIds = [],
  eventType = TEST_NOTIFICATION_EVENT_TYPE.TEST_SCHEDULED,
  scheduleVersion = 1,
  oldStartAt = null,
  reason = "",
  now = new Date(),
  emailSender = null,
}) {
  if (!schedule || !schedule._id) throw httpError(400, "Valid schedule is required");
  const instituteId = schedule.institute_id || toObjectId(new mongoose.Types.ObjectId(), "institute_id");

  if (
    eventType === TEST_NOTIFICATION_EVENT_TYPE.TEST_CANCELLED ||
    eventType === TEST_NOTIFICATION_EVENT_TYPE.TEST_RESCHEDULED
  ) {
    await cancelPendingTestNotificationJobs(schedule._id);
  }

  let immediateSent = 0;
  let jobsScheduled = 0;
  const startMs = new Date(schedule.start_at).getTime();
  const nowMs = now.getTime();
  const intervals =
    Array.isArray(schedule.reminder_intervals_minutes) &&
    schedule.reminder_intervals_minutes.length > 0
      ? validateReminderIntervals(schedule.reminder_intervals_minutes)
      : [1440, 60];

  for (const stuId of studentIds) {
    // Send immediate event notification
    const res = await deliverNotificationRecord({
      instituteId,
      studentId: stuId,
      schedule,
      scheduleVersion,
      eventType,
      intervalMinutes: 0,
      channel: "IN_APP",
      oldStartAt,
      reason,
      emailSender,
    });
    if (res.delivered) immediateSent += 1;

    // Schedule future reminder + TEST_STARTING jobs if schedule is active
    if (
      [
        TEST_NOTIFICATION_EVENT_TYPE.TEST_SCHEDULED,
        TEST_NOTIFICATION_EVENT_TYPE.TEST_RESCHEDULED,
      ].includes(eventType) &&
      schedule.status !== PRACTICE_SCHEDULE_STATUS.CANCELLED &&
      isModelActive(tbl_test_notification_job, "create")
    ) {
      for (const iv of intervals) {
        const execMs = startMs - iv * 60 * 1000;
        if (execMs <= nowMs) continue; // avoid scheduling past reminders
        const jobKey = buildTestNotificationIdempotencyKey({
          scheduleId: schedule._id,
          studentId: stuId,
          scheduleVersion,
          eventType: TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER,
          intervalMinutes: iv,
          channel: "IN_APP",
        });
        const existingJob = isModelActive(tbl_test_notification_job, "findOne")
          ? await tbl_test_notification_job.findOne({ idempotency_key: jobKey })
          : null;
        if (!existingJob) {
          await tbl_test_notification_job.create({
            institute_id: instituteId,
            schedule_id: schedule._id,
            student_id: stuId,
            schedule_version: scheduleVersion,
            event_type: TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER,
            interval_minutes: iv,
            channel: "IN_APP",
            scheduled_for: new Date(execMs),
            status: TEST_NOTIFICATION_JOB_STATUS.PENDING,
            idempotency_key: jobKey,
          });
          jobsScheduled += 1;
        }
      }

      if (startMs > nowMs) {
        const startKey = buildTestNotificationIdempotencyKey({
          scheduleId: schedule._id,
          studentId: stuId,
          scheduleVersion,
          eventType: TEST_NOTIFICATION_EVENT_TYPE.TEST_STARTING,
          intervalMinutes: 0,
          channel: "IN_APP",
        });
        const existingStartJob = isModelActive(tbl_test_notification_job, "findOne")
          ? await tbl_test_notification_job.findOne({ idempotency_key: startKey })
          : null;
        if (!existingStartJob) {
          await tbl_test_notification_job.create({
            institute_id: instituteId,
            schedule_id: schedule._id,
            student_id: stuId,
            schedule_version: scheduleVersion,
            event_type: TEST_NOTIFICATION_EVENT_TYPE.TEST_STARTING,
            interval_minutes: 0,
            channel: "IN_APP",
            scheduled_for: new Date(startMs),
            status: TEST_NOTIFICATION_JOB_STATUS.PENDING,
            idempotency_key: startKey,
          });
          jobsScheduled += 1;
        }
      }
    }
  }

  return { immediateSent, jobsScheduled };
}

export async function processDueTestNotificationJobs(now = new Date(), emailSender = null) {
  if (!isModelActive(tbl_test_notification_job, "find")) {
    return { processedCount: 0, sentCount: 0, failedCount: 0, cancelledCount: 0 };
  }

  const dueJobs = await resolveQuery(
    tbl_test_notification_job.find({
      status: TEST_NOTIFICATION_JOB_STATUS.PENDING,
      scheduled_for: { $lte: now },
    }),
  );

  let sentCount = 0;
  let failedCount = 0;
  let cancelledCount = 0;

  for (const job of dueJobs) {
    // Atomic claim to prevent duplicate processing across concurrent workers
    if (isModelActive(tbl_test_notification_job, "findOneAndUpdate")) {
      const claimed = await tbl_test_notification_job.findOneAndUpdate(
        { _id: job._id, status: TEST_NOTIFICATION_JOB_STATUS.PENDING },
        { $set: { status: TEST_NOTIFICATION_JOB_STATUS.PROCESSING } },
        { new: true },
      );
      if (!claimed) continue;
    }

    const schedule = isModelActive(tbl_practice_schedule, "findById")
      ? await resolveQuery(tbl_practice_schedule.findById(job.schedule_id))
      : null;
    const isStaleVersion =
      schedule?.schedule_version &&
      job.schedule_version &&
      Number(job.schedule_version) !== Number(schedule.schedule_version);
    if (
      !schedule ||
      schedule.is_deleted ||
      schedule.status === PRACTICE_SCHEDULE_STATUS.CANCELLED ||
      isStaleVersion
    ) {
      if (isModelActive(tbl_test_notification_job, "findByIdAndUpdate")) {
        await tbl_test_notification_job.findByIdAndUpdate(job._id, {
          status: TEST_NOTIFICATION_JOB_STATUS.CANCELLED,
        });
      }
      cancelledCount += 1;
      continue;
    }

    try {
      await deliverNotificationRecord({
        instituteId: job.institute_id,
        studentId: job.student_id,
        schedule,
        scheduleVersion: job.schedule_version || 1,
        eventType: job.event_type,
        intervalMinutes: job.interval_minutes || 0,
        channel: job.channel || "IN_APP",
        emailSender,
      });
      if (isModelActive(tbl_test_notification_job, "findByIdAndUpdate")) {
        await tbl_test_notification_job.findByIdAndUpdate(job._id, {
          status: TEST_NOTIFICATION_JOB_STATUS.SENT,
          processed_at: now,
        });
      }
      sentCount += 1;
    } catch (err) {
      const nextRetry = Number(job.retry_count || 0) + 1;
      const exhausted = nextRetry >= Number(job.max_retries || 3);
      if (isModelActive(tbl_test_notification_job, "findByIdAndUpdate")) {
        await tbl_test_notification_job.findByIdAndUpdate(job._id, {
          retry_count: nextRetry,
          status: exhausted
            ? TEST_NOTIFICATION_JOB_STATUS.FAILED
            : TEST_NOTIFICATION_JOB_STATUS.PENDING,
          failure_reason: err.message || "Delivery error",
        });
      }
      failedCount += 1;
    }
  }

  return { processedCount: dueJobs.length, sentCount, failedCount, cancelledCount };
}

// ==================== STUDENT & ADMIN API HANDLERS ====================

export async function getStudentTestNotifications(query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role !== "Student") throw httpError(403, "Only students can view student test notifications");
  const studentId = toObjectId(actor.userId, "student_id");

  const filter = {
    recipient_id: studentId,
    event_type: { $in: Object.values(TEST_NOTIFICATION_EVENT_TYPE) },
  };
  if (query.unread_only === "true") filter.is_read = false;

  const notifications = isModelActive(Notification, "find")
    ? await resolveQuery(Notification.find(filter))
    : [];
  return { notifications };
}

export async function markTestNotificationRead(notificationId, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const notif = await Notification.findById(toObjectId(notificationId, "notificationId"));
  if (!notif) throw httpError(404, "Notification not found");
  if (String(notif.recipient_id) !== String(actor.userId)) {
    throw httpError(403, "Cannot modify another student's notification");
  }
  notif.is_read = true;
  notif.read_at = new Date();
  if (typeof notif.save === "function") await notif.save();
  return notif;
}

export async function getStudentNotificationPreferences(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const instId = actor.instituteId ? toObjectId(actor.instituteId, "institute_id") : null;
  const pref = isModelActive(NotificationPreference, "findOne")
    ? await resolveQuery(
        NotificationPreference.findOne({
          user_id: studentId,
          ...(instId ? { institute_id: instId } : {}),
        }),
      )
    : null;
  return (
    pref || {
      user_id: String(studentId),
      in_app_enabled: true,
      email_enabled: true,
      reminders_enabled: true,
    }
  );
}

export async function updateStudentNotificationPreferences(payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role !== "Student") {
    throw httpError(403, "Only students can update their notification preferences");
  }
  if (payload.user_id && String(payload.user_id) !== String(actor.userId)) {
    throw httpError(403, "Cannot modify another student's notification preferences");
  }
  const studentId = toObjectId(actor.userId, "student_id");
  const instId = actor.instituteId
    ? toObjectId(actor.instituteId, "institute_id")
    : toObjectId(new mongoose.Types.ObjectId(), "institute_id");

  const update = {};
  if (payload.in_app_enabled !== undefined) update.in_app_enabled = Boolean(payload.in_app_enabled);
  if (payload.email_enabled !== undefined) update.email_enabled = Boolean(payload.email_enabled);
  if (payload.reminders_enabled !== undefined)
    update.reminders_enabled = Boolean(payload.reminders_enabled);

  return NotificationPreference.findOneAndUpdate(
    { institute_id: instId, user_id: studentId },
    { $set: { ...update, user_role: "Student" } },
    { upsert: true, new: true },
  );
}

async function assertScheduleNotificationScope(scheduleId, actor) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const schObjId = toObjectId(scheduleId, "scheduleId");
  if (isModelActive(tbl_practice_schedule, "findById")) {
    const schedule = await resolveQuery(tbl_practice_schedule.findById(schObjId));
    if (!schedule || schedule.is_deleted) throw httpError(404, "Practice test schedule not found");
    if (actor.role !== "Admin" && instituteId && schedule.institute_id) {
      if (String(schedule.institute_id) !== String(instituteId)) {
        throw httpError(403, "Cross-institute notification access denied");
      }
    }
  }
  return { instituteId, schObjId };
}

export async function getScheduleNotificationStatus(scheduleId, actor = {}) {
  const { schObjId } = await assertScheduleNotificationScope(scheduleId, actor);
  const jobs = isModelActive(tbl_test_notification_job, "find")
    ? await resolveQuery(
        tbl_test_notification_job.find({ schedule_id: schObjId }),
      )
    : [];

  return {
    schedule_id: String(scheduleId),
    total_jobs: jobs.length,
    pending: jobs.filter((j) => j.status === TEST_NOTIFICATION_JOB_STATUS.PENDING).length,
    sent: jobs.filter((j) => j.status === TEST_NOTIFICATION_JOB_STATUS.SENT).length,
    failed: jobs.filter((j) => j.status === TEST_NOTIFICATION_JOB_STATUS.FAILED).length,
    cancelled: jobs.filter((j) => j.status === TEST_NOTIFICATION_JOB_STATUS.CANCELLED).length,
    jobs,
  };
}

export async function retryFailedTestNotificationJobs(scheduleId, actor = {}) {
  const { schObjId } = await assertScheduleNotificationScope(scheduleId, actor);
  if (!isModelActive(tbl_test_notification_job, "updateMany")) return { retriedCount: 0 };
  const res = await tbl_test_notification_job.updateMany(
    {
      schedule_id: schObjId,
      status: TEST_NOTIFICATION_JOB_STATUS.FAILED,
    },
    { $set: { status: TEST_NOTIFICATION_JOB_STATUS.PENDING, retry_count: 0 } },
  );
  return { retriedCount: res?.modifiedCount ?? 0 };
}
