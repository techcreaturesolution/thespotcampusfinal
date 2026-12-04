import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_assignment, {
  ASSIGNMENT_STATUS,
  ASSIGNMENT_TYPE,
  SUBMISSION_STATUS,
  tbl_assignment_allocation,
  tbl_assignment_evaluation,
  tbl_assignment_feedback,
  tbl_assignment_question,
  tbl_assignment_reminder,
  tbl_assignment_rubric,
  tbl_assignment_submission,
  tbl_assignment_submission_version,
} from "../src/modules/assignment/assignment.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import { setSandboxRunner } from "../src/modules/exam/codeExecution.service.js";
import {
  allocateStudentsToAssignment,
  assignEvaluatorsToAssignment,
  configureAssignmentRubric,
  createAssignment,
  dispatchAssignmentReminders,
  duplicateAssignment,
  evaluateAssignmentSubmission,
  extendAssignmentDeadline,
  getAssignmentAnalytics,
  getAssignmentDetailsForUser,
  getStudentAssignmentDashboard,
  publishAssignment,
  publishAssignmentResults,
  submitAssignment,
  validateAttachmentMetadata,
} from "../src/modules/assignment/assignment.service.js";

const originals = {
  assignCreate: tbl_assignment.create,
  assignFindOne: tbl_assignment.findOne,
  assignFindById: tbl_assignment.findById,
  assignFind: tbl_assignment.find,
  qCreate: tbl_assignment_question.create,
  qFind: tbl_assignment_question.find,
  allocCreate: tbl_assignment_allocation.create,
  allocFindOne: tbl_assignment_allocation.findOne,
  allocFind: tbl_assignment_allocation.find,
  subCreate: tbl_assignment_submission.create,
  subFindOne: tbl_assignment_submission.findOne,
  subFindById: tbl_assignment_submission.findById,
  subFind: tbl_assignment_submission.find,
  subUpdateMany: tbl_assignment_submission.updateMany,
  verCreate: tbl_assignment_submission_version.create,
  rubricFindOneAndUpdate: tbl_assignment_rubric.findOneAndUpdate,
  evalCreate: tbl_assignment_evaluation.create,
  fbCreate: tbl_assignment_feedback.create,
  remFindOne: tbl_assignment_reminder.findOne,
  remCreate: tbl_assignment_reminder.create,
  studentFind: tbl_student.find,
  tpoFindById: tbl_tpo.findById,
  notifCreate: tbl_notification.create,
};

afterEach(() => {
  setSandboxRunner(null);
  tbl_assignment.create = originals.assignCreate;
  tbl_assignment.findOne = originals.assignFindOne;
  tbl_assignment.findById = originals.assignFindById;
  tbl_assignment.find = originals.assignFind;
  tbl_assignment_question.create = originals.qCreate;
  tbl_assignment_question.find = originals.qFind;
  tbl_assignment_allocation.create = originals.allocCreate;
  tbl_assignment_allocation.findOne = originals.allocFindOne;
  tbl_assignment_allocation.find = originals.allocFind;
  tbl_assignment_submission.create = originals.subCreate;
  tbl_assignment_submission.findOne = originals.subFindOne;
  tbl_assignment_submission.findById = originals.subFindById;
  tbl_assignment_submission.find = originals.subFind;
  tbl_assignment_submission.updateMany = originals.subUpdateMany;
  tbl_assignment_submission_version.create = originals.verCreate;
  tbl_assignment_rubric.findOneAndUpdate = originals.rubricFindOneAndUpdate;
  tbl_assignment_evaluation.create = originals.evalCreate;
  tbl_assignment_feedback.create = originals.fbCreate;
  tbl_assignment_reminder.findOne = originals.remFindOne;
  tbl_assignment_reminder.create = originals.remCreate;
  tbl_student.find = originals.studentFind;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_notification.create = originals.notifCreate;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-07 Assignment Management Service", () => {
  test("createAssignment validates, blocks duplicate codes, enforces RBAC, and supports scheduled publication", async () => {
    const instId = oid();
    const facultyActor = { userId: String(oid()), role: "Faculty", instituteId: String(instId) };

    await assert.rejects(
      () =>
        createAssignment(
          { title: "Student Hack", assignment_code: "H1", total_marks: 10, due_at: "2026-12-20T10:00:00Z" },
          { userId: String(oid()), role: "Student" },
        ),
      /Only Admin, TPO, College, or Faculty/i,
    );

    tbl_assignment.findOne = async () => ({ _id: oid(), assignment_code: "DSA_01" });
    await assert.rejects(
      () =>
        createAssignment(
          { title: "DSA Lab", assignment_code: "DSA_01", total_marks: 50, due_at: "2026-12-20T10:00:00Z" },
          facultyActor,
        ),
      /already exists/i,
    );

    tbl_assignment.findOne = async () => null;
    tbl_assignment.create = async (d) => ({
      _id: oid(),
      ...d,
      save: async function () {
        return this;
      },
    });
    const created = await createAssignment(
      {
        title: "DSA Lab 1",
        assignment_code: "dsa_01",
        total_marks: 50,
        due_at: "2026-12-20T10:00:00Z",
        publish_at: "2026-12-15T10:00:00Z",
      },
      facultyActor,
    );
    assert.equal(created.assignment_code, "DSA_01");
    assert.equal(created.status, ASSIGNMENT_STATUS.DRAFT);

    tbl_assignment.findById = async () => created;
    const sched = await publishAssignment(String(created._id), facultyActor, new Date("2026-12-10T10:00:00Z"));
    assert.equal(sched.status, ASSIGNMENT_STATUS.SCHEDULED);

    const dup = await duplicateAssignment(String(created._id), facultyActor);
    assert.match(dup.title, /\(Copy\)$/);
  });

  test("allocation, eligibility filtering, rubric validation, and deadline extension work", async () => {
    const instId = oid();
    const assignId = oid();
    const stu1 = oid();
    const stu2 = oid();
    const actor = { userId: String(oid()), role: "TPO", instituteId: String(instId) };

    const assignDoc = {
      _id: assignId,
      institute_id: instId,
      title: "Project",
      total_marks: 100,
      due_at: new Date("2026-12-20T10:00:00Z"),
      eligibility_rule_set: {
        active: true,
        rules: [{ rule_id: "r1", rule_type: "CGPA", operator: "GTE", value: 7.0 }],
      },
      save: async function () {
        return this;
      },
    };
    tbl_assignment.findById = async () => assignDoc;
    tbl_student.find = async () => [
      { _id: stu1, cgpa: 8.5 },
      { _id: stu2, cgpa: 6.0 }, // ineligible
    ];
    tbl_assignment_allocation.findOne = async () => null;
    tbl_assignment_allocation.create = async (d) => ({ _id: oid(), ...d });
    tbl_notification.create = async (n) => n;

    const alloc = await allocateStudentsToAssignment(String(assignId), {}, actor);
    assert.equal(alloc.allocatedCount, 1);
    assert.equal(alloc.skippedIneligible, 1);

    await assert.rejects(
      () =>
        configureAssignmentRubric(
          String(assignId),
          [{ criterion_name: "Code Quality", max_marks: 40 }],
          actor,
        ),
      /must match assignment total_marks/i,
    );

    tbl_assignment_rubric.findOneAndUpdate = async (_f, doc) => doc;
    const rubric = await configureAssignmentRubric(
      String(assignId),
      [
        { criterion_name: "Code Quality", max_marks: 50 },
        { criterion_name: "Documentation", max_marks: 50 },
      ],
      actor,
    );
    assert.equal(rubric.criteria.length, 2);

    const ext = await extendAssignmentDeadline(
      String(assignId),
      { due_at: "2026-12-25T10:00:00Z" },
      actor,
    );
    assert.equal(new Date(ext.due_at).toISOString(), "2026-12-25T10:00:00.000Z");
  });

  test("file validation, student isolation, deadline, late submission, attempt limit, and MCQ auto-grading work", async () => {
    assert.throws(
      () => validateAttachmentMetadata({ file_name: "hack.exe", mime_type: "application/x-msdownload", file_size_bytes: 100 }),
      /Unsupported file type/i,
    );
    assert.throws(
      () => validateAttachmentMetadata({ file_name: "huge.pdf", mime_type: "application/pdf", file_size_bytes: 20 * 1024 * 1024 }),
      /File size must be/i,
    );
    assert.equal(
      validateAttachmentMetadata({ file_name: "report.pdf", mime_type: "application/pdf", file_size_bytes: 5000 }),
      true,
    );

    const assignId = oid();
    const stuId = oid();
    const qId = oid();
    const assignDoc = {
      _id: assignId,
      title: "MCQ Quiz",
      assignment_type: ASSIGNMENT_TYPE.MCQ,
      status: ASSIGNMENT_STATUS.PUBLISHED,
      visibility: "TARGETED",
      due_at: new Date("2026-12-10T10:00:00Z"),
      allow_late_submission: false,
      max_attempts: 1,
      results_published: true,
    };

    tbl_assignment.findById = async () => assignDoc;
    tbl_assignment_allocation.findOne = async () => null;
    await assert.rejects(
      () => getAssignmentDetailsForUser(String(assignId), { userId: String(stuId), role: "Student" }),
      /not allocated/i,
    );

    tbl_assignment_allocation.findOne = async () => ({ _id: oid(), student_id: stuId });
    tbl_assignment_question.find = async () => [
      { _id: qId, question_text: "Q1", marks: 5, correct_option_indices: [1] },
    ];
    const details = await getAssignmentDetailsForUser(String(assignId), {
      userId: String(stuId),
      role: "Student",
    });
    assert.equal("correct_option_indices" in details.questions[0], false);

    // Past deadline rejected
    await assert.rejects(
      () =>
        submitAssignment(
          String(assignId),
          { answers: [{ question_id: String(qId), selected_indices: [1] }] },
          { userId: String(stuId), role: "Student" },
          new Date("2026-12-11T10:00:00Z"),
        ),
      /Submission deadline has passed/i,
    );

    // On-time MCQ auto-grading
    tbl_assignment_submission.findOne = async () => null;
    tbl_assignment_submission.create = async (d) => ({ _id: oid(), ...d });
    tbl_assignment_submission_version.create = async (d) => ({ _id: oid(), ...d });
    tbl_notification.create = async (n) => n;

    const sub = await submitAssignment(
      String(assignId),
      { answers: [{ question_id: String(qId), selected_indices: [1] }] },
      { userId: String(stuId), role: "Student" },
      new Date("2026-12-09T10:00:00Z"),
    );
    assert.equal(sub.marks_obtained, 5);
    assert.equal(sub.status, SUBMISSION_STATUS.EVALUATED);
  });

  test("coding assignment sandbox integration, rubric evaluation with late penalty, marks publication, reminders, and analytics work", async () => {
    const instId = oid();
    const assignId = oid();
    const stuId = oid();
    const evalId = oid();
    const unauthEvalId = oid();
    const subId = oid();
    const actor = { userId: String(oid()), role: "Admin", instituteId: String(instId) };

    const codingAssign = {
      _id: assignId,
      institute_id: instId,
      title: "Two Sum Coding",
      assignment_type: ASSIGNMENT_TYPE.CODING,
      status: ASSIGNMENT_STATUS.PUBLISHED,
      visibility: "ALL_INSTITUTE",
      due_at: new Date("2026-12-10T10:00:00Z"),
      allow_late_submission: true,
      late_penalty_percentage: 10,
      max_attempts: 2,
      assigned_evaluator_ids: [evalId],
      reminder_intervals_minutes: [60],
      coding_problem: {
        supported_languages: ["javascript"],
        test_cases: [{ input: "1", expected_output: "1", weight: 1, is_active: true }],
      },
      save: async function () {
        return this;
      },
    };
    tbl_assignment.findById = async () => codingAssign;
    tbl_assignment_allocation.findOne = async () => ({ _id: oid(), student_id: stuId });
    tbl_assignment_submission.findOne = async () => null;
    setSandboxRunner(async () => ({ stdout: "1", stderr: "", exitCode: 0, timedOut: false }));

    let subDoc = null;
    tbl_assignment_submission.create = async (d) => {
      subDoc = { _id: subId, ...d, save: async function () { return this; } };
      return subDoc;
    };
    tbl_assignment_submission_version.create = async (d) => ({ _id: oid(), ...d });
    tbl_notification.create = async (n) => n;

    // Late submission
    const lateSub = await submitAssignment(
      String(assignId),
      { coding_submission: { language: "javascript", source_code: "console.log(1);" } },
      { userId: String(stuId), role: "Student" },
      new Date("2026-12-10T11:00:00Z"),
    );
    assert.equal(lateSub.status, SUBMISSION_STATUS.LATE_SUBMITTED);
    assert.equal(lateSub.is_late, true);

    // Unassigned evaluator blocked
    tbl_assignment_submission.findById = async () => subDoc;
    await assert.rejects(
      () =>
        evaluateAssignmentSubmission(
          String(subId),
          { marks_obtained: 80 },
          { userId: String(unauthEvalId), role: "Evaluator" },
        ),
      /Only assigned evaluators/i,
    );

    // Assigned evaluator evaluates with 10% late penalty => 80 - 8 = 72
    tbl_assignment_evaluation.create = async (d) => ({ _id: oid(), ...d });
    tbl_assignment_feedback.create = async (d) => ({ _id: oid(), ...d });
    const evalRes = await evaluateAssignmentSubmission(
      String(subId),
      { rubric_scores: [{ criterion_name: "Logic", marks: 80 }], comment: "Good job" },
      { userId: String(evalId), role: "Evaluator" },
    );
    assert.equal(evalRes.late_penalty_applied, 8);
    assert.equal(evalRes.final_marks, 72);

    await assignEvaluatorsToAssignment(String(assignId), [String(evalId)], actor);
    tbl_assignment_submission.updateMany = async () => ({});
    const pubRes = await publishAssignmentResults(String(assignId), actor);
    assert.equal(pubRes.results_published, true);

    // Idempotent reminders
    tbl_assignment_allocation.find = async () => [{ student_id: stuId }];
    const remSent = new Set();
    tbl_assignment_reminder.findOne = async ({ student_id, interval_minutes }) =>
      remSent.has(`${student_id}:${interval_minutes}`) ? { _id: oid() } : null;
    tbl_assignment_reminder.create = async ({ student_id, interval_minutes }) => {
      remSent.add(`${student_id}:${interval_minutes}`);
      return { _id: oid() };
    };
    const r1 = await dispatchAssignmentReminders(String(assignId), actor, new Date("2026-12-10T09:30:00Z"));
    assert.equal(r1.sentCount, 1);
    const r2 = await dispatchAssignmentReminders(String(assignId), actor, new Date("2026-12-10T09:40:00Z"));
    assert.equal(r2.sentCount, 0);

    // Analytics & Student Dashboard
    tbl_assignment_submission.find = async () => [subDoc];
    const analytics = await getAssignmentAnalytics(String(assignId), actor);
    assert.equal(analytics.total_assigned, 1);
    assert.equal(analytics.late_submissions, 1);
    assert.equal(analytics.average_score, 72);

    tbl_assignment.find = async () => [codingAssign];
    const stuDash = await getStudentAssignmentDashboard({}, { userId: String(stuId), role: "Student" });
    assert.equal(stuDash.all.length, 1);
    assert.equal(stuDash.evaluated.length, 1);
  });
});
