import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  tbl_trainer_profile,
  tbl_training_attendance,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_program,
  tbl_training_progress,
  tbl_training_session,
} from "../src/modules/training/training.model.js";
import tbl_assignment, { tbl_assignment_submission } from "../src/modules/assignment/assignment.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_training_certificate, { CERTIFICATE_STATUSES } from "../src/modules/certificate/certificate.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  exportTrainingAnalyticsReport,
  getBatchAnalytics,
  getProgramAnalytics,
  getStudentTrainingAnalytics,
  getTrainerWorkloadAnalytics,
  getTrainingAnalyticsOverview,
  getTrainingTrendsAndInsights,
} from "../src/modules/training/trainingAnalytics.service.js";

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

describe("S12-10 Training Analytics", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const coordA = new mongoose.Types.ObjectId();
  const trainerA = new mongoose.Types.ObjectId();
  const trainerProfileA = new mongoose.Types.ObjectId();
  const progA = new mongoose.Types.ObjectId();
  const batchA = new mongoose.Types.ObjectId();
  const batchB = new mongoose.Types.ObjectId();
  const stu1 = new mongoose.Types.ObjectId();
  const stu2 = new mongoose.Types.ObjectId();
  const stuWithdrawn = new mongoose.Types.ObjectId();
  const assign1 = new mongoose.Types.ObjectId();
  const exam1 = new mongoose.Types.ObjectId();

  it("computes overview, program, batch, student, trainer, trends, and consistent CSV export while enforcing RBAC", async () => {
    const audits = [];
    await withMocks(
      [
        [
          tbl_training_program,
          "find",
          () => makeChain([{ _id: progA, institute_id: instA, title: "AI & ML Track", category: "Technical", status: "ONGOING", duration_label: "6 Weeks" }]),
        ],
        [
          tbl_training_batch,
          "find",
          () =>
            makeChain([
              { _id: batchA, program_id: progA, institute_id: instA, batch_name: "Batch A", batch_code: "BA", status: "ONGOING", capacity: 30, assigned_trainer_id: trainerA, assigned_trainer_ids: [trainerA] },
              { _id: batchB, program_id: progA, institute_id: instA, batch_name: "Batch B", batch_code: "BB", status: "SCHEDULED", capacity: 30, assigned_trainer_id: new mongoose.Types.ObjectId(), assigned_trainer_ids: [] },
            ]),
        ],
        [
          tbl_training_enrollment,
          "find",
          () =>
            makeChain([
              { student_id: { _id: stu1, student_name: "Alice" }, program_id: progA, batch_id: batchA, status: "ENROLLED", enrolled_at: new Date("2026-11-01T00:00:00Z") },
              { student_id: { _id: stu2, student_name: "Bob" }, program_id: progA, batch_id: batchA, status: "ACTIVE", enrolled_at: new Date("2026-11-05T00:00:00Z") },
              { student_id: { _id: stuWithdrawn, student_name: "Eve" }, program_id: progA, batch_id: batchA, status: "WITHDRAWN", enrolled_at: new Date("2026-11-06T00:00:00Z") },
            ]),
        ],
        [
          tbl_training_session,
          "find",
          () => makeChain([{ _id: new mongoose.Types.ObjectId(), batch_id: batchA, status: "COMPLETED", attendance_status: "SUBMITTED" }]),
        ],
        [
          tbl_training_attendance,
          "find",
          () =>
            makeChain([
              { batch_id: batchA, student_id: stu1, status: "PRESENT" },
              { batch_id: batchA, student_id: stu2, status: "ABSENT" },
            ]),
        ],
        [tbl_assignment, "find", () => makeChain([{ _id: assign1, module_scope: "TRAINING" }])],
        [tbl_assignment_submission, "find", () => makeChain([{ assignment_id: assign1, batch_id: batchA, student_id: stu1, status: "EVALUATED" }])],
        [tbl_exam, "find", () => makeChain([{ _id: exam1, module_scope: "TRAINING" }])],
        [
          tbl_paper,
          "find",
          () =>
            makeChain([
              { exam_id: String(exam1), student_id: stu1, status: "submitted", evaluation_status: "evaluated", percentage: 90, passed: true },
              { exam_id: String(exam1), student_id: stu2, status: "submitted", evaluation_status: "evaluated", percentage: 30, passed: false },
            ]),
        ],
        [
          tbl_training_progress,
          "find",
          () =>
            makeChain([
              { student_id: stu1, program_id: progA, batch_id: batchA, overall_progress: 100, completion_status: "COMPLETED", actual_completion_date: new Date("2026-12-01T00:00:00Z") },
              { student_id: stu2, program_id: progA, batch_id: batchA, overall_progress: 40, completion_status: "AT_RISK" },
            ]),
        ],
        [
          tbl_training_certificate,
          "find",
          () =>
            makeChain([
              { student_id: stu1, training_program_id: progA, certificate_status: CERTIFICATE_STATUSES.ISSUED, issue_date: new Date("2026-12-02T00:00:00Z") },
              { student_id: stu2, training_program_id: progA, certificate_status: CERTIFICATE_STATUSES.REVOKED },
            ]),
        ],
        [
          tbl_trainer_profile,
          "find",
          () => makeChain([{ _id: trainerProfileA, user_id: trainerA, full_name: "Prof. Rao", trainer_type: "INTERNAL" }]),
        ],
        [tbl_audit_log, "create", async (a) => { audits.push(a); return a; }],
      ],
      async () => {
        // Cross-institute blocked
        await assert.rejects(
          () => getTrainingAnalyticsOverview({ institute_id: instB }, { userId: coordA, role: "TPO", instituteId: instA }),
          (err) => err.statusCode === 403,
        );

        const ov = await getTrainingAnalyticsOverview({}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(ov.overview.total_enrolled_students, 2); // withdrawn excluded from active denominator
        assert.equal(ov.overview.withdrawn_students, 1);
        assert.equal(ov.overview.students_completed, 1);
        assert.equal(ov.overview.total_certificates_issued, 1); // revoked excluded
        assert.equal(ov.performance.overall_completion_rate, 50);
        assert.equal(ov.performance.average_attendance_percentage, 50);
        assert.equal(ov.performance.assessment_pass_rate, 50);

        const progRes = await getProgramAnalytics({}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(progRes.programs[0].completion_rate, 50);

        // Trainer sees only assigned batchA, not batchB
        const trainerBatches = await getBatchAnalytics({}, { userId: trainerA, role: "Faculty", instituteId: instA });
        assert.equal(trainerBatches.batches.length, 1);
        assert.equal(trainerBatches.batches[0].batch_name, "Batch A");

        // Student self-isolation: stu1 sees only stu1
        const stuSelf = await getStudentTrainingAnalytics({}, { userId: stu1, role: "Student" });
        assert.equal(stuSelf.total, 1);
        assert.equal(stuSelf.students[0].student_id, String(stu1));
        assert.equal(stuSelf.students[0].classification, "COMPLETED");

        // Trainer workload
        const workload = await getTrainerWorkloadAnalytics({}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(workload.trainers[0].students_handled, 2);
        assert.equal(workload.trainers[0].attendance_submission_rate, 100);

        // Trends & measurable insights
        const trends = await getTrainingTrendsAndInsights({}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.ok(trends.trends.length >= 1);
        assert.ok(trends.insights.length >= 1);

        // CSV Export matches overview & writes audit log
        const exported = await exportTrainingAnalyticsReport({}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.ok(exported.csv.includes("Overall Completion Rate %,50"));
        assert.equal(audits.length, 1);
      },
    );
  });
});
