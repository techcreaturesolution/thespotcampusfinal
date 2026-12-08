import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Notification, {
  NotificationPreference,
  tbl_training_notification_template,
} from "../src/modules/notifications/notification.model.js";
import {
  tbl_training_calendar_event,
  tbl_training_enrollment,
} from "../src/modules/training/training.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  cancelObsoleteEventReminders,
  createTrainingNotificationTemplate,
  dispatchTrainingNotification,
  getNotificationDeliveryStatus,
  listMyTrainingNotifications,
  markTrainingNotificationRead,
  processDueTrainingReminders,
  scheduleTrainingEventReminders,
  sendBulkTrainingAnnouncement,
} from "../src/modules/training/trainingNotification.service.js";

function makeChain(result) {
  const c = {
    populate() { return c; },
    sort() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) { return Promise.resolve(result).then(onFulfilled, onRejected); },
  };
  return c;
}

async function withMocks(mocks, fn) {
  const saved = [];
  for (const [obj, key, impl] of mocks) {
    saved.push([obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
    obj[key] = impl;
  }
  try {
    return await fn();
  } finally {
    for (const [obj, key, desc] of saved.reverse()) {
      if (desc) Object.defineProperty(obj, key, desc);
      else delete obj[key];
    }
  }
}

describe("S12-12 Training Notifications", () => {
  const instA = new mongoose.Types.ObjectId();
  const coordA = new mongoose.Types.ObjectId();
  const trainerA = new mongoose.Types.ObjectId();
  const stu1 = new mongoose.Types.ObjectId();
  const stuOptOut = new mongoose.Types.ObjectId();
  const progA = new mongoose.Types.ObjectId();
  const batchA = new mongoose.Types.ObjectId();
  const eventId = new mongoose.Types.ObjectId();

  it("validates templates, respects user preferences, prevents duplicates, and handles read/ownership", async () => {
    const notifs = [];
    await withMocks(
      [
        [tbl_training_notification_template, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
        [
          NotificationPreference,
          "findOne",
          (q) =>
            String(q.user_id) === String(stuOptOut)
              ? makeChain({ in_app_enabled: true, reminders_enabled: false, training_categories: { sessions: false } })
              : makeChain({ in_app_enabled: true, reminders_enabled: true, training_categories: { sessions: true } }),
        ],
        [
          Notification,
          "findOne",
          (q) => makeChain(notifs.find((n) => n.idempotency_key === q.idempotency_key) || null),
        ],
        [
          Notification,
          "find",
          (q) => makeChain(notifs.filter((n) => !q.recipient_id || String(n.recipient_id) === String(q.recipient_id))),
        ],
        [
          Notification,
          "findById",
          (id) => makeChain(notifs.find((n) => String(n._id) === String(id)) || null),
        ],
        [
          Notification,
          "create",
          async (d) => { const doc = { _id: new mongoose.Types.ObjectId(), ...d, save: async () => {} }; notifs.push(doc); return doc; },
        ],
      ],
      async () => {
        // Invalid placeholder rejected
        await assert.rejects(
          () =>
            createTrainingNotificationTemplate(
              { name: "Bad", title_template: "{{secret_key}}", message_template: "Hi" },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        const tpl = await createTrainingNotificationTemplate(
          { name: "Session Alert", title_template: "Session: {{session_title}}", message_template: "Hi {{student_name}}" },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(tpl.name, "Session Alert");

        // Dispatch respects stuOptOut preference (sessions: false)
        const d1 = await dispatchTrainingNotification({
          instituteId: instA,
          eventType: "TRAINING_SESSION_SCHEDULED",
          category: "TRAINING_SESSION",
          recipients: [
            { recipientId: stu1, role: "Student" },
            { recipientId: stuOptOut, role: "Student" },
          ],
          title: "New Session",
          message: "Arrays tomorrow",
          relatedEntityId: eventId,
          idempotencyPrefix: "SESS_1",
        });
        assert.equal(d1.dispatched, 1);
        assert.equal(d1.skippedPreference, 1);

        // Retry with same idempotencyPrefix prevented
        const dRetry = await dispatchTrainingNotification({
          instituteId: instA,
          eventType: "TRAINING_SESSION_SCHEDULED",
          category: "TRAINING_SESSION",
          recipients: [{ recipientId: stu1, role: "Student" }],
          title: "New Session",
          message: "Arrays tomorrow",
          relatedEntityId: eventId,
          idempotencyPrefix: "SESS_1",
        });
        assert.equal(dRetry.dispatched, 0);
        assert.equal(dRetry.skippedDuplicate, 1);

        // Mandatory bypasses opt-out
        const dMand = await dispatchTrainingNotification({
          instituteId: instA,
          eventType: "TRAINING_ANNOUNCEMENT",
          category: "TRAINING_ANNOUNCEMENT",
          recipients: [{ recipientId: stuOptOut, role: "Student" }],
          title: "Mandatory Notice",
          message: "Exam moved",
          relatedEntityId: eventId,
          idempotencyPrefix: "MAND_1",
          isMandatory: true,
        });
        assert.equal(dMand.dispatched, 1);

        // Read & ownership check
        const stuList = await listMyTrainingNotifications({}, { userId: stu1, role: "Student" });
        assert.equal(stuList.unreadCount, 1);

        await assert.rejects(
          () => markTrainingNotificationRead(notifs[0]._id, { userId: stuOptOut, role: "Student" }),
          (err) => err.statusCode === 403,
        );
        await markTrainingNotificationRead(notifs[0]._id, { userId: stu1, role: "Student" });
        assert.equal(notifs[0].is_read, true);
      },
    );
  });

  it("handles bulk announcements, reminder scheduling & cancellation, and delivery monitoring", async () => {
    const notifs = [];
    const audits = [];
    await withMocks(
      [
        [tbl_training_enrollment, "find", () => makeChain([{ student_id: stu1, batch_id: batchA, program_id: progA, status: "ENROLLED" }])],
        [tbl_training_calendar_event, "findById", () => makeChain({ _id: eventId, institute_id: instA, batch_id: batchA, trainer_id: trainerA, title: "System Design", start_datetime: new Date("2026-12-20T10:00:00Z"), event_status: "SCHEDULED" })],
        [NotificationPreference, "findOne", () => makeChain(null)],
        [Notification, "findOne", () => makeChain(null)],
        [Notification, "find", () => makeChain(notifs)],
        [Notification, "create", async (d) => { const doc = { _id: new mongoose.Types.ObjectId(), ...d }; notifs.push(doc); return doc; }],
        [
          Notification,
          "updateMany",
          async (q, u) => {
            const allowed = q.delivery_status?.$in || [q.delivery_status];
            for (const n of notifs) {
              if (allowed.includes(n.delivery_status)) n.delivery_status = u.$set.delivery_status;
            }
          },
        ],
        [tbl_audit_log, "create", async (a) => { audits.push(a); return a; }],
      ],
      async () => {
        // Faculty cannot send bulk coordinator announcement
        await assert.rejects(
          () =>
            sendBulkTrainingAnnouncement(
              { program_id: progA, title: "Notice", message: "Hi" },
              { userId: trainerA, role: "Faculty", instituteId: instA },
            ),
          (err) => err.statusCode === 403,
        );

        const ann = await sendBulkTrainingAnnouncement(
          { program_id: progA, title: "Bootcamp Update", message: "Check calendar" },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(ann.dispatched, 1);
        assert.equal(audits.length, 1);

        // Schedule & cancel reminders
        const rem = await scheduleTrainingEventReminders(eventId, [1440, 60], { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(rem.scheduledCount, 4); // 2 recipients * 2 offsets

        await cancelObsoleteEventReminders(eventId, { userId: coordA, role: "TPO", instituteId: instA });
        const statusRes = await getNotificationDeliveryStatus({}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(statusRes.summary.sent, 1);
        assert.equal(statusRes.summary.cancelled, 4);
      },
    );
  });

  it("processes due reminders atomically, ignores future/cancelled events, and retries temporary failures safely", async () => {
    const now = new Date("2026-12-10T10:00:00Z");
    const pastDue = new Date("2026-12-10T09:50:00Z");
    const futureDue = new Date("2026-12-10T12:00:00Z");
    const cancelledEventId = new mongoose.Types.ObjectId();

    const queue = [
      {
        _id: new mongoose.Types.ObjectId(),
        institute_id: instA,
        recipient_id: stu1,
        notification_category: "TRAINING_SESSION",
        event_type: "TRAINING_SESSION_REMINDER",
        related_entity_type: "CALENDAR_EVENT",
        related_entity_id: eventId,
        delivery_status: "PENDING",
        scheduled_for: pastDue,
        retry_count: 0,
        save: async () => {},
      },
      {
        _id: new mongoose.Types.ObjectId(),
        institute_id: instA,
        recipient_id: stu1,
        notification_category: "TRAINING_SESSION",
        event_type: "TRAINING_SESSION_REMINDER",
        related_entity_type: "CALENDAR_EVENT",
        related_entity_id: cancelledEventId,
        delivery_status: "PENDING",
        scheduled_for: pastDue,
        retry_count: 0,
        save: async () => {},
      },
      {
        _id: new mongoose.Types.ObjectId(),
        institute_id: instA,
        recipient_id: stu1,
        notification_category: "TRAINING_SESSION",
        event_type: "TRAINING_SESSION_REMINDER",
        related_entity_type: "CALENDAR_EVENT",
        related_entity_id: eventId,
        delivery_status: "PENDING",
        scheduled_for: futureDue,
        retry_count: 0,
        save: async () => {},
      },
    ];

    await withMocks(
      [
        [
          Notification,
          "findOneAndUpdate",
          async (q, u) => {
            const excluded = new Set((q._id?.$nin || []).map(String));
            const match = queue.find(
              (item) =>
                !excluded.has(String(item._id)) &&
                item.delivery_status === q.delivery_status &&
                item.scheduled_for <= q.scheduled_for.$lte,
            );
            if (!match) return null;
            match.delivery_status = u.$set.delivery_status;
            return match;
          },
        ],
        [
          tbl_training_calendar_event,
          "findById",
          (id) =>
            String(id) === String(cancelledEventId)
              ? makeChain({ _id: cancelledEventId, event_status: "CANCELLED" })
              : makeChain({ _id: eventId, event_status: "SCHEDULED" }),
        ],
        [NotificationPreference, "findOne", () => makeChain(null)],
      ],
      async () => {
        // Temporary failure -> retried (delivery_status back to PENDING, retry_count = 1)
        const r1 = await processDueTrainingReminders(now, {
          deliverFn: async () => {
            throw new Error("SMTP timeout");
          },
          maxRetries: 2,
        });
        assert.equal(r1.processed, 2); // 1 due retried + 1 cancelled-event skipped; future ignored!
        assert.equal(r1.retried, 1);
        assert.equal(r1.cancelled, 1);
        assert.equal(queue[0].retry_count, 1);
        assert.equal(queue[0].delivery_status, "PENDING");
        assert.equal(queue[1].delivery_status, "CANCELLED");
        assert.equal(queue[2].delivery_status, "PENDING"); // future untouched

        // Second run succeeds -> SENT, and third run processes 0 (no duplicate delivery)
        const r2 = await processDueTrainingReminders(now, { deliverFn: async () => {}, maxRetries: 2 });
        assert.equal(r2.sent, 1);
        assert.equal(queue[0].delivery_status, "SENT");

        const r3 = await processDueTrainingReminders(now, { deliverFn: async () => {}, maxRetries: 2 });
        assert.equal(r3.processed, 0);
      },
    );
  });
});
