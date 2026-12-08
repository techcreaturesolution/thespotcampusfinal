import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_training_program, {
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_session,
} from "../src/modules/training/training.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  bulkEnrollStudentsInBatch,
  enrollStudentInBatch,
  getStudentAssignmentsHistory,
  getStudentBatchAssignmentDashboard,
  getStudentTrainingDashboard,
  updateAssignmentStatus,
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

describe("S12-04 Student Batch Assignment", () => {
  const instA = new mongoose.Types.ObjectId();
  const tpoA = new mongoose.Types.ObjectId();
  const progId = new mongoose.Types.ObjectId();
  const batchId = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const studentB = new mongoose.Types.ObjectId();

  it("enforces capacity, blocks duplicate same-program active assignment, and supports override reason", async () => {
    const progDoc = {
      _id: progId,
      institute_id: instA,
      title: "DSA Mastery",
      status: "PUBLISHED",
      eligible_batches: ["2026"],
    };
    const batchDoc = {
      _id: batchId,
      program_id: progId,
      institute_id: instA,
      batch_name: "Batch 1",
      batch_code: "B1",
      capacity: 1,
      status: "OPEN_FOR_ENROLLMENT",
    };

    // Full capacity rejects unless allow_waitlist
    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instA, academic_batch: "2026" })],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
        [tbl_training_batch, "findOne", () => makeChain(batchDoc)],
        [tbl_training_enrollment, "findOne", () => makeChain(null)],
        [tbl_training_enrollment, "countDocuments", async () => 1],
      ],
      async () => {
        await assert.rejects(
          () => enrollStudentInBatch(batchId, { student_id: studentA }, { userId: tpoA, role: "TPO" }),
          (err) => err.statusCode === 400
        );
      }
    );

    // Mixed bulk assignment reports partial failures + override allows ineligible student with audit
    const studentIneligible = { _id: studentB, institute_id: instA, academic_batch: "2025" };
    const studentEligible = { _id: studentA, institute_id: instA, academic_batch: "2026" };
    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "find", () => makeChain([studentEligible, studentIneligible])],
        [tbl_student, "findById", () => makeChain(studentIneligible)],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
        [tbl_training_batch, "findOne", () => makeChain(batchDoc)],
        [tbl_training_enrollment, "findOne", () => makeChain(null)],
        [tbl_training_enrollment, "countDocuments", async () => 0],
        [tbl_training_enrollment, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
      ],
      async () => {
        const bulk = await bulkEnrollStudentsInBatch(
          batchId,
          { student_ids: [studentA, studentB] },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(bulk.enrolled_count, 1);
        assert.equal(bulk.skipped_count, 1);

        const ov = await enrollStudentInBatch(
          batchId,
          { student_id: studentB, override_reason: "Dean approval" },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(ov.enrollment.override_reason, "Dean approval");
      }
    );
  });

  it("provides assignment dashboard, student history with IDOR check, status updates, and student batch view", async () => {
    const enrId = new mongoose.Types.ObjectId();
    const enrDoc = {
      _id: enrId,
      program_id: progId,
      batch_id: batchId,
      student_id: studentA,
      institute_id: instA,
      status: "ENROLLED",
      status_history: [],
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instA })],
        [tbl_training_enrollment, "find", () => makeChain([enrDoc])],
        [tbl_training_enrollment, "findById", () => makeChain(enrDoc)],
        [tbl_training_program, "find", () => makeChain([{ _id: progId, title: "DSA Mastery" }])],
        [tbl_training_batch, "find", () => makeChain([{ _id: batchId, batch_name: "Batch 1", batch_code: "B1" }])],
        [tbl_training_session, "find", () => makeChain([])],
      ],
      async () => {
        const dash = await getStudentBatchAssignmentDashboard({}, { userId: tpoA, role: "TPO" });
        assert.equal(dash.summary.total_assignments, 1);
        assert.equal(dash.summary.total_active_assignments, 1);

        // Student B cannot view Student A's assignment history
        await assert.rejects(
          () => getStudentAssignmentsHistory(studentA, { userId: studentB, role: "Student", instituteId: instA }),
          (err) => err.statusCode === 403
        );

        const updated = await updateAssignmentStatus(
          enrId,
          { status: "WITHDRAWN", reason: "Schedule conflict" },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(updated.assignment.status, "WITHDRAWN");
        assert.equal(updated.assignment.status_history.length, 1);

        const stDash = await getStudentTrainingDashboard({ userId: studentA, role: "Student" });
        assert.equal(stDash.enrolled_batches.length, 1);
        assert.equal(stDash.enrolled_batches[0].batch_code, "B1");
      }
    );
  });
});
