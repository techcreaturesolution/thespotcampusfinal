import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_training_program, {
  tbl_trainer_profile,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_session,
  tbl_training_trainer_assignment,
} from "../src/modules/training/training.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  assignTrainerToBatch,
  createTrainingBatch,
  createTrainingSession,
  enrollStudentInBatch,
  getBatchDashboardDetails,
  getEligibleStudentsForProgram,
  listAllTrainingBatches,
  transferStudentBetweenBatches,
  updateTrainingBatchStatus,
} from "../src/modules/training/training.service.js";

function withMocks(patches, fn) {
  const originals = [];
  for (const [obj, key, val] of patches) {
    originals.push([obj, key, obj[key]]);
    obj[key] = val;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [obj, key, val] of originals) {
        obj[key] = val;
      }
    });
}

function makeChain(result) {
  return {
    sort() { return this; },
    limit() { return this; },
    select() { return this; },
    populate() { return this; },
    lean() { return Promise.resolve(result); },
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
}

describe("S12-03 Training Batch Management", () => {
  const instA = new mongoose.Types.ObjectId();
  const tpoA = new mongoose.Types.ObjectId();
  const progId = new mongoose.Types.ObjectId();
  const batchAId = new mongoose.Types.ObjectId();
  const batchBId = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const trainerId = new mongoose.Types.ObjectId();

  it("validates batch dates, enforces lifecycle transitions, and blocks completion with pending sessions", async () => {
    const progDoc = { _id: progId, institute_id: instA, title: "Placement Prep", status: "PUBLISHED" };
    const batchDoc = {
      _id: batchAId,
      program_id: progId,
      institute_id: instA,
      batch_name: "Morning Batch",
      batch_code: "MORN-1",
      status: "ONGOING",
      capacity: 30,
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
        [tbl_training_batch, "findOne", (f) => makeChain(f.batch_code ? null : batchDoc)],
        [tbl_training_session, "countDocuments", async () => 2],
      ],
      async () => {
        await assert.rejects(
          () =>
            createTrainingBatch(
              progId,
              { batch_name: "Bad", batch_code: "BAD", start_date: "2026-12-20", end_date: "2026-12-10" },
              { userId: tpoA, role: "TPO" }
            ),
          (err) => err.statusCode === 400
        );

        // Cannot complete batch while 2 sessions are still pending
        await assert.rejects(
          () => updateTrainingBatchStatus(batchAId, { status: "COMPLETED" }, { userId: tpoA, role: "TPO" }),
          (err) => err.statusCode === 409
        );
      }
    );
  });

  it("transfers students between batches of the same program and blocks enrollment into closed/cancelled batches", async () => {
    const progDoc = { _id: progId, institute_id: instA, title: "Placement Prep", status: "PUBLISHED" };
    const batchA = {
      _id: batchAId,
      program_id: progId,
      institute_id: instA,
      batch_name: "Batch A",
      batch_code: "BA",
      capacity: 30,
      status: "OPEN_FOR_ENROLLMENT",
    };
    const batchB = {
      _id: batchBId,
      program_id: progId,
      institute_id: instA,
      batch_name: "Batch B",
      batch_code: "BB",
      capacity: 30,
      status: "OPEN_FOR_ENROLLMENT",
    };
    const closedBatch = { ...batchB, status: "CANCELLED" };
    const activeEnr = { _id: new mongoose.Types.ObjectId(), batch_id: batchAId, student_id: studentA, status: "ENROLLED", save: async () => {} };

    let enrollmentFindCount = 0;
    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instA })],
        [tbl_student, "find", () => makeChain([{ _id: studentA, student_name: "Alice" }])],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
        [tbl_training_batch, "findOne", (f) => makeChain(String(f._id) === String(batchAId) ? batchA : batchB)],
        [
          tbl_training_enrollment,
          "findOne",
          () => {
            enrollmentFindCount += 1;
            return makeChain(enrollmentFindCount === 1 ? activeEnr : null);
          },
        ],
        [tbl_training_enrollment, "countDocuments", async () => 5],
        [tbl_training_enrollment, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
      ],
      async () => {
        const res = await transferStudentBetweenBatches(
          batchAId,
          { student_id: studentA, target_batch_id: batchBId, reason: "Schedule clash" },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(res.transferred, true);
        assert.equal(activeEnr.status, "WITHDRAWN");
        assert.equal(String(res.enrollment.transferred_from_batch_id), String(batchAId));
      }
    );

    // Closed/cancelled batch blocks enrollment
    await withMocks(
      [
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instA })],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
        [tbl_training_batch, "findOne", () => makeChain(closedBatch)],
      ],
      async () => {
        await assert.rejects(
          () => enrollStudentInBatch(batchBId, { student_id: studentA }, { userId: tpoA, role: "TPO" }),
          (err) => err.statusCode === 400
        );
      }
    );
  });

  it("lists batches, assigns active trainers, validates session dates vs batch dates, and computes batch dashboard", async () => {
    const batchDoc = {
      _id: batchAId,
      program_id: progId,
      institute_id: instA,
      batch_name: "Batch A",
      batch_code: "BA",
      capacity: 40,
      status: "ONGOING",
      start_date: new Date("2026-12-01"),
      end_date: new Date("2026-12-30"),
      assigned_trainer_ids: [],
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_notification, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "find", () => makeChain([{ _id: studentA, student_name: "Alice" }])],
        [tbl_training_program, "findOne", () => makeChain({ _id: progId, institute_id: instA, status: "PUBLISHED" })],
        [tbl_training_batch, "find", () => makeChain([batchDoc])],
        [tbl_training_batch, "findOne", () => makeChain(batchDoc)],
        [tbl_trainer_profile, "findOne", () => makeChain({ _id: trainerId, status: "ACTIVE" })],
        [tbl_training_trainer_assignment, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
        [tbl_training_trainer_assignment, "find", () => makeChain([{ trainer_id: trainerId }])],
        [tbl_training_enrollment, "find", () => makeChain([{ student_id: studentA, status: "ENROLLED" }])],
        [
          tbl_training_session,
          "find",
          () =>
            makeChain([
              { status: "COMPLETED" },
              { status: "SCHEDULED" },
            ]),
        ],
      ],
      async () => {
        const listRes = await listAllTrainingBatches({ search: "BA" }, { userId: tpoA, role: "TPO" });
        assert.equal(listRes.batches.length, 1);

        const elig = await getEligibleStudentsForProgram(progId, {}, { userId: tpoA, role: "TPO" });
        assert.equal(elig.eligible_students[0].already_enrolled, true);

        const assignRes = await assignTrainerToBatch(batchAId, { trainer_id: trainerId }, { userId: tpoA, role: "TPO" });
        assert.equal(String(assignRes.assignment.batch_id), String(batchAId));

        // Session outside batch date range rejected
        await assert.rejects(
          () =>
            createTrainingSession(
              batchAId,
              { title: "Out of Range", session_date: "2027-01-15", start_time: "10:00", end_time: "11:00" },
              { userId: tpoA, role: "TPO" }
            ),
          (err) => err.statusCode === 400
        );

        const dash = await getBatchDashboardDetails(batchAId, { userId: tpoA, role: "TPO" });
        assert.equal(dash.overview.enrolled_count, 1);
        assert.equal(dash.overview.available_seats, 39);
        assert.equal(dash.overview.completion_percentage, 50);
      }
    );
  });
});
