import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Notification, {
  NotificationPreference,
} from "../src/modules/notifications/notification.model.js";
import tbl_test_notification_job, {
  TEST_NOTIFICATION_EVENT_TYPE,
  TEST_NOTIFICATION_JOB_STATUS,
} from "../src/modules/notifications/testNotificationJob.model.js";
import tbl_practice_schedule, {
  PRACTICE_SCHEDULE_STATUS,
} from "../src/modules/scheduledPractice/scheduledPractice.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  buildTestNotificationIdempotencyKey,
  cancelPendingTestNotificationJobs,
  formatInTimezone,
  getScheduleNotificationStatus,
  getStudentTestNotifications,
  markTestNotificationRead,
  processDueTestNotificationJobs,
  renderTestNotificationTemplate,
  retryFailedTestNotificationJobs,
  scheduleTestNotificationsForEvent,
  updateStudentNotificationPreferences,
  validateReminderIntervals,
} from "../src/modules/notifications/testSchedulingNotification.service.js";
import { runTestNotificationWorkerTick } from "../src/modules/notifications/testNotification.worker.js";

const originals = {
  notifCreate: Notification.create,
  notifFindOne: Notification.findOne,
  notifFindById: Notification.findById,
  notifFind: Notification.find,
  prefFindOne: NotificationPreference.findOne,
  prefFindOneAndUpdate: NotificationPreference.findOneAndUpdate,
  jobCreate: tbl_test_notification_job.create,
  jobFindOne: tbl_test_notification_job.findOne,
  jobFind: tbl_test_notification_job.find,
  jobFindOneAndUpdate: tbl_test_notification_job.findOneAndUpdate,
  jobUpdateMany: tbl_test_notification_job.updateMany,
  jobFindByIdAndUpdate: tbl_test_notification_job.findByIdAndUpdate,
  schedFindById: tbl_practice_schedule.findById,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  Notification.create = originals.notifCreate;
  Notification.findOne = originals.notifFindOne;
  Notification.findById = originals.notifFindById;
  Notification.find = originals.notifFind;
  NotificationPreference.findOne = originals.prefFindOne;
  NotificationPreference.findOneAndUpdate = originals.prefFindOneAndUpdate;
  tbl_test_notification_job.create = originals.jobCreate;
  tbl_test_notification_job.findOne = originals.jobFindOne;
  tbl_test_notification_job.find = originals.jobFind;
  tbl_test_notification_job.findOneAndUpdate = originals.jobFindOneAndUpdate;
  tbl_test_notification_job.updateMany = originals.jobUpdateMany;
  tbl_test_notification_job.findByIdAndUpdate = originals.jobFindByIdAndUpdate;
  tbl_practice_schedule.findById = originals.schedFindById;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-10 Test Scheduling Notifications Service", () => {
  test("templates, timezone formatting, interval validation, and idempotency keys work", () => {
    const clean = validateReminderIntervals([60, 1440, 60, 30]);
    assert.deepEqual(clean, [1440, 60, 30]);
    assert.throws(() => validateReminderIntervals([-5]), /Invalid reminder interval/i);

    const formatted = formatInTimezone("2026-12-20T10:00:00Z", "Asia/Kolkata");
    assert.ok(formatted.includes("2026"));

    const tpl24 = renderTestNotificationTemplate(TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER, {
      title: "TCS Mock",
      start_at: "2026-12-20T10:00:00Z",
      timezone: "UTC",
      interval_minutes: 1440,
    });
    assert.equal(tpl24.title, "Practice Test Tomorrow");

    const tplCancel = renderTestNotificationTemplate(TEST_NOTIFICATION_EVENT_TYPE.TEST_CANCELLED, {
      title: "TCS Mock",
      start_at: "2026-12-20T10:00:00Z",
      reason: "Maintenance",
    });
    assert.equal(tplCancel.isMandatory, true);
    assert.match(tplCancel.message, /Maintenance/);

    const key = buildTestNotificationIdempotencyKey({
      scheduleId: "s1",
      studentId: "u1",
      scheduleVersion: 2,
      eventType: "TEST_REMINDER",
      intervalMinutes: 60,
      channel: "IN_APP",
    });
    assert.equal(key, "TEST:s1:u1:v2:TEST_REMINDER:60:IN_APP");
  });

  test("scheduleTestNotificationsForEvent creates future reminder + TEST_STARTING jobs and deduplicates", async () => {
    const instId = oid();
    const schId = oid();
    const stuId = oid();
    const now = new Date("2026-12-10T10:00:00Z");

    const schedule = {
      _id: schId,
      institute_id: instId,
      title: "Infosys Mock",
      start_at: new Date("2026-12-12T10:00:00Z"), // 48 hours from now
      timezone: "UTC",
      status: PRACTICE_SCHEDULE_STATUS.PUBLISHED,
      reminder_intervals_minutes: [1440, 60],
    };

    const createdNotifs = new Map();
    const createdJobs = new Map();

    NotificationPreference.findOne = async () => ({
      in_app_enabled: true,
      email_enabled: true,
      reminders_enabled: true,
    });
    Notification.findOne = async ({ idempotency_key }) => createdNotifs.get(idempotency_key) || null;
    Notification.create = async (doc) => {
      createdNotifs.set(doc.idempotency_key, doc);
      return doc;
    };
    tbl_test_notification_job.findOne = async ({ idempotency_key }) =>
      createdJobs.get(idempotency_key) || null;
    tbl_test_notification_job.create = async (doc) => {
      createdJobs.set(doc.idempotency_key, doc);
      return doc;
    };

    const first = await scheduleTestNotificationsForEvent({
      schedule,
      studentIds: [stuId],
      eventType: TEST_NOTIFICATION_EVENT_TYPE.TEST_SCHEDULED,
      scheduleVersion: 1,
      now,
    });
    assert.equal(first.immediateSent, 1);
    assert.equal(first.jobsScheduled, 3); // 1440m + 60m + TEST_STARTING

    // Re-running with same version is 100% idempotent
    const second = await scheduleTestNotificationsForEvent({
      schedule,
      studentIds: [stuId],
      eventType: TEST_NOTIFICATION_EVENT_TYPE.TEST_SCHEDULED,
      scheduleVersion: 1,
      now,
    });
    assert.equal(second.immediateSent, 0);
    assert.equal(second.jobsScheduled, 0);
  });

  test("rescheduling & cancellation cancel pending jobs and mandatory notifications bypass reminder opt-out", async () => {
    const instId = oid();
    const schId = oid();
    const stuId = oid();
    let cancelCalls = 0;

    tbl_test_notification_job.updateMany = async () => {
      cancelCalls += 1;
      return { modifiedCount: 2 };
    };
    // Student opted out of reminders & in-app optional alerts
    NotificationPreference.findOne = async () => ({
      in_app_enabled: false,
      reminders_enabled: false,
    });
    Notification.findOne = async () => null;
    Notification.create = async (d) => d;

    const res = await scheduleTestNotificationsForEvent({
      schedule: {
        _id: schId,
        institute_id: instId,
        title: "Cancelled Test",
        start_at: new Date("2026-12-12T10:00:00Z"),
      },
      studentIds: [stuId],
      eventType: TEST_NOTIFICATION_EVENT_TYPE.TEST_CANCELLED,
      reason: "Holiday",
    });
    assert.equal(cancelCalls, 1);
    assert.equal(res.immediateSent, 1); // Mandatory TEST_CANCELLED still delivered!

    const cancelDirect = await cancelPendingTestNotificationJobs(String(schId));
    assert.equal(cancelDirect.cancelledCount, 2);
  });

  test("processDueTestNotificationJobs delivers due jobs, cancels jobs for cancelled schedules, and tracks retries on failure", async () => {
    const instId = oid();
    const schActive = oid();
    const schCancelled = oid();
    const stuId = oid();
    const job1 = oid();
    const job2 = oid();
    const job3 = oid();

    const dueJobs = [
      {
        _id: job1,
        institute_id: instId,
        schedule_id: schActive,
        student_id: stuId,
        schedule_version: 1,
        event_type: TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER,
        interval_minutes: 60,
        channel: "IN_APP",
        status: TEST_NOTIFICATION_JOB_STATUS.PENDING,
      },
      {
        _id: job2,
        institute_id: instId,
        schedule_id: schCancelled,
        student_id: stuId,
        schedule_version: 1,
        event_type: TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER,
        interval_minutes: 60,
        channel: "IN_APP",
        status: TEST_NOTIFICATION_JOB_STATUS.PENDING,
      },
      {
        _id: job3,
        institute_id: instId,
        schedule_id: schActive,
        student_id: stuId,
        schedule_version: 1,
        event_type: TEST_NOTIFICATION_EVENT_TYPE.TEST_STARTING,
        interval_minutes: 0,
        channel: "EMAIL",
        retry_count: 2,
        max_retries: 3,
        status: TEST_NOTIFICATION_JOB_STATUS.PENDING,
      },
    ];

    tbl_test_notification_job.find = async () => dueJobs;
    tbl_test_notification_job.findOneAndUpdate = async (filter) => ({ _id: filter._id });
    tbl_practice_schedule.findById = async (id) =>
      String(id) === String(schCancelled)
        ? { _id: schCancelled, status: PRACTICE_SCHEDULE_STATUS.CANCELLED }
        : { _id: schActive, title: "Live Mock", start_at: new Date(), status: PRACTICE_SCHEDULE_STATUS.PUBLISHED };

    NotificationPreference.findOne = async () => ({
      in_app_enabled: true,
      email_enabled: true,
      reminders_enabled: true,
    });
    Notification.findOne = async () => null;
    Notification.create = async (d) => d;

    const updates = new Map();
    tbl_test_notification_job.findByIdAndUpdate = async (id, patch) => {
      updates.set(String(id), patch);
      return patch;
    };

    const result = await processDueTestNotificationJobs(new Date(), async () => {
      throw new Error("SMTP timeout");
    });

    assert.equal(result.sentCount, 1);
    assert.equal(result.cancelledCount, 1);
    assert.equal(result.failedCount, 1);
    assert.equal(updates.get(String(job3)).status, TEST_NOTIFICATION_JOB_STATUS.FAILED);
  });

  test("Student & Admin notification APIs enforce RBAC and IDOR isolation", async () => {
    const stuA = oid();
    const stuB = oid();
    const notifId = oid();

    await assert.rejects(
      () => getStudentTestNotifications({}, { userId: String(oid()), role: "TPO" }),
      /Only students/i,
    );

    Notification.findById = async () => ({
      _id: notifId,
      recipient_id: stuB,
      save: async function () { return this; },
    });
    await assert.rejects(
      () => markTestNotificationRead(String(notifId), { userId: String(stuA), role: "Student" }),
      /another student/i,
    );

    await assert.rejects(
      () =>
        updateStudentNotificationPreferences(
          { user_id: String(stuB) },
          { userId: String(stuA), role: "Student" },
        ),
      /another student/i,
    );

    await assert.rejects(
      () => getScheduleNotificationStatus(String(oid()), { userId: String(stuA), role: "Student" }),
      /Only Admin, TPO, or College/i,
    );

    tbl_test_notification_job.find = async () => [
      { status: TEST_NOTIFICATION_JOB_STATUS.SENT },
      { status: TEST_NOTIFICATION_JOB_STATUS.FAILED },
    ];
    const instA = oid();
    const instB = oid();
    const schId = oid();
    tbl_practice_schedule.findById = async () => ({
      _id: schId,
      institute_id: instA,
      is_deleted: false,
    });

    // Cross-institute TPO blocked on status & retry
    await assert.rejects(
      () => getScheduleNotificationStatus(String(schId), { userId: String(oid()), role: "TPO", instituteId: String(instB) }),
      /Cross-institute notification access denied/i,
    );
    await assert.rejects(
      () => retryFailedTestNotificationJobs(String(schId), { userId: String(oid()), role: "TPO", instituteId: String(instB) }),
      /Cross-institute notification access denied/i,
    );

    const adminActor = { userId: String(oid()), role: "Admin", instituteId: String(instA) };
    const status = await getScheduleNotificationStatus(String(schId), adminActor);
    assert.equal(status.total_jobs, 2);
    assert.equal(status.failed, 1);

    tbl_test_notification_job.updateMany = async () => ({ modifiedCount: 1 });
    const retried = await retryFailedTestNotificationJobs(String(schId), adminActor);
    assert.equal(retried.retriedCount, 1);
  });

  test("atomic job claiming, stale version cancellation, unconfigured SMTP failure, and worker tick work safely", async () => {
    const instId = oid();
    const schId = oid();
    const stuId = oid();
    const staleJobId = oid();
    const emailJobId = oid();
    const claimedJobId = oid();

    tbl_test_notification_job.find = async () => [
      {
        _id: claimedJobId,
        institute_id: instId,
        schedule_id: schId,
        student_id: stuId,
        schedule_version: 2,
        event_type: TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER,
        interval_minutes: 60,
        channel: "IN_APP",
      },
      {
        _id: staleJobId,
        institute_id: instId,
        schedule_id: schId,
        student_id: stuId,
        schedule_version: 1, // stale!
        event_type: TEST_NOTIFICATION_EVENT_TYPE.TEST_REMINDER,
        interval_minutes: 60,
        channel: "IN_APP",
      },
      {
        _id: emailJobId,
        institute_id: instId,
        schedule_id: schId,
        student_id: stuId,
        schedule_version: 2,
        event_type: TEST_NOTIFICATION_EVENT_TYPE.TEST_STARTING,
        interval_minutes: 0,
        channel: "EMAIL", // no SMTP configured -> must FAIL, never SENT!
        retry_count: 2,
        max_retries: 3,
      },
    ];

    tbl_test_notification_job.findOneAndUpdate = async (filter) =>
      String(filter._id) === String(claimedJobId) ? null : { _id: filter._id };

    tbl_practice_schedule.findById = async () => ({
      _id: schId,
      title: "Versioned Mock",
      start_at: new Date(),
      status: PRACTICE_SCHEDULE_STATUS.PUBLISHED,
      schedule_version: 2,
    });
    NotificationPreference.findOne = async () => ({
      in_app_enabled: true,
      email_enabled: true,
      reminders_enabled: true,
    });
    Notification.findOne = async () => null;
    Notification.create = async (d) => d;

    const updates = new Map();
    tbl_test_notification_job.findByIdAndUpdate = async (id, patch) => {
      updates.set(String(id), patch);
      return patch;
    };

    const prevHost = process.env.SMTP_HOST;
    delete process.env.SMTP_HOST;
    const res = await runTestNotificationWorkerTick();
    if (prevHost) process.env.SMTP_HOST = prevHost;

    assert.equal(res.cancelledCount, 1); // stale v1 cancelled
    assert.equal(res.failedCount, 1); // unconfigured SMTP marked FAILED
    assert.equal(updates.get(String(emailJobId)).status, TEST_NOTIFICATION_JOB_STATUS.FAILED);
    assert.match(updates.get(String(emailJobId)).failure_reason, /Email provider is not configured/i);
  });
});
