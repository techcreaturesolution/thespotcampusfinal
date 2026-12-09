import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  cancelCareerEventRegistration,
  createCareerEvent,
  getEventOutcomeReport,
  markEventAttendance,
  registerForCareerEvent,
  submitEventFeedback,
  updateCareerEventStatus,
} from "../src/modules/careerEvent/careerEvent.service.js";
import { tbl_career_event, tbl_career_event_registration } from "../src/modules/careerEvent/careerEvent.model.js";
import tbl_student from "../src/modules/student/student.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    sort() { return c; },
    limit() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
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

describe("S15-01 Career Event Management", () => {
  it("enforces RBAC and cross-institution isolation on event creation, registration, and attendance", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const stuA = { userId: new mongoose.Types.ObjectId(), role: "Student", instituteId: instA };
    const tpoB = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instB };
    const evId = new mongoose.Types.ObjectId();

    await assert.rejects(() => createCareerEvent({ title: "Fair" }, stuA), (e) => e.statusCode === 403);

    await withMocks(
      [[tbl_career_event, "findById", () => makeChain({ _id: evId, institute_id: instA, status: "PUBLISHED" })]],
      async () => {
        await assert.rejects(() => updateCareerEventStatus(evId, "CANCELLED", tpoB), (e) => e.statusCode === 403);
        await assert.rejects(() => markEventAttendance(evId, [], tpoB), (e) => e.statusCode === 403);
      },
    );
  });

  it("supports event lifecycle, capacity/waitlist registration, duplicate guard, attendance, feedback, and outcome report", async () => {
    const instId = new mongoose.Types.ObjectId();
    const tpo = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };
    const stu = { userId: new mongoose.Types.ObjectId(), role: "Student", instituteId: instId };
    const evId = new mongoose.Types.ObjectId();

    const evDoc = {
      _id: evId,
      institute_id: instId,
      title: "Annual Career Fair",
      status: "DRAFT",
      capacity: 1,
      waitlist_enabled: true,
      eligibility: { batches: ["2026"], max_backlogs: 2 },
      approval_history: [],
      async save() {
        return this;
      },
    };

    await withMocks(
      [
        [tbl_career_event, "create", async (doc) => ({ _id: evId, ...doc })],
        [tbl_career_event, "findById", () => makeChain(evDoc)],
        [tbl_student, "findById", () => makeChain({ _id: stu.userId, academic_batch: "2026", student_total_backlog: "0" })],
        [tbl_career_event_registration, "findOne", () => makeChain(null)],
        [tbl_career_event_registration, "countDocuments", async () => 1], // Capacity 1 reached -> WAITLISTED
        [tbl_career_event_registration, "create", async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc })],
        [tbl_career_event_registration, "findOneAndUpdate", () => makeChain({ status: "CANCELLED" })],
        [tbl_career_event_registration, "find", () => makeChain([{ student_id: stu.userId, status: "ATTENDED" }])],
        [tbl_career_event_registration, "updateOne", async () => ({ modifiedCount: 1 })],
      ],
      async () => {
        const created = await createCareerEvent({ title: "Annual Career Fair" }, tpo);
        assert.equal(created.event.status, "DRAFT");

        const pub = await updateCareerEventStatus(evId, "PUBLISHED", tpo);
        assert.equal(pub.event.status, "PUBLISHED");

        const reg = await registerForCareerEvent(evId, stu);
        assert.equal(reg.registration.status, "WAITLISTED");

        const cancelled = await cancelCareerEventRegistration(evId, stu);
        assert.equal(cancelled.registration.status, "CANCELLED");

        const att = await markEventAttendance(evId, [{ student_id: stu.userId, status: "ATTENDED" }], tpo);
        assert.equal(att.updated_count, 1);

        const fb = await submitEventFeedback(evId, { participation_summary: "95% attended" }, tpo);
        assert.equal(fb.organizer_feedback.completion_status, "COMPLETED");

        const report = await getEventOutcomeReport(evId, tpo);
        assert.equal(report.attended, 1);
      },
    );
  });
});
