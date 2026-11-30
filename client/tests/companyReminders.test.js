import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  formatDueDateInTimezone,
  isReminderOverdue,
  isValidIanaTimeZone,
  utcIsoToZonedInputs,
  validateReminderForm,
  zonedDateTimeToUtcIso,
} from "../src/utils/companyReminderValidation.js";
import {
  ACTIVITY_CATEGORIES,
  formatCompanyActivityMessage,
} from "../src/utils/companyActivityFormatting.js";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S2-06 zonedDateTimeToUtcIso converts wall clock across IST and DST accurately", () => {
  const istUtc = zonedDateTimeToUtcIso("2026-07-15", "14:30", "Asia/Kolkata");
  assert.equal(istUtc, "2026-07-15T09:00:00.000Z");

  // America/New_York during EDT (UTC-4)
  const edtUtc = zonedDateTimeToUtcIso("2026-07-15", "10:00", "America/New_York");
  assert.equal(edtUtc, "2026-07-15T14:00:00.000Z");

  // America/New_York during EST (UTC-5)
  const estUtc = zonedDateTimeToUtcIso("2026-12-15", "10:00", "America/New_York");
  assert.equal(estUtc, "2026-12-15T15:00:00.000Z");

  const roundTrip = utcIsoToZonedInputs("2026-07-15T09:00:00.000Z", "Asia/Kolkata");
  assert.deepEqual(roundTrip, { date: "2026-07-15", time: "14:30" });
  assert.equal(isValidIanaTimeZone("Asia/Kolkata"), true);
  assert.equal(isValidIanaTimeZone("Invalid/TZ"), false);
});

test("S2-06 form validation rejects past dates and detects overdue reminders", () => {
  const now = new Date("2026-07-01T10:00:00.000Z");
  const invalid = validateReminderForm(
    {
      title: "",
      dueDate: "2026-06-30",
      dueTime: "09:00",
      timezone: "UTC",
      notify_before_minutes: 30,
    },
    now,
  );
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.title);
  assert.ok(invalid.errors.dueDate);

  const valid = validateReminderForm(
    {
      title: "Follow up on campus hiring",
      dueDate: "2026-07-02",
      dueTime: "10:00",
      timezone: "UTC",
      notify_before_minutes: 30,
    },
    now,
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.dueAtIso, "2026-07-02T10:00:00.000Z");

  assert.equal(
    isReminderOverdue({ status: "PENDING", due_at: "2026-07-01T09:00:00.000Z" }, now),
    true,
  );
  assert.equal(
    isReminderOverdue({ status: "COMPLETED", due_at: "2026-07-01T09:00:00.000Z" }, now),
    false,
  );
  assert.match(formatDueDateInTimezone("2026-07-02T10:00:00.000Z", "Asia/Kolkata"), /Asia\/Kolkata/);
});

test("S2-06 timeline formatter supports REMINDER category and events", () => {
  assert.ok(ACTIVITY_CATEGORIES.some((c) => c.value === "REMINDER"));
  const msg = formatCompanyActivityMessage({
    event_type: "REMINDER_CANCELLED",
    actor: { name: "Rohan", role: "Recruiter" },
    metadata: { current: { title: "Campus JD Sync", reason: "Role filled" } },
  });
  assert.match(msg, /Campus JD Sync/);
  assert.match(msg, /Role filled/);
});

test("S2-06 frontend wiring integrates CompanyRemindersPage, DashboardLayout, and ManageCompany cleanly", () => {
  const appSrc = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
  const layoutSrc = fs.readFileSync(path.join(ROOT, "src/common/pages/DashboardLayout.jsx"), "utf8");
  const manageSrc = fs.readFileSync(path.join(ROOT, "src/admin/pages/ManageCompany.jsx"), "utf8");
  const sectionSrc = fs.readFileSync(
    path.join(ROOT, "src/common/components/CompanyRemindersSection.jsx"),
    "utf8",
  );
  const pageSrc = fs.readFileSync(
    path.join(ROOT, "src/company/pages/CompanyRemindersPage.jsx"),
    "utf8",
  );

  assert.match(appSrc, /company\/reminders/);
  assert.match(layoutSrc, /\/dashboard\/company\/reminders/);
  assert.match(manageSrc, /CompanyRemindersSection/);
  assert.match(manageSrc, /Follow-up Reminders/);
  assert.match(sectionSrc, /\/companies\/\$\{companyId\}\/reminders/);
  assert.match(sectionSrc, /Overdue/);
  assert.match(pageSrc, /CompanyRemindersSection/);

  for (const src of [sectionSrc, pageSrc]) {
    assert.equal(/\bcollege_?id\b/i.test(src), false);
  }
});
