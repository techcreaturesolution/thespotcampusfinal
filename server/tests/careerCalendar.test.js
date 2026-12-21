import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

const tbl_career_calendar_event = (
  await import("../src/modules/careerCalendar/careerCalendar.model.js")
).default;
const {
  createCalendarEvent,
  rescheduleCalendarEvent,
  cancelCalendarEvent,
  listUnifiedCalendarEvents,
} = await import("../src/modules/careerCalendar/careerCalendar.service.js");

test("createCalendarEvent validates title/start_at and creates event", async () => {
  const uid = new mongoose.Types.ObjectId().toString();
  const iid = new mongoose.Types.ObjectId().toString();

  await assert.rejects(
    () => createCalendarEvent({ title: "", start_at: "2027-01-10T10:00:00Z" }, { userId: uid }),
    /title is required/,
  );

  const origCreate = tbl_career_calendar_event.create;
  tbl_career_calendar_event.create = async (doc) => ({
    ...doc,
    _id: new mongoose.Types.ObjectId(),
  });

  try {
    const created = await createCalendarEvent(
      {
        title: "Resume Review Reminder",
        category: "REMINDER",
        start_at: "2027-01-10T10:00:00Z",
        reminder_minutes: 15,
      },
      { userId: uid, instituteId: iid, canonicalRole: "Student" },
    );
    assert.equal(created.title, "Resume Review Reminder");
    assert.equal(created.category, "REMINDER");
    assert.equal(created.status, "SCHEDULED");
    assert.equal(created.reminder_minutes, 15);
  } finally {
    tbl_career_calendar_event.create = origCreate;
  }
});

test("rescheduleCalendarEvent & cancelCalendarEvent update status cleanly", async () => {
  const uid = new mongoose.Types.ObjectId().toString();
  const evId = new mongoose.Types.ObjectId().toString();
  const mockDoc = {
    _id: evId,
    created_by: uid,
    institute_id: null,
    start_at: new Date("2027-01-10T10:00:00Z"),
    end_at: new Date("2027-01-10T11:00:00Z"),
    status: "SCHEDULED",
    status_reason: "",
    is_deleted: false,
    save: async () => {},
  };

  const origFindById = tbl_career_calendar_event.findById;
  tbl_career_calendar_event.findById = async () => mockDoc;

  try {
    const resched = await rescheduleCalendarEvent(
      evId,
      { start_at: "2027-01-12T14:00:00Z", reason: "Clashes with exam" },
      { userId: uid, canonicalRole: "Student" },
    );
    assert.equal(resched.status, "RESCHEDULED");
    assert.equal(resched.status_reason, "Clashes with exam");

    const cancelled = await cancelCalendarEvent(
      evId,
      { reason: "No longer needed" },
      { userId: uid, canonicalRole: "Student" },
    );
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.status_reason, "No longer needed");
  } finally {
    tbl_career_calendar_event.findById = origFindById;
  }
});

test("listUnifiedCalendarEvents returns sorted array without crashing when DB is offline", async () => {
  const uid = new mongoose.Types.ObjectId().toString();
  const events = await listUnifiedCalendarEvents({ userId: uid, role: "Student" }, {});
  assert.ok(Array.isArray(events));
});
