import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_evaluator_assignment from "../src/modules/interview/evaluatorAssignment.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import User from "../src/modules/auth/user.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  assignEvaluator,
  authorizeAssignedEvaluatorAccess,
  autoAssignEvaluators,
  bulkAssignEvaluators,
  getEvaluatorAssignmentsForActor,
  getManagerAssignmentDashboard,
  reassignEvaluator,
  respondToEvaluatorAssignment,
} from "../src/modules/interview/evaluatorAssignment.service.js";
import { EVALUATOR_ASSIGNMENT_STATUS, EVALUATOR_ASSIGNMENT_STRATEGY } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, UnauthorizedError } from "../src/errors/customErrors.js";

const origExamFindById = tbl_exam.findById;
const origUserFindById = User.findById;
const origAssignFind = tbl_evaluator_assignment.find;
const origAssignFindOne = tbl_evaluator_assignment.findOne;
const origAssignFindById = tbl_evaluator_assignment.findById;
const origAssignCreate = tbl_evaluator_assignment.create;
const origAssignInsertMany = tbl_evaluator_assignment.insertMany;
const origAssignCountDocuments = tbl_evaluator_assignment.countDocuments;
const origInterviewUpdateOne = tbl_interview.updateOne;
const origDriveFindById = PlacementDrive.findById;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_exam.findById = origExamFindById;
  User.findById = origUserFindById;
  tbl_evaluator_assignment.find = origAssignFind;
  tbl_evaluator_assignment.findOne = origAssignFindOne;
  tbl_evaluator_assignment.findById = origAssignFindById;
  tbl_evaluator_assignment.create = origAssignCreate;
  tbl_evaluator_assignment.insertMany = origAssignInsertMany;
  tbl_evaluator_assignment.countDocuments = origAssignCountDocuments;
  tbl_interview.updateOne = origInterviewUpdateOne;
  PlacementDrive.findById = origDriveFindById;
  tbl_audit_log.create = origAuditCreate;
});

function chainLean(value) {
  return {
    select() {
      return this;
    },
    populate() {
      return this;
    },
    sort() {
      return this;
    },
    lean: async () => value,
  };
}

describe("S7-08 Evaluator Assignment — Eligibility, Bulk/Auto-Assign, Reassignment, Workload & IDOR", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const eval1Id = new mongoose.Types.ObjectId();
  const eval2Id = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const eval1Actor = { userId: String(eval1Id), role: "Recruiter", instituteId: String(instA) };
  const eval2Actor = { userId: String(eval2Id), role: "Recruiter", instituteId: String(instA) };
  const studentActor = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  function makeExam() {
    return {
      _id: examId,
      institute_id: instA,
      placement_drive_id: driveId,
      assessment_kind: "HR_INTERVIEW",
      title: "HR Round",
      timeLimit: 30,
    };
  }

  it("enforces evaluator eligibility, self-evaluation COI, capacity, and cross-institute blocks", async () => {
    tbl_exam.findById = () => chainLean(makeExam());

    // Student role cannot be assigned as evaluator
    User.findById = () => chainLean({ _id: stuA, role: "Student", institute_id: instA, is_active: true });
    await assert.rejects(
      () => assignEvaluator(String(examId), { evaluator_id: String(stuA), student_id: String(stuB) }, tpoActor),
      UnauthorizedError,
    );

    // Cross-institute evaluator rejected
    User.findById = () => chainLean({ _id: eval1Id, role: "Recruiter", institute_id: instB, is_active: true });
    await assert.rejects(
      () => assignEvaluator(String(examId), { evaluator_id: String(eval1Id), student_id: String(stuA) }, tpoActor),
      UnauthorizedError,
    );

    // Self-evaluation conflict of interest rejected
    User.findById = () => chainLean({ _id: eval1Id, role: "Recruiter", institute_id: instA, is_active: true });
    await assert.rejects(
      () => assignEvaluator(String(examId), { evaluator_id: String(eval1Id), student_id: String(eval1Id) }, tpoActor),
      BadRequestError,
    );

    // Capacity exceeded rejected without override
    tbl_evaluator_assignment.find = () => chainLean([{ exam_id: new mongoose.Types.ObjectId(), target_key: "OTHER" }]);
    await assert.rejects(
      () => assignEvaluator(String(examId), { evaluator_id: String(eval1Id), student_id: String(stuA), max_capacity: 1 }, tpoActor),
      BadRequestError,
    );
  });

  it("supports bulk assignment (skipping duplicates) and deterministic round-robin auto-assignment", async () => {
    tbl_exam.findById = () => chainLean(makeExam());
    User.findById = (id) =>
      chainLean({
        _id: id,
        role: "Recruiter",
        institute_id: instA,
        is_active: true,
      });
    tbl_evaluator_assignment.find = () => chainLean([{ target_key: `STUDENT:${stuA}` }]);
    tbl_evaluator_assignment.insertMany = async (docs) => docs;
    tbl_evaluator_assignment.countDocuments = async () => 0;
    tbl_audit_log.create = async () => {};

    const bulkRes = await bulkAssignEvaluators(
      String(examId),
      {
        evaluator_id: String(eval1Id),
        targets: [{ student_id: String(stuA) }, { student_id: String(stuB) }],
      },
      tpoActor,
    );
    assert.equal(bulkRes.assigned_count, 1);
    assert.equal(bulkRes.skipped_count, 1);

    const autoRes = await autoAssignEvaluators(
      String(examId),
      {
        evaluator_ids: [String(eval1Id), String(eval2Id)],
        targets: [{ student_id: String(stuA) }, { student_id: String(stuB) }],
        strategy: EVALUATOR_ASSIGNMENT_STRATEGY.ROUND_ROBIN,
      },
      tpoActor,
    );
    assert.equal(autoRes.assigned_count, 2);
    assert.equal(String(autoRes.assigned[0].evaluator_id), String(eval1Id));
    assert.equal(String(autoRes.assigned[1].evaluator_id), String(eval2Id));
  });

  it("preserves assignment history across decline & reassignment and blocks IDOR access", async () => {
    tbl_exam.findById = () => chainLean(makeExam());
    User.findById = (id) => chainLean({ _id: id, role: "Recruiter", institute_id: instA, is_active: true });
    tbl_interview.updateOne = async () => ({ modifiedCount: 1 });
    tbl_audit_log.create = async () => {};

    const oldAssignId = new mongoose.Types.ObjectId();
    const newAssignId = new mongoose.Types.ObjectId();
    const oldAssignment = {
      _id: oldAssignId,
      institute_id: instA,
      exam_id: examId,
      session_id: sessionId,
      student_id: stuA,
      evaluator_id: eval1Id,
      assignment_scope: "INTERVIEW_SESSION",
      assignment_status: EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
      target_key: `SESSION:${sessionId}`,
      save: async function save() {
        return this;
      },
    };
    const newAssignment = {
      _id: newAssignId,
      institute_id: instA,
      exam_id: examId,
      session_id: sessionId,
      student_id: stuA,
      evaluator_id: eval2Id,
      assignment_status: EVALUATOR_ASSIGNMENT_STATUS.ASSIGNED,
      target_key: `SESSION:${sessionId}`,
      reassigned_from_id: oldAssignId,
      save: async function save() {
        return this;
      },
    };

    tbl_evaluator_assignment.findById = async (id) =>
      String(id) === String(oldAssignId) ? oldAssignment : newAssignment;
    tbl_evaluator_assignment.create = async (doc) => Object.assign(newAssignment, doc);

    // IDOR: eval2 cannot respond to eval1's assignment; student blocked from evaluator dashboard
    await assert.rejects(
      () => respondToEvaluatorAssignment(String(oldAssignId), { action: "decline" }, eval2Actor),
      UnauthorizedError,
    );
    await assert.rejects(
      () => getEvaluatorAssignmentsForActor(studentActor),
      UnauthorizedError,
    );

    // eval1 declines -> preserves decline reason
    await respondToEvaluatorAssignment(String(oldAssignId), { action: "decline", reason: "Schedule conflict" }, eval1Actor);
    assert.equal(oldAssignment.assignment_status, EVALUATOR_ASSIGNMENT_STATUS.DECLINED);

    // TPO reassigns to eval2 -> oldAssignment kept as REASSIGNED with link to newAssignment
    const reassigned = await reassignEvaluator(String(oldAssignId), { new_evaluator_id: String(eval2Id) }, tpoActor);
    assert.equal(oldAssignment.assignment_status, EVALUATOR_ASSIGNMENT_STATUS.REASSIGNED);
    assert.equal(String(oldAssignment.reassigned_to_id), String(newAssignId));
    assert.equal(String(reassigned.new_assignment.reassigned_from_id), String(oldAssignId));

    // eval2 accepts
    await respondToEvaluatorAssignment(String(newAssignId), { action: "accept" }, eval2Actor);
    assert.equal(newAssignment.assignment_status, EVALUATOR_ASSIGNMENT_STATUS.ACCEPTED);

    // Evaluation access control: eval1 blocked, eval2 allowed
    tbl_evaluator_assignment.findOne = ({ evaluator_id }) =>
      chainLean(String(evaluator_id) === String(eval2Id) ? newAssignment : null);
    await assert.rejects(
      () => authorizeAssignedEvaluatorAccess({ examId: String(examId), targetKey: `SESSION:${sessionId}`, actor: eval1Actor }),
      UnauthorizedError,
    );
    const allowed = await authorizeAssignedEvaluatorAccess({
      examId: String(examId),
      targetKey: `SESSION:${sessionId}`,
      actor: eval2Actor,
    });
    assert.equal(String(allowed.evaluator_id), String(eval2Id));

    // Manager dashboard detects unassigned candidates
    tbl_evaluator_assignment.find = () => chainLean([newAssignment]);
    PlacementDrive.findById = () =>
      chainLean({
        registrations: [
          { student_id: stuA, status: "REGISTERED" },
          { student_id: stuB, status: "REGISTERED" },
        ],
      });
    const mgrDash = await getManagerAssignmentDashboard(String(examId), tpoActor);
    assert.equal(mgrDash.unassigned_candidates.length, 1);
    assert.equal(mgrDash.unassigned_candidates[0].student_id, String(stuB));
  });
});
