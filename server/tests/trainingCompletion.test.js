import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  tbl_trainer_profile,
  tbl_training_attendance,
  tbl_training_batch,
  tbl_training_completion_rule,
  tbl_training_enrollment,
  tbl_training_module,
  tbl_training_module_progress,
  tbl_training_program,
  tbl_training_progress,
} from "../src/modules/training/training.model.js";
import tbl_assignment, { tbl_assignment_submission } from "../src/modules/assignment/assignment.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_training_certificate from "../src/modules/certificate/certificate.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  addTrainerProgressRemark,
  approveOrRejectCompletion,
  calculateAndPersistStudentProgress,
  getCompletionDashboardAndReports,
  getMyTrainingProgress,
  updateModuleProgress,
  upsertCompletionRule,
} from "../src/modules/training/trainingCompletion.service.js";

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

describe("S12-09 Training Completion Tracking", () => {
  const instA = new mongoose.Types.ObjectId();
  const coordA = new mongoose.Types.ObjectId();
  const trainerA = new mongoose.Types.ObjectId();
  const progA = new mongoose.Types.ObjectId();
  const batchA = new mongoose.Types.ObjectId();
  const modMand1 = new mongoose.Types.ObjectId();
  const modOpt1 = new mongoose.Types.ObjectId();
  const student1 = new mongoose.Types.ObjectId();

  it("validates weighted completion rules and excludes optional modules from mandatory calculation", async () => {
    let savedRule = null;
    await withMocks(
      [
        [
          tbl_training_completion_rule,
          "findOneAndUpdate",
          async (_q, u) => { savedRule = u; return u; },
        ],
      ],
      async () => {
        // Faculty cannot configure rules
        await assert.rejects(
          () => upsertCompletionRule(progA, {}, { userId: trainerA, role: "Faculty", instituteId: instA }),
          (err) => err.statusCode === 403,
        );

        // Weighted sum != 100 rejected
        await assert.rejects(
          () =>
            upsertCompletionRule(
              progA,
              { calculation_method: "WEIGHTED", weights: { modules: 50, attendance: 20, assignments: 10, assessments: 10 } },
              { userId: coordA, role: "TPO", instituteId: instA },
            ),
          (err) => err.statusCode === 400,
        );

        const ok = await upsertCompletionRule(
          progA,
          { calculation_method: "WEIGHTED", weights: { modules: 40, attendance: 20, assignments: 20, assessments: 20 }, require_manual_approval: true },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(ok.calculation_method, "WEIGHTED");
        assert.equal(savedRule.require_manual_approval, true);
      },
    );
  });

  it("calculates progress from actual modules, attendance, assignments, and assessments, enforces manual approval, and scopes dashboards", async () => {
    const assignId = new mongoose.Types.ObjectId();
    const examId = new mongoose.Types.ObjectId();
    let progressDoc = null;
    let modProgDoc = null;
    let attRows = [{ status: "PRESENT" }, { status: "ABSENT" }]; // 50% -> AT_RISK
    let subRows = [];
    let paperRows = [];
    const ruleObj = {
      calculation_method: "MODULE_BASED",
      min_attendance_percentage: 75,
      require_mandatory_modules: true,
      require_mandatory_assignments: true,
      require_mandatory_assessments: true,
      min_assessment_score_percentage: 50,
      require_manual_approval: true,
      at_risk_days_threshold: 7,
    };

    await withMocks(
      [
        [tbl_training_program, "findById", () => makeChain({ _id: progA, institute_id: instA, title: "Cloud Bootcamp", is_deleted: false })],
        [
          tbl_training_batch,
          "findById",
          () =>
            makeChain({
              _id: batchA,
              program_id: progA,
              institute_id: instA,
              batch_name: "Batch C1",
              end_date: new Date("2026-12-30T00:00:00Z"),
              assigned_trainer_id: trainerA,
              is_deleted: false,
            }),
        ],
        [tbl_training_enrollment, "findOne", () => makeChain({ student_id: student1, program_id: progA, batch_id: batchA, status: "ENROLLED" })],
        [tbl_training_enrollment, "find", () => makeChain([{ student_id: student1, program_id: { _id: progA, title: "Cloud Bootcamp" }, batch_id: { _id: batchA, batch_name: "Batch C1" }, status: "ENROLLED" }])],
        [tbl_training_completion_rule, "findOne", () => makeChain(ruleObj)],
        [
          tbl_training_module,
          "find",
          () =>
            makeChain([
              { _id: modMand1, program_id: progA, is_mandatory: true, is_deleted: false },
              { _id: modOpt1, program_id: progA, is_mandatory: false, is_deleted: false },
            ]),
        ],
        [tbl_training_module, "findById", () => makeChain({ _id: modMand1, program_id: progA, institute_id: instA, is_deleted: false })],
        [tbl_training_module_progress, "find", () => makeChain(modProgDoc ? [modProgDoc] : [])],
        [
          tbl_training_module_progress,
          "findOneAndUpdate",
          async (_q, u) => { modProgDoc = { _id: new mongoose.Types.ObjectId(), ...u }; return modProgDoc; },
        ],
        [tbl_training_attendance, "find", () => makeChain(attRows)],
        [tbl_assignment, "find", () => makeChain([{ _id: assignId }])],
        [tbl_assignment_submission, "find", () => makeChain(subRows)],
        [tbl_exam, "find", () => makeChain([{ _id: examId }])],
        [tbl_paper, "find", () => makeChain(paperRows)],
        [tbl_training_progress, "findOne", () => makeChain(progressDoc)],
        [tbl_training_progress, "findById", () => makeChain(progressDoc)],
        [tbl_training_progress, "find", () => makeChain(progressDoc ? [progressDoc] : [])],
        [
          tbl_training_progress,
          "create",
          async (d) => { progressDoc = { _id: new mongoose.Types.ObjectId(), ...d, save: async () => {} }; return progressDoc; },
        ],
        [tbl_training_certificate, "find", () => makeChain([])],
        [tbl_trainer_profile, "find", () => makeChain([])],
        [tbl_notification, "create", async () => ({})],
        [tbl_audit_log, "create", async () => ({})],
      ],
      async () => {
        // Complete mandatory module while attendance is 50% and assignments/assessments missing -> 100% module progress, but AT_RISK (NOT COMPLETED!)
        const step1 = await updateModuleProgress(
          student1,
          modMand1,
          { batch_id: batchA, completion_status: "COMPLETED" },
          { userId: trainerA, role: "Faculty", instituteId: instA },
        );
        assert.equal(step1.training_progress.overall_progress, 100);
        assert.equal(step1.training_progress.completion_status, "AT_RISK");
        assert.equal(step1.training_progress.eligibility_status, "NOT_ELIGIBLE");

        // Cannot approve while ineligible
        await assert.rejects(
          () => approveOrRejectCompletion(progressDoc._id, { decision: "APPROVED" }, { userId: coordA, role: "TPO", instituteId: instA }),
          (err) => err.statusCode === 400,
        );

        // Satisfy attendance (100%), assignment, and assessment -> PENDING_APPROVAL
        attRows = [{ status: "PRESENT" }, { status: "PRESENT" }];
        subRows = [{ assignment_id: assignId, status: "SUBMITTED" }];
        paperRows = [{ exam_id: String(examId), percentage: 85, evaluation_status: "evaluated" }];
        const step2 = await calculateAndPersistStudentProgress({
          studentId: student1,
          programId: progA,
          batchId: batchA,
          actor: { userId: coordA, role: "TPO", instituteId: instA },
          now: new Date("2026-12-10T00:00:00Z"),
        });
        assert.equal(step2.completion_status, "PENDING_APPROVAL");
        assert.equal(step2.eligibility_status, "ELIGIBLE");

        // Trainer cannot approve completion
        await assert.rejects(
          () => approveOrRejectCompletion(progressDoc._id, { decision: "APPROVED" }, { userId: trainerA, role: "Faculty", instituteId: instA }),
          (err) => err.statusCode === 403,
        );

        // Rejection requires mandatory reason
        await assert.rejects(
          () => approveOrRejectCompletion(progressDoc._id, { decision: "REJECTED", reason: "" }, { userId: coordA, role: "TPO", instituteId: instA }),
          (err) => err.statusCode === 400,
        );

        // Trainer adds remark
        await addTrainerProgressRemark(progressDoc._id, "Strong project work", { userId: trainerA, role: "Faculty", instituteId: instA });
        assert.equal(progressDoc.trainer_remarks.length, 1);

        // Coordinator approves -> COMPLETED
        const approved = await approveOrRejectCompletion(
          progressDoc._id,
          { decision: "APPROVED" },
          { userId: coordA, role: "TPO", instituteId: instA },
        );
        assert.equal(approved.completion_status, "COMPLETED");
        assert.ok(approved.actual_completion_date);

        // Student self view & coordinator dashboard match
        const stuDash = await getMyTrainingProgress({ userId: student1, role: "Student" });
        assert.equal(stuDash.progress[0].completion_status, "COMPLETED");

        const coordDash = await getCompletionDashboardAndReports({}, { userId: coordA, role: "TPO", instituteId: instA });
        assert.equal(coordDash.summary.completed, 1);
      },
    );
  });
});
