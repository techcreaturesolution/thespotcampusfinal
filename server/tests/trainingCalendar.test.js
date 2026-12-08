import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  tbl_trainer_profile,
  tbl_training_calendar_event,
  tbl_training_enrollment,
  tbl_training_session,
} from "../src/modules/training/training.model.js";
import tbl_assignment from "../src/modules/assignment/assignment.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  cancelCalendarEvent,
  checkCalendarConflicts,
  completeCalendarEvent,
  createTrainingCalendarEvent,
  getUnifiedTrainingCalendar,
  rescheduleCalendarEvent,
} from "../src/modules/training/trainingCalendar.service.js";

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

describe("S12-11 Training Calendar", () => {
  const instA = new mongoose.Types.ObjectId();
  const coordA = new mongoose.Types.ObjectId();
  const trainerA = new mongoose.Types.ObjectId();
  const trainerUnavail = new mongoose.Types.ObjectId();
  const progA = new mongoose.Types.ObjectId();
  const batchA = new mongoose.Types.ObjectId();
  const batchOther = new mongoose.Types.ObjectId();
  const student1 = new mongoose.Types.ObjectId();

  it("detects trainer availability, batch/venue/assessment conflicts, supports weekly recurrence, and preserves reschedule/cancel history", async () => {
    const events = [];
    const notifs = [];
    const audits = [];

    await withMocks(
      [
        [
          tbl_trainer_profile,
          "findOne",
          (q) => {
            const ids = (q.$or || []).map((x) => String(x._id || x.user_id));
            if (ids.includes(String(trainerUnavail))) {
              return makeChain({ _id: trainerUnavail, full_name: "Busy Trainer", is_available: false, status: "ACTIVE" });
            }
            return makeChain({ _id: trainerA, full_name: "Trainer A", is_available: true, status: "ACTIVE" });
          },
        ],
        [
          tbl_training_calendar_event,
          "find",
          (q) => {
            if (q && q.start_datetime && q.end_datetime) {
              return makeChain(
                events.filter(
                  (e) =>
                    e.event_status !== "CANCELLED" &&
                    (!q._id || String(e._id) !== String(q._id.$ne)) &&
                    new Date(e.start_datetime) < q.start_datetime.$lt &&
                    new Date(e.end_datetime) > q.end_datetime.$gt,
                ),
              );
            }
            return makeChain(events);
          },
        ],
        [
          tbl_training_calendar_event,
          "findById",
          (id) => makeChain(events.find((e) => String(e._id) === String(id)) || null),
        ],
        [
          tbl_training_calendar_event,
          "create",
          async (d) => { const doc = { _id: new mongoose.Types.ObjectId(), ...d, save: async () => {} }; events.push(doc); return doc; },
        ],
        [tbl_exam, "find", () => makeChain([])],
        [tbl_training_enrollment, "find", () => makeChain([{ student_id: student1, batch_id: batchA, status: "ENROLLED" }])],
        [tbl_notification, "create", async (n) => { notifs.push(n); return n; }],
        [tbl_audit_log, "create", async (a) => { audits.push(a); return a; }],
      ],
      async () => {
        // Unavailable trainer detected
        const unavailCheck = await checkCalendarConflicts({
          instituteId: instA,
          trainerId: trainerUnavail,
          batchId: batchA,
          startDatetime: "2026-12-10T10:00:00Z",
          endDatetime: "2026-12-10T11:00:00Z",
        });
        assert.equal(unavailCheck.has_conflicts, true);
        assert.equal(unavailCheck.conflicts[0].type, "TRAINER_UNAVAILABLE");

        // Weekly recurrence creates 2 occurrences
        const recRes = await createTrainingCalendarEvent(
          {
            title: "DSA Workshop",
            event_type: "WORKSHOP",
            program_id: progA,
            batch_id: batchA,
            trainer_id: trainerA,
            venue: "Lab 101",
            start_datetime: "2026-12-10T10:00:00Z",
            end_datetime: "2026-12-10T11:30:00Z",
            recurrence_rule: { frequency: "WEEKLY", end_date: "2026-12-18T00:00:00Z" },
          },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(recRes.events.length, 2);
        assert.ok(recRes.recurrence_group_id);

        // Overlapping booking on same batch/venue rejected (409)
        await assert.rejects(
          () =>
            createTrainingCalendarEvent(
              {
                title: "Conflict Event",
                program_id: progA,
                batch_id: batchA,
                venue: "Lab 101",
                start_datetime: "2026-12-10T10:30:00Z",
                end_datetime: "2026-12-10T12:00:00Z",
              },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 409,
        );

        // Reschedule preserves history
        const ev0 = recRes.events[0];
        await rescheduleCalendarEvent(
          ev0._id,
          { start_datetime: "2026-12-11T10:00:00Z", end_datetime: "2026-12-11T11:30:00Z", reason: "Lab maintenance" },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(ev0.event_status, "RESCHEDULED");
        assert.equal(ev0.history.length, 2);

        // Cancel & block completion after cancel
        const ev1 = recRes.events[1];
        await cancelCalendarEvent(ev1._id, "Holiday", { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(ev1.event_status, "CANCELLED");
        await assert.rejects(
          () => completeCalendarEvent(ev1._id, { userId: coordA, role: "TPO", instituteId: instA }),
          (err) => err.statusCode === 400,
        );

        await completeCalendarEvent(ev0._id, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(ev0.event_status, "COMPLETED");
        assert.ok(audits.length >= 3);
      },
    );
  });

  it("aggregates sessions, S12-06 assignment deadlines, and S12-07 assessments while enforcing student batch isolation", async () => {
    await withMocks(
      [
        [
          tbl_training_calendar_event,
          "find",
          () =>
            makeChain([
              { _id: new mongoose.Types.ObjectId(), title: "Holiday", event_type: "HOLIDAY", event_status: "SCHEDULED", start_datetime: new Date("2026-12-25T00:00:00Z"), end_datetime: new Date("2026-12-25T23:59:00Z") },
              { _id: new mongoose.Types.ObjectId(), title: "Other Batch Session", event_type: "WORKSHOP", event_status: "SCHEDULED", batch_id: batchOther, start_datetime: new Date("2026-12-12T10:00:00Z"), end_datetime: new Date("2026-12-12T11:00:00Z") },
            ]),
        ],
        [
          tbl_training_session,
          "find",
          () => makeChain([{ _id: new mongoose.Types.ObjectId(), title: "Batch A Session", batch_id: batchA, program_id: progA, session_date: new Date("2026-12-10"), start_time: "09:00", end_time: "10:00" }]),
        ],
        [
          tbl_assignment,
          "find",
          () => makeChain([{ _id: new mongoose.Types.ObjectId(), title: "Lab 1", training_batch_id: batchA, training_program_id: progA, due_at: new Date("2026-12-14T23:59:00Z"), status: "PUBLISHED" }]),
        ],
        [
          tbl_exam,
          "find",
          () => makeChain([{ _id: new mongoose.Types.ObjectId(), title: "Mid Quiz", training_batch_id: batchA, training_program_id: progA, window_start_at: new Date("2026-12-15T10:00:00Z"), window_end_at: new Date("2026-12-15T11:00:00Z"), lifecycle_status: "PUBLISHED" }]),
        ],
        [tbl_training_enrollment, "find", () => makeChain([{ student_id: student1, batch_id: batchA, status: "ENROLLED" }])],
      ],
      async () => {
        const stuCal = await getUnifiedTrainingCalendar({}, { userId: student1, role: "Student" });
        const titles = stuCal.events.map((e) => e.title);
        assert.ok(titles.includes("Batch A Session"));
        assert.ok(titles.includes("Deadline: Lab 1"));
        assert.ok(titles.includes("Assessment: Mid Quiz"));
        assert.ok(titles.includes("Holiday"));
        assert.ok(!titles.includes("Other Batch Session"));
      },
    );
  });
});
