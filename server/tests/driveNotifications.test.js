import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import Notification, { NotificationPreference } from "../src/modules/notifications/notification.model.js";
import { renderDriveNotificationTemplate } from "../src/modules/notifications/notification.templates.js";
import {
  cancelPendingDriveReminders,
  dispatchDriveNotification,
  getNotificationPreferences,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotificationPreferences,
} from "../src/modules/notifications/notification.service.js";
import {
  listUserNotificationsHandler,
  markNotificationReadHandler,
  updateNotificationPreferencesHandler,
} from "../src/modules/notifications/notification.controller.js";
import { NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origNotifFindOneAndUpdate = Notification.findOneAndUpdate;
const origNotifFind = Notification.find;
const origNotifCount = Notification.countDocuments;
const origNotifUpdateMany = Notification.updateMany;
const origPrefFind = NotificationPreference.find;
const origPrefFindOne = NotificationPreference.findOne;
const origPrefFindOneAndUpdate = NotificationPreference.findOneAndUpdate;

afterEach(() => {
  Notification.findOneAndUpdate = origNotifFindOneAndUpdate;
  Notification.find = origNotifFind;
  Notification.countDocuments = origNotifCount;
  Notification.updateMany = origNotifUpdateMany;
  NotificationPreference.find = origPrefFind;
  NotificationPreference.findOne = origPrefFindOne;
  NotificationPreference.findOneAndUpdate = origPrefFindOneAndUpdate;
});

function chainLean(value) {
  return {
    sort() {
      return this;
    },
    skip() {
      return this;
    },
    limit() {
      return this;
    },
    lean: async () => value,
  };
}

describe("S5-12 Drive Notifications — Templates, Deduplication, Preferences, Reminders & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const notifId = new mongoose.Types.ObjectId();

  const stuActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  it("renders XSS-safe HTML templates and marks critical lifecycle events mandatory", () => {
    const rendered = renderDriveNotificationTemplate("DRIVE_CANCELLED", {
      driveName: "<script>alert(1)</script>Drive",
      companyName: "Acme & Co",
    });
    assert.equal(rendered.isMandatory, true);
    assert.doesNotMatch(rendered.html, /<script>/);
    assert.match(rendered.html, /&lt;script&gt;/);

    const reminder = renderDriveNotificationTemplate("DRIVE_REMINDER", {
      driveName: "Campus Drive",
      whenText: "2026-12-15 09:30",
    });
    assert.equal(reminder.isMandatory, false);
  });

  it("dispatches notifications idempotently, respects preferences for optional events, and cancels pending reminders", async () => {
    const seenKeys = new Set();
    NotificationPreference.find = () =>
      chainLean([
        { user_id: stuA, in_app_enabled: true, email_enabled: false, reminders_enabled: false },
        { user_id: stuB, in_app_enabled: true, email_enabled: false, reminders_enabled: true },
      ]);

    Notification.findOneAndUpdate = async (filter, update) => {
      if (seenKeys.has(filter.idempotency_key)) {
        const err = new Error("Duplicate");
        err.code = 11000;
        throw err;
      }
      seenKeys.add(filter.idempotency_key);
      return { _id: new mongoose.Types.ObjectId(), ...update.$setOnInsert };
    };

    // 1. Optional DRIVE_REMINDER respects stuA's reminders_enabled: false
    const remRes = await dispatchDriveNotification({
      instituteId: String(instA),
      driveId: String(driveId),
      eventType: "DRIVE_REMINDER",
      recipients: [
        { userId: String(stuA), role: "Student" },
        { userId: String(stuB), role: "Student" },
      ],
      context: { driveName: "Acme Drive" },
      idempotencySuffix: "rem1",
      scheduledFor: new Date(Date.now() + 3600000),
    });
    assert.equal(remRes.dispatched, 1);

    // 2. Retry with same idempotencySuffix deduplicates cleanly
    const retryRes = await dispatchDriveNotification({
      instituteId: String(instA),
      driveId: String(driveId),
      eventType: "DRIVE_REMINDER",
      recipients: [{ userId: String(stuB), role: "Student" }],
      context: { driveName: "Acme Drive" },
      idempotencySuffix: "rem1",
      scheduledFor: new Date(Date.now() + 3600000),
    });
    assert.equal(retryRes.dispatched, 0);
    assert.equal(retryRes.deduplicated, 1);

    // 3. Cancel pending reminders on reschedule/cancellation
    let cancelFilter = null;
    Notification.updateMany = async (f) => {
      cancelFilter = f;
      return { modifiedCount: 1 };
    };
    const cancelled = await cancelPendingDriveReminders(String(driveId), String(instA));
    assert.equal(cancelled.cancelled, 1);
    assert.equal(cancelFilter.event_type, "DRIVE_REMINDER");
    assert.equal(cancelFilter.delivery_status, "PENDING");
  });

  it("enforces IDOR protection, institute isolation, read state, and preferences APIs", async () => {
    let capturedListFilter = null;
    Notification.find = (f) => {
      capturedListFilter = f;
      return chainLean([
        { _id: notifId, institute_id: instA, recipient_id: stuA, title: "Drive Published", is_read: false },
      ]);
    };
    Notification.countDocuments = async () => 1;

    const listRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await listUserNotificationsHandler({ user: stuActorA, query: {} }, listRes);
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.body.unread_count, 1);
    assert.equal(String(capturedListFilter.recipient_id), String(stuA));
    assert.equal(String(capturedListFilter.institute_id), String(instA));

    // Mark read enforces recipient_id + institute_id (IDOR returns NotFoundError when owned by another user)
    Notification.findOneAndUpdate = () => chainLean(null);
    await assert.rejects(
      () => markNotificationRead(String(notifId), { userId: String(stuB), role: "Student", instituteId: String(instB) }),
      (err) => err instanceof NotFoundError,
    );

    Notification.findOneAndUpdate = () =>
      chainLean({ _id: notifId, recipient_id: stuA, is_read: true });
    const readRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await markNotificationReadHandler({ params: { id: String(notifId) }, user: stuActorA }, readRes);
    assert.equal(readRes.statusCode, 200);
    assert.equal(readRes.body.notification.is_read, true);

    Notification.updateMany = async () => ({ modifiedCount: 2 });
    const allRead = await markAllNotificationsRead(stuActorA);
    assert.equal(allRead.marked_read_count, 2);

    // Preferences
    NotificationPreference.findOne = () => chainLean(null);
    const defaultPref = await getNotificationPreferences(stuActorA);
    assert.equal(defaultPref.email_enabled, true);

    NotificationPreference.findOneAndUpdate = () =>
      chainLean({ user_id: stuA, institute_id: instA, email_enabled: false, in_app_enabled: true });
    const prefRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await updateNotificationPreferencesHandler(
      { user: stuActorA, body: { email_enabled: false } },
      prefRes,
    );
    assert.equal(prefRes.statusCode, 200);
    assert.equal(prefRes.body.preferences.email_enabled, false);

    // Unauthenticated rejected
    await assert.rejects(() => listUserNotifications(null), (err) => err instanceof UnauthorizedError);
    await assert.rejects(
      () => updateNotificationPreferences({}, null),
      (err) => err instanceof UnauthorizedError,
    );
  });
});
