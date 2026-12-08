import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_assignment, {
  ASSIGNMENT_STATUS,
  ASSIGNMENT_TYPE,
  MODULE_SCOPE,
  SUBMISSION_STATUS,
  tbl_assignment_allocation,
  tbl_assignment_attachment,
  tbl_assignment_evaluation,
  tbl_assignment_feedback,
  tbl_assignment_submission,
  tbl_assignment_submission_version,
} from "../src/modules/assignment/assignment.model.js";
import {
  tbl_trainer_profile,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_program,
} from "../src/modules/training/training.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import {
  cancelAssignment,
  createAssignment,
  distributeTrainingAssignment,
  downloadAssignmentAttachment,
  evaluateAssignmentSubmission,
  getAssignmentDetailsForUser,
  getStudentAssignmentDashboard,
  getSubmissionHistory,
  getTrainingAssignmentDashboardAnalytics,
  previewTrainingAssignmentDistribution,
  publishAssignment,
  submitAssignment,
} from "../src/modules/assignment/assignment.service.js";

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

describe("S12-06 Training Assignment Management", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const coordA = new mongoose.Types.ObjectId();
  const trainerA = new mongoose.Types.ObjectId();
  const trainerOther = new mongoose.Types.ObjectId();
  const progA = new mongoose.Types.ObjectId();
  const progOther = new mongoose.Types.ObjectId();
  const batchA = new mongoose.Types.ObjectId();
  const student1 = new mongoose.Types.ObjectId();
  const student2 = new mongoose.Types.ObjectId();
  const studentUnenrolled = new mongoose.Types.ObjectId();

  it("creates training assignment, enforces batch-program relationship, trainer access, deadlines, and draft visibility", async () => {
    const progDoc = { _id: progA, institute_id: instA, is_deleted: false };
    const batchDoc = {
      _id: batchA,
      program_id: progA,
      institute_id: instA,
      assigned_trainer_id: trainerA,
      assigned_trainer_ids: [trainerA],
      is_deleted: false,
    };

    const createdDocs = [];
    await withMocks(
      [
        [tbl_assignment, "findOne", () => makeChain(null)],
        [tbl_assignment, "create", async (d) => { const doc = { _id: new mongoose.Types.ObjectId(), ...d }; createdDocs.push(doc); return doc; }],
        [tbl_training_program, "findById", () => makeChain(progDoc)],
        [tbl_training_batch, "findById", () => makeChain(batchDoc)],
        [tbl_trainer_profile, "find", () => makeChain([])],
      ],
      async () => {
        // Invalid deadline (due_at <= start_at)
        await assert.rejects(
          () =>
            createAssignment(
              {
                title: "DSA Week 1",
                assignment_code: "TRG-01",
                module_scope: MODULE_SCOPE.TRAINING,
                training_program_id: progA,
                training_batch_id: batchA,
                total_marks: 100,
                start_at: "2026-12-10T10:00:00Z",
                due_at: "2026-12-09T10:00:00Z",
              },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        // Invalid batch/program relationship
        await assert.rejects(
          () =>
            createAssignment(
              {
                title: "Mismatch",
                assignment_code: "TRG-02",
                module_scope: MODULE_SCOPE.TRAINING,
                training_program_id: progOther,
                training_batch_id: batchA,
                total_marks: 100,
                due_at: "2026-12-20T10:00:00Z",
              },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        // Unauthorized trainer blocked
        await assert.rejects(
          () =>
            createAssignment(
              {
                title: "Unauth Trainer",
                assignment_code: "TRG-03",
                module_scope: MODULE_SCOPE.TRAINING,
                training_program_id: progA,
                training_batch_id: batchA,
                total_marks: 100,
                due_at: "2026-12-20T10:00:00Z",
              },
              { userId: trainerOther, role: "Faculty", instituteId: instA },
            ),
          (err) => err.statusCode === 403,
        );

        // Authorized trainer succeeds
        const created = await createAssignment(
          {
            title: "Arrays Lab",
            assignment_code: "TRG-ARR-01",
            module_scope: MODULE_SCOPE.TRAINING,
            training_program_id: progA,
            training_batch_id: batchA,
            assignment_type: ASSIGNMENT_TYPE.PRACTICAL_TASK,
            total_marks: 100,
            passing_marks: 40,
            start_at: "2026-12-08T10:00:00Z",
            due_at: "2026-12-15T10:00:00Z",
            allow_resubmission: true,
          },
          { userId: trainerA, role: "Faculty", instituteId: instA },
        );
        assert.equal(created.module_scope, MODULE_SCOPE.TRAINING);
        assert.equal(created.status, ASSIGNMENT_STATUS.DRAFT);
      },
    );

    // Draft visibility blocked for students
    await withMocks(
      [[tbl_assignment, "findById", () => makeChain(createdDocs[0])]],
      async () => {
        await assert.rejects(
          () => getAssignmentDetailsForUser(createdDocs[0]._id, { userId: student1, role: "Student" }),
          (err) => err.statusCode === 403,
        );
      },
    );
  });

  it("distributes to batch or selected students, prevents duplicates, and rejects unenrolled students", async () => {
    const assignDoc = {
      _id: new mongoose.Types.ObjectId(),
      institute_id: instA,
      title: "System Design Case Study",
      module_scope: MODULE_SCOPE.TRAINING,
      training_program_id: progA,
      training_batch_id: batchA,
      training_batch_ids: [batchA],
      status: ASSIGNMENT_STATUS.DRAFT,
      distribution_history: [],
      save: async () => {},
    };
    const batchDoc = { _id: batchA, program_id: progA, institute_id: instA, assigned_trainer_id: trainerA, is_deleted: false };
    const allocs = [];
    const notifs = [];

    await withMocks(
      [
        [tbl_assignment, "findById", () => makeChain(assignDoc)],
        [tbl_training_program, "findById", () => makeChain({ _id: progA, institute_id: instA, is_deleted: false })],
        [tbl_training_batch, "findById", () => makeChain(batchDoc)],
        [
          tbl_training_enrollment,
          "find",
          () =>
            makeChain([
              { batch_id: batchA, student_id: { _id: student1, student_name: "Alice" }, status: "ENROLLED" },
              { batch_id: batchA, student_id: { _id: student2, student_name: "Bob" }, status: "ACTIVE" },
            ]),
        ],
        [
          tbl_assignment_allocation,
          "find",
          () => makeChain(allocs),
        ],
        [
          tbl_assignment_allocation,
          "findOne",
          (q) => makeChain(allocs.find((a) => String(a.student_id) === String(q.student_id)) || null),
        ],
        [
          tbl_assignment_allocation,
          "create",
          async (d) => { const doc = { _id: new mongoose.Types.ObjectId(), ...d }; allocs.push(doc); return doc; },
        ],
        [tbl_notification, "create", async (n) => { notifs.push(n); return n; }],
      ],
      async () => {
        const preview = await previewTrainingAssignmentDistribution(
          assignDoc._id,
          { batch_id: batchA },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(preview.target_count, 2);

        // Reject unenrolled student
        await assert.rejects(
          () =>
            distributeTrainingAssignment(
              assignDoc._id,
              { batch_id: batchA, student_ids: [studentUnenrolled] },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        // Distribute to selected student1
        const d1 = await distributeTrainingAssignment(
          assignDoc._id,
          { batch_id: batchA, student_ids: [student1], publish_now: true },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(d1.allocatedCount, 1);
        assert.equal(assignDoc.status, ASSIGNMENT_STATUS.PUBLISHED);

        // Distribute to entire batch -> student1 skipped as duplicate, student2 added
        const d2 = await distributeTrainingAssignment(
          assignDoc._id,
          { batch_id: batchA },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(d2.allocatedCount, 1);
        assert.equal(d2.skippedDuplicate, 1);
        assert.ok(notifs.length >= 2);
      },
    );
  });

  it("handles submission, resubmission versioning, evaluation boundaries, unpublished marks restriction, analytics, and IDOR", async () => {
    const assignId = new mongoose.Types.ObjectId();
    const subId = new mongoose.Types.ObjectId();
    const assignDoc = {
      _id: assignId,
      institute_id: instA,
      title: "API Design Project",
      module_scope: MODULE_SCOPE.TRAINING,
      training_program_id: progA,
      training_batch_id: batchA,
      training_batch_ids: [batchA],
      status: ASSIGNMENT_STATUS.PUBLISHED,
      total_marks: 50,
      passing_marks: 20,
      due_at: new Date("2026-12-20T10:00:00Z"),
      allow_late_submission: true,
      late_penalty_percentage: 10,
      allow_resubmission: true,
      max_attempts: 3,
      max_file_size_mb: 10,
      results_published: false,
      status_history: [],
      save: async () => {},
    };

    const allocDoc = { _id: new mongoose.Types.ObjectId(), assignment_id: assignId, batch_id: batchA, student_id: student1, status: "ASSIGNED", save: async () => {} };
    let subDoc = null;
    const versions = [];
    let evalDoc = null;
    const feedbacks = [];

    await withMocks(
      [
        [tbl_assignment, "findById", () => makeChain(assignDoc)],
        [tbl_assignment, "find", () => makeChain([assignDoc])],
        [tbl_assignment_allocation, "findOne", () => makeChain(allocDoc)],
        [tbl_assignment_allocation, "find", () => makeChain([allocDoc])],
        [tbl_assignment_submission, "findOne", () => makeChain(subDoc)],
        [tbl_assignment_submission, "findById", () => makeChain(subDoc)],
        [tbl_assignment_submission, "find", () => makeChain(subDoc ? [subDoc] : [])],
        [
          tbl_assignment_submission,
          "create",
          async (d) => { subDoc = { _id: subId, ...d, save: async () => {} }; return subDoc; },
        ],
        [
          tbl_assignment_submission_version,
          "create",
          async (v) => { versions.push(v); return v; },
        ],
        [tbl_assignment_submission_version, "find", () => makeChain([...versions].reverse())],
        [tbl_assignment_evaluation, "findOne", () => makeChain(evalDoc)],
        [
          tbl_assignment_evaluation,
          "create",
          async (e) => { evalDoc = { _id: new mongoose.Types.ObjectId(), ...e, save: async () => {} }; return evalDoc; },
        ],
        [tbl_assignment_feedback, "create", async (f) => { feedbacks.push(f); return f; }],
        [tbl_assignment_feedback, "find", () => makeChain(feedbacks)],
        [tbl_training_batch, "findById", () => makeChain({ _id: batchA, program_id: progA, institute_id: instA, batch_name: "Batch A", assigned_trainer_id: trainerA, is_deleted: false })],
        [tbl_training_batch, "find", () => makeChain([{ _id: batchA, batch_name: "Batch A" }])],
        [tbl_training_program, "findById", () => makeChain({ _id: progA, institute_id: instA, is_deleted: false })],
        [tbl_notification, "create", async () => ({})],
      ],
      async () => {
        // Invalid file type rejected
        await assert.rejects(
          () =>
            submitAssignment(
              assignId,
              {
                text_response: "v1",
                attachments: [{ file_name: "evil.exe", mime_type: "application/x-msdownload", file_size_bytes: 100 }],
              },
              { userId: student1, role: "Student" },
              new Date("2026-12-10T10:00:00Z"),
            ),
          (err) => err.statusCode === 400,
        );

        // Valid v1 submission
        const s1 = await submitAssignment(
          assignId,
          { text_response: "Initial solution", external_links: ["https://github.com/demo/repo"] },
          { userId: student1, role: "Student" },
          new Date("2026-12-10T10:00:00Z"),
        );
        assert.equal(s1.attempt_number, 1);
        assert.equal(s1.status, SUBMISSION_STATUS.SUBMITTED);
        assert.equal(versions.length, 1);

        // Marks > total_marks rejected
        await assert.rejects(
          () =>
            evaluateAssignmentSubmission(
              subId,
              { marks_obtained: 60 },
              { userId: trainerA, role: "Faculty", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        // Trainer requests resubmission (unpublished)
        await evaluateAssignmentSubmission(
          subId,
          { marks_obtained: 20, decision: "RESUBMISSION_REQUESTED", comment: "Add error handling", publish_results: false },
          { userId: trainerA, role: "Faculty", instituteId: instA },
        );
        assert.equal(subDoc.status, SUBMISSION_STATUS.RESUBMISSION_REQUESTED);

        // Student cannot see unpublished marks
        const stuDashBefore = await getStudentAssignmentDashboard({}, { userId: student1, role: "Student" });
        assert.equal(stuDashBefore.all[0].marks_obtained, null);

        // Student resubmits (v2)
        const s2 = await submitAssignment(
          assignId,
          { text_response: "Updated solution with error handling", resubmission_reason: "Fixed per trainer feedback" },
          { userId: student1, role: "Student" },
          new Date("2026-12-12T10:00:00Z"),
        );
        assert.equal(s2.attempt_number, 2);
        assert.equal(s2.status, SUBMISSION_STATUS.RESUBMITTED);
        assert.equal(versions.length, 2);

        // Trainer evaluates & publishes marks
        await evaluateAssignmentSubmission(
          subId,
          { marks_obtained: 46, decision: "APPROVED", comment: "Great improvement", detailed_feedback: "Clean API", publish_results: true },
          { userId: trainerA, role: "Faculty", instituteId: instA },
        );
        assert.equal(evalDoc.audit_trail.length, 2);
        assert.equal(subDoc.results_published, true);

        const stuDashAfter = await getStudentAssignmentDashboard({}, { userId: student1, role: "Student" });
        assert.equal(stuDashAfter.all[0].marks_obtained, 46);
        assert.equal(stuDashAfter.all[0].trainer_feedback, "Clean API");

        // Student IDOR: student2 cannot view student1 submission history
        await assert.rejects(
          () => getSubmissionHistory(assignId, student1, { userId: student2, role: "Student" }),
          (err) => err.statusCode === 403,
        );

        // Analytics check
        const analytics = await getTrainingAssignmentDashboardAnalytics(
          {},
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(analytics.summary.total_assignments, 1);
        assert.equal(analytics.summary.evaluated_submissions, 1);
        assert.equal(analytics.summary.average_marks, 46);
        assert.equal(analytics.batch_analytics.length, 1);
        assert.equal(analytics.student_analytics.length, 1);

        // Cancel assignment blocks new submissions
        await cancelAssignment(assignId, "Batch rescheduled", { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(assignDoc.status, ASSIGNMENT_STATUS.CANCELLED);
        await assert.rejects(
          () => submitAssignment(assignId, { text_response: "late" }, { userId: student1, role: "Student" }),
          (err) => err.statusCode === 403,
        );

        // Cross-institute attachment download blocked
        await withMocks(
          [[tbl_assignment_attachment, "findById", () => makeChain({ _id: new mongoose.Types.ObjectId(), assignment_id: assignId, uploaded_by: student1, is_reference_material: false })]],
          async () => {
            await assert.rejects(
              () => downloadAssignmentAttachment(new mongoose.Types.ObjectId(), { userId: coordA, role: "TPO", instituteId: instB }),
              (err) => err.statusCode === 403,
            );
          },
        );
      },
    );
  });
});
