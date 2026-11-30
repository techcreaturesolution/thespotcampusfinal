import test from "node:test";
import assert from "node:assert/strict";
import {
  isReminderOverdue,
  isValidIanaTimeZone,
} from "../src/modules/companyReminders/companyReminder.model.js";
import { buildNotificationIdempotencyKey } from "../src/modules/companyReminders/reminderNotification.model.js";
import {
  computeScheduledFor,
  parseAndValidateDueAt,
  parseAndValidateTimezone,
  parseNotificationConfig,
} from "../src/modules/companyReminders/companyReminder.service.js";

test("S2-06 IANA timezone validator accepts valid zones and rejects arbitrary strings", () => {
  assert.equal(isValidIanaTimeZone("Asia/Kolkata"), true);
  assert.equal(isValidIanaTimeZone("America/New_York"), true);
  assert.equal(isValidIanaTimeZone("UTC"), true);
  assert.equal(isValidIanaTimeZone("Invalid/Zone_99"), false);
  assert.equal(isValidIanaTimeZone(""), false);
  assert.throws(() => parseAndValidateTimezone("Mars/Phobos"), /Invalid timezone/);
});

test("S2-06 due_at validator enforces strict future UTC datetime", () => {
  const fixedNow = new Date("2026-06-01T10:00:00.000Z");
  assert.throws(
    () => parseAndValidateDueAt("2026-06-01T09:59:00.000Z", fixedNow),
    /must be in the future/,
  );
  assert.throws(
    () => parseAndValidateDueAt("2026-06-01T10:00:00.000Z", fixedNow),
    /must be in the future/,
  );
  assert.throws(
    () => parseAndValidateDueAt("not-a-date", fixedNow),
    /valid ISO-8601/,
  );
  const future = parseAndValidateDueAt("2026-06-02T12:00:00.000Z", fixedNow);
  assert.equal(future.toISOString(), "2026-06-02T12:00:00.000Z");
});

test("S2-06 overdue helper only flags PENDING reminders strictly past due_at", () => {
  const fixedNow = new Date("2026-06-01T10:00:00.000Z");
  assert.equal(
    isReminderOverdue({ status: "PENDING", due_at: "2026-06-01T09:59:59.000Z" }, fixedNow),
    true,
  );
  assert.equal(
    isReminderOverdue({ status: "PENDING", due_at: "2026-06-01T10:00:00.000Z" }, fixedNow),
    false,
  );
  assert.equal(
    isReminderOverdue({ status: "COMPLETED", due_at: "2026-06-01T09:00:00.000Z" }, fixedNow),
    false,
  );
  assert.equal(
    isReminderOverdue({ status: "CANCELLED", due_at: "2026-06-01T09:00:00.000Z" }, fixedNow),
    false,
  );
});

test("S2-06 notification config and idempotency keys validate intervals and clamp near-term lead time", () => {
  assert.throws(
    () => parseNotificationConfig({ notify_before_minutes: -5 }),
    /notify_before_minutes/,
  );
  assert.throws(
    () => parseNotificationConfig({ notify_before_minutes: 99999 }),
    /notify_before_minutes/,
  );
  assert.throws(
    () => parseNotificationConfig({ notification_channels: "SMS" }),
    /notification_channels/,
  );

  const cfg = parseNotificationConfig({
    notify_before_minutes: 30,
    notification_channels: "BOTH",
    mute_notifications: false,
  });
  assert.equal(cfg.notifyBeforeMinutes, 30);
  assert.equal(cfg.notificationChannels, "BOTH");

  const fixedNow = new Date("2026-06-01T10:00:00.000Z");
  const dueSoon = new Date("2026-06-01T10:10:00.000Z");
  assert.equal(
    computeScheduledFor(dueSoon, 30, fixedNow).toISOString(),
    fixedNow.toISOString(),
  );

  assert.equal(
    buildNotificationIdempotencyKey("rem_123", "EMAIL", 3),
    "rem_123:EMAIL:v3",
  );
});
