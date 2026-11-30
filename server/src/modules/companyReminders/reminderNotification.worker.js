import CompanyReminder from "./companyReminder.model.js";
import ReminderNotification from "./reminderNotification.model.js";
import tbl_user from "../auth/user.model.js";
import tbl_company from "../company/company.model.js";
import tbl_admin from "../auth/admin.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_college from "../college/college.model.js";
import tbl_university from "../university/university.model.js";
import { sendEmail } from "../../utils/sendEmail.js";
import {
  COMPANY_MASTER_STATUS,
  REMINDER_DELIVERY_STATUS,
  REMINDER_STATUS,
} from "../../utils/constants.js";
import { expireDueJobs } from "../job/jobLifecycle.service.js";

const DEFAULT_LOCK_TTL_MS = 60 * 1000;
const BASE_RETRY_BACKOFF_MS = 60 * 1000;

const resolveRecipientContact = async (notification, deps) => {
  const User = deps.User || tbl_user;
  const Company = deps.Company || tbl_company;
  const Admin = deps.Admin || tbl_admin;
  const Tpo = deps.Tpo || tbl_tpo;
  const College = deps.College || tbl_college;
  const University = deps.University || tbl_university;

  const recipientId = notification.recipient_user_id;
  if (!recipientId) return { active: false, email: null, name: "" };

  const role = notification.recipient_role;
  if (role === "Company") {
    const c = await Company.findById(recipientId).lean();
    if (!c || c.is_deleted) return { active: false, email: null, name: "" };
    return { active: true, email: c.company_email || null, name: c.company_name || "Team" };
  }
  if (role === "Admin") {
    const a = await Admin.findById(recipientId).lean();
    if (!a) return { active: false, email: null, name: "" };
    return { active: true, email: a.admin_email || a.email || null, name: a.admin_name || "Admin" };
  }
  if (role === "TPO") {
    const t = await Tpo.findById(recipientId).lean();
    if (!t) return { active: false, email: null, name: "" };
    return { active: true, email: t.tpo_email || null, name: t.tpo_name || "TPO" };
  }
  if (role === "College") {
    const cl = await College.findById(recipientId).lean();
    if (!cl) return { active: false, email: null, name: "" };
    return { active: true, email: cl.college_email || null, name: cl.college_name || "College" };
  }
  if (role === "University") {
    const un = await University.findById(recipientId).lean();
    if (!un) return { active: false, email: null, name: "" };
    return { active: true, email: un.university_email || null, name: un.university_name || "University" };
  }

  const u = await User.findById(recipientId).lean();
  if (!u || u.is_active === false || u.status !== "Active") {
    return { active: false, email: null, name: "" };
  }
  return { active: true, email: u.email || null, name: u.full_name || "Recruiter" };
};

/**
 * Claims and processes due reminder notifications atomically in bounded batches.
 * Safe for concurrent workers: each item is claimed via findOneAndUpdate before dispatch,
 * and stale notifications (completed/cancelled/rescheduled reminders) are cancelled cleanly.
 */
export const processDueNotificationsBatch = async ({
  limit = 25,
  workerId = `reminder-worker-${process.pid}`,
  deps = {},
} = {}) => {
  const NotificationModel = deps.ReminderNotification || ReminderNotification;
  const ReminderModel = deps.CompanyReminder || CompanyReminder;
  const emailSender = deps.sendEmail || sendEmail;
  const io = deps.io || null;
  const getNow = typeof deps.nowFn === "function" ? deps.nowFn : () => new Date();

  const stats = { claimed: 0, sent: 0, cancelled: 0, failed: 0 };
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));

  for (let i = 0; i < safeLimit; i += 1) {
    const now = getNow();
    const staleLockCutoff = new Date(now.getTime() - DEFAULT_LOCK_TTL_MS);

    const claimed = await NotificationModel.findOneAndUpdate(
      {
        $and: [
          {
            $or: [
              {
                status: { $in: [REMINDER_DELIVERY_STATUS.SCHEDULED, REMINDER_DELIVERY_STATUS.FAILED] },
                next_retry_at: { $lte: now },
              },
              {
                status: REMINDER_DELIVERY_STATUS.PROCESSING,
                locked_at: { $lt: staleLockCutoff },
              },
            ],
          },
          {
            $or: [{ locked_at: null }, { locked_at: { $lt: staleLockCutoff } }],
          },
        ],
      },
      {
        $set: {
          status: REMINDER_DELIVERY_STATUS.PROCESSING,
          locked_at: now,
          locked_by: workerId,
        },
        $inc: { attempt_count: 1 },
      },
      { sort: { scheduled_for: 1 }, new: true },
    );

    if (!claimed) break;
    stats.claimed += 1;

    try {
      const reminder = await ReminderModel.findById(claimed.reminder_id).lean();
      const staleVersion =
        !reminder ||
        reminder.is_deleted ||
        reminder.status !== REMINDER_STATUS.PENDING ||
        reminder.mute_notifications ||
        Number(reminder.schedule_version || 1) !== Number(claimed.schedule_version || 1);

      if (staleVersion) {
        await NotificationModel.findOneAndUpdate(
          { _id: claimed._id },
          {
            $set: {
              status: REMINDER_DELIVERY_STATUS.CANCELLED,
              locked_at: null,
              locked_by: null,
              next_retry_at: null,
            },
          },
        );
        stats.cancelled += 1;
        continue;
      }

      const CompanyModel = deps.Company || tbl_company;
      const companyDoc = await CompanyModel.findById(reminder.company_id).lean();
      if (
        !companyDoc ||
        companyDoc.is_deleted ||
        companyDoc.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED
      ) {
        await NotificationModel.findOneAndUpdate(
          { _id: claimed._id },
          {
            $set: {
              status: REMINDER_DELIVERY_STATUS.CANCELLED,
              locked_at: null,
              locked_by: null,
              next_retry_at: null,
              last_error: "Company is archived or deleted",
            },
          },
        );
        stats.cancelled += 1;
        continue;
      }

      if (
        companyDoc.lifecycle_status === COMPANY_MASTER_STATUS.SUSPENDED ||
        companyDoc.lifecycle_status === COMPANY_MASTER_STATUS.INACTIVE
      ) {
        await NotificationModel.findOneAndUpdate(
          { _id: claimed._id },
          {
            $set: {
              status: REMINDER_DELIVERY_STATUS.SCHEDULED,
              locked_at: null,
              locked_by: null,
              next_retry_at: new Date(now.getTime() + 15 * 60 * 1000),
              last_error: `Deferred while company is ${companyDoc.lifecycle_status}`,
            },
            $inc: { attempt_count: -1 },
          },
        );
        continue;
      }

      const recipient = await resolveRecipientContact(claimed, deps);
      if (!recipient.active) {
        await NotificationModel.findOneAndUpdate(
          { _id: claimed._id },
          {
            $set: {
              status: REMINDER_DELIVERY_STATUS.CANCELLED,
              locked_at: null,
              locked_by: null,
              next_retry_at: null,
              last_error: "Recipient inactive or deleted",
            },
          },
        );
        stats.cancelled += 1;
        continue;
      }

      if (claimed.channel === "EMAIL") {
        if (!recipient.email) {
          throw new Error("Recipient has no email address configured");
        }
        await emailSender({
          to: recipient.email,
          subject: `[Follow-up Reminder] ${reminder.title}`,
          text: `${reminder.title}\nDue: ${new Date(reminder.due_at).toISOString()} (${reminder.timezone})\n\n${reminder.description || ""}`,
          html: `<p><strong>${reminder.title}</strong></p><p>Due: ${new Date(reminder.due_at).toISOString()} (${reminder.timezone})</p>${reminder.description ? `<p>${reminder.description}</p>` : ""}`,
        });

        await NotificationModel.findOneAndUpdate(
          { _id: claimed._id },
          {
            $set: {
              status: REMINDER_DELIVERY_STATUS.SENT,
              sent_at: now,
              locked_at: null,
              locked_by: null,
              next_retry_at: null,
              last_error: "",
            },
          },
        );
      } else {
        await NotificationModel.findOneAndUpdate(
          { _id: claimed._id },
          {
            $set: {
              status: REMINDER_DELIVERY_STATUS.DELIVERED,
              sent_at: now,
              locked_at: null,
              locked_by: null,
              next_retry_at: null,
              last_error: "",
            },
          },
        );

        if (io && typeof io.to === "function") {
          io.to(`user-${String(claimed.recipient_user_id)}`).emit("company-reminder:due", {
            notification_id: String(claimed._id),
            reminder_id: String(reminder._id),
            company_id: String(reminder.company_id),
            title: reminder.title,
            due_at: reminder.due_at,
            timezone: reminder.timezone,
          });
        }
      }

      await ReminderModel.findOneAndUpdate(
        {
          _id: reminder._id,
          status: REMINDER_STATUS.PENDING,
          schedule_version: reminder.schedule_version,
        },
        {
          $set: {
            notification_delivery_status:
              claimed.channel === "EMAIL"
                ? REMINDER_DELIVERY_STATUS.SENT
                : REMINDER_DELIVERY_STATUS.DELIVERED,
          },
        },
      );

      stats.sent += 1;
    } catch (err) {
      const attempts = Number(claimed.attempt_count || 1);
      const maxAttempts = Number(claimed.max_attempts || 3);
      const exhausted = attempts >= maxAttempts;
      const backoffMs = BASE_RETRY_BACKOFF_MS * Math.pow(2, Math.max(0, attempts - 1));
      const nextRetryAt = exhausted ? null : new Date(now.getTime() + backoffMs);

      await NotificationModel.findOneAndUpdate(
        { _id: claimed._id },
        {
          $set: {
            status: REMINDER_DELIVERY_STATUS.FAILED,
            locked_at: null,
            locked_by: null,
            next_retry_at: nextRetryAt,
            last_error: String(err?.message || "Notification dispatch failed").slice(0, 1000),
          },
        },
      );

      stats.failed += 1;
    }
  }

  return stats;
};

let activeTimer = null;
let isTickRunning = false;

export const startReminderWorker = ({ intervalMs = 60000, deps = {} } = {}) => {
  if (activeTimer) return activeTimer;
  const runTick = async () => {
    if (isTickRunning) return;
    isTickRunning = true;
    try {
      await processDueNotificationsBatch({ limit: 25, deps });
      await expireDueJobs({ now: new Date() });
    } catch (err) {
      console.error("[ReminderWorker] batch failed:", err?.message || err);
    } finally {
      isTickRunning = false;
    }
  };
  activeTimer = setInterval(runTick, intervalMs);
  if (typeof activeTimer.unref === "function") {
    activeTimer.unref();
  }
  return activeTimer;
};

export const stopReminderWorker = () => {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
};
