import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_training_program, {
  tbl_trainer_profile,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_material,
  tbl_training_module,
  tbl_training_session,
  tbl_training_trainer_assignment,
} from "../src/modules/training/training.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  addTrainingMaterial,
  assignTrainerToProgram,
  bulkEnrollStudentsInBatch,
  createTrainingBatch,
  createTrainingModule,
  createTrainingProgram,
  createTrainingSession,
  enrollStudentInBatch,
  listProgramMaterials,
  listTrainingPrograms,
  updateTrainingModule,
  updateTrainingProgramStatus,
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

describe("S12-01 Training Program Management", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoA = new mongoose.Types.ObjectId();
  const trainerId = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const studentOtherInst = new mongoose.Types.ObjectId();
  const progId = new mongoose.Types.ObjectId();
  const batchId = new mongoose.Types.ObjectId();

  it("creates training program, enforces lifecycle transitions, and hides drafts from students", async () => {
    const progDoc = {
      _id: progId,
      institute_id: instA,
      title: "DSA Bootcamp",
      program_code: "DSA-101",
      category: "Data Structures and Algorithms",
      level: "Intermediate",
      mode: "Hybrid",
      status: "DRAFT",
      assigned_trainer_ids: [],
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instA })],
        [tbl_training_program, "findOne", () => makeChain(null)],
        [tbl_training_program, "create", async (doc) => ({ _id: progId, ...doc })],
        [tbl_training_program, "find", (filter) => makeChain(filter.status?.$in ? [] : [progDoc])],
      ],
      async () => {
        const created = await createTrainingProgram(
          { title: "DSA Bootcamp", program_code: "DSA-101", category: "Data Structures and Algorithms" },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(created.program.status, "DRAFT");

        // Student cannot see DRAFT programs
        const studentView = await listTrainingPrograms({}, { userId: studentA, role: "Student" });
        assert.equal(studentView.programs.length, 0);
      }
    );

    // Invalid status transition DRAFT -> COMPLETED rejected
    await withMocks(
      [
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
      ],
      async () => {
        await assert.rejects(
          () => updateTrainingProgramStatus(progId, { status: "COMPLETED" }, { userId: tpoA, role: "TPO" }),
          (err) => err.statusCode === 400
        );
      }
    );
  });

  it("manages batches, prevents duplicate/cross-institute enrollment, and assigns trainers", async () => {
    const progDoc = {
      _id: progId,
      institute_id: instA,
      title: "DSA Bootcamp",
      status: "PUBLISHED",
      eligible_batches: ["2026"],
      assigned_trainer_ids: [],
      save: async () => {},
    };
    const batchDoc = {
      _id: batchId,
      program_id: progId,
      institute_id: instA,
      batch_name: "Batch Alpha",
      batch_code: "ALPHA-1",
      capacity: 1,
    };

    const notifs = [];
    await withMocks(
      [
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
        [tbl_training_batch, "findOne", (f) => makeChain(f.batch_code ? null : batchDoc)],
        [tbl_training_batch, "create", async (d) => ({ _id: batchId, ...d })],
        [tbl_student, "findById", (id) => makeChain(String(id) === String(studentOtherInst) ? { _id: studentOtherInst, institute_id: instB } : { _id: studentA, institute_id: instA, academic_batch: "2026" })],
        [tbl_student, "find", () => makeChain([{ _id: studentA, institute_id: instA, academic_batch: "2026" }])],
        [tbl_training_enrollment, "findOne", () => makeChain(null)],
        [tbl_training_enrollment, "countDocuments", async () => 0],
        [tbl_training_enrollment, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
        [tbl_trainer_profile, "findOne", () => makeChain(null)],
        [tbl_training_trainer_assignment, "findOne", () => makeChain(null)],
        [tbl_training_trainer_assignment, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
        [tbl_notification, "create", async (n) => { notifs.push(n); return n; }],
      ],
      async () => {
        const bRes = await createTrainingBatch(progId, { batch_name: "Batch Alpha", batch_code: "ALPHA-1", capacity: 1 }, { userId: tpoA, role: "TPO" });
        assert.equal(bRes.batch.batch_code, "ALPHA-1");

        // Cross-institute student blocked
        await assert.rejects(
          () => enrollStudentInBatch(batchId, { student_id: studentOtherInst }, { userId: tpoA, role: "TPO" }),
          (err) => err.statusCode === 403
        );

        const bulk = await bulkEnrollStudentsInBatch(batchId, { academic_batch: "2026" }, { userId: tpoA, role: "TPO" });
        assert.equal(bulk.enrolled_count, 1);

        const tr = await assignTrainerToProgram(progId, { trainer_id: trainerId }, { userId: tpoA, role: "TPO" });
        assert.equal(String(tr.assignment.trainer_id), String(trainerId));
        assert.ok(notifs.length >= 2);
      }
    );
  });

  it("detects trainer session conflicts, locks ongoing curriculum edits, and restricts materials to enrolled students", async () => {
    const progDoc = { _id: progId, institute_id: instA, title: "DSA", status: "ONGOING" };
    const batchDoc = { _id: batchId, program_id: progId, institute_id: instA, assigned_trainer_id: trainerId };
    const modDoc = { _id: new mongoose.Types.ObjectId(), program_id: progId, module_name: "Arrays" };

    await withMocks(
      [
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instA })],
        [tbl_training_program, "findOne", () => makeChain(progDoc)],
        [tbl_training_batch, "findOne", () => makeChain(batchDoc)],
        [tbl_training_module, "findOne", () => makeChain(modDoc)],
        [tbl_training_module, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
        [tbl_training_session, "find", () => makeChain([{ title: "Morning Session", start_time: "10:00", end_time: "12:00" }])],
        [tbl_training_enrollment, "findOne", () => makeChain(null)],
        [tbl_training_material, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
      ],
      async () => {
        // Curriculum edit locked once ONGOING
        await assert.rejects(
          () => updateTrainingModule(modDoc._id, { module_name: "Updated" }, { userId: tpoA, role: "TPO" }),
          (err) => err.statusCode === 409
        );

        // Overlapping session for same trainer rejected
        await assert.rejects(
          () =>
            createTrainingSession(
              batchId,
              { title: "Overlap", session_date: "2026-12-20", start_time: "11:00", end_time: "12:30", trainer_id: trainerId },
              { userId: tpoA, role: "TPO" }
            ),
          (err) => err.statusCode === 409
        );

        const modRes = await createTrainingModule(progId, { module_name: "Trees" }, { userId: tpoA, role: "TPO" });
        assert.equal(modRes.module.module_name, "Trees");

        const matRes = await addTrainingMaterial(progId, { title: "Slides", file_url: "https://cdn.example.com/slides.pdf" }, { userId: tpoA, role: "TPO" });
        assert.equal(matRes.material.title, "Slides");

        // Unenrolled student blocked from viewing materials
        await assert.rejects(
          () => listProgramMaterials(progId, { userId: studentA, role: "Student" }),
          (err) => err.statusCode === 403
        );
      }
    );
  });
});
