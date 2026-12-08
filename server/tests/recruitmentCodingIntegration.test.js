import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_application_status_history from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
} from "../src/modules/codingProblem/codingProblem.model.js";
import {
  assignCandidatesToCodingRound,
  assignLibraryProblemsToCodingRound,
  exportCodingRoundReport,
  finalizeCodingAttempt,
  getEligibleCandidatesForCodingRound,
  listCodingRoundCandidates,
  overrideCandidateCodingOutcome,
  recalculateCodingRoundResults,
  removeCandidateFromCodingRound,
  startCodingAttempt,
} from "../src/modules/exam/coding.service.js";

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

describe("S11-12 Recruitment Coding Assessment Integration", () => {
  const instId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const tpoId = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const studentB = new mongoose.Types.ObjectId();
  const libProbId = new mongoose.Types.ObjectId();

  it("imports published library problems into recruitment coding round and locks edits after round opens", async () => {
    const examDoc = {
      _id: examId,
      title: "SDE Coding Round",
      institute_id: instId,
      placement_drive_id: driveId,
      lifecycle_status: "CONFIGURED",
      allowed_languages: ["python", "cpp"],
      problems: [],
      assigned_candidate_ids: [],
      passing_marks: 0,
      exam_version: 1,
      save: async () => {},
    };

    const libProb = {
      _id: libProbId,
      title: "Merge Intervals",
      statement: "Merge overlapping intervals",
      difficulty: "Medium",
      max_score: 50,
      current_version: 2,
      supported_languages: ["python"],
      status: "PUBLISHED",
    };

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_exam, "findById", () => makeChain(examDoc)],
        [tbl_coding_problem, "find", () => makeChain([libProb])],
        [
          tbl_coding_problem_test_case,
          "find",
          () =>
            makeChain([
              { input: "[[1,3],[2,6]]", expected_output: "[[1,6]]", type: "SAMPLE", weight: 1 },
            ]),
        ],
      ],
      async () => {
        const updated = await assignLibraryProblemsToCodingRound(
          examId,
          { problem_ids: [libProbId] },
          { userId: tpoId, role: "TPO", instituteId: instId }
        );
        assert.equal(updated.problems.length, 1);
        assert.equal(String(updated.problems[0].source_library_problem_id), String(libProbId));
        assert.equal(updated.total_marks, 50);

        examDoc.lifecycle_status = "OPEN";
        await assert.rejects(
          () =>
            assignLibraryProblemsToCodingRound(
              examId,
              { problem_ids: [libProbId] },
              { userId: tpoId, role: "TPO", instituteId: instId }
            ),
          (err) => err.statusCode === 409
        );
      }
    );
  });

  it("assigns eligible drive candidates, blocks unassigned students from starting, and supports removal before start", async () => {
    const examDoc = {
      _id: examId,
      title: "SDE Coding Round",
      institute_id: instId,
      placement_drive_id: driveId,
      lifecycle_status: "CONFIGURED",
      assigned_candidate_ids: [],
      save: async () => {},
    };

    const driveDoc = {
      _id: driveId,
      institute_id: instId,
      registrations: [
        { student_id: studentA, outcome: "PENDING" },
        { student_id: studentB, outcome: "REJECTED" },
      ],
    };

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_exam, "findById", () => makeChain(examDoc)],
        [
          tbl_student,
          "find",
          () => makeChain([{ _id: studentA, institute_id: instId }, { _id: studentB, institute_id: instId }]),
        ],
        [PlacementDrive, "findById", () => makeChain(driveDoc)],
        [PlacementDrive, "findOne", () => makeChain(driveDoc)],
        [tbl_paper, "findOne", () => makeChain(null)],
      ],
      async () => {
        // Rejects already-rejected candidate
        await assert.rejects(
          () =>
            assignCandidatesToCodingRound(
              examId,
              { student_ids: [studentB] },
              { userId: tpoId, role: "TPO", instituteId: instId }
            ),
          (err) => err.statusCode === 400
        );

        const assigned = await assignCandidatesToCodingRound(
          examId,
          { student_ids: [studentA] },
          { userId: tpoId, role: "TPO", instituteId: instId }
        );
        assert.equal(assigned.newly_assigned_count, 1);

        // Unassigned studentB cannot start attempt when assigned_candidate_ids is populated
        examDoc.lifecycle_status = "OPEN";
        await assert.rejects(
          () => startCodingAttempt(examId, {}, { userId: studentB, role: "Student", instituteId: instId }),
          (err) => err.statusCode === 401 || err.statusCode === 403
        );

        // Remove works when CONFIGURED
        examDoc.lifecycle_status = "CONFIGURED";
        const removed = await removeCandidateFromCodingRound(
          examId,
          studentA,
          { userId: tpoId, role: "TPO", instituteId: instId }
        );
        assert.equal(removed.total_assigned_count, 0);
      }
    );
  });

  it("recalculates results, records manual override audit, and exports sanitized CSV report", async () => {
    const examDoc = {
      _id: examId,
      title: "SDE Coding Round",
      institute_id: instId,
      placement_drive_id: driveId,
      total_marks: 100,
      passing_percentage: 50,
      assigned_candidate_ids: [studentA],
    };

    const attemptDoc = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: String(examId),
      student_id: studentA,
      status: "submitted",
      evaluation_status: "evaluated",
      coding_submissions: [
        { problem_id: String(libProbId), score: 30 },
        { problem_id: String(libProbId), score: 80 },
      ],
      save: async () => {},
    };

    let driveUpdated = false;
    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_exam, "findById", () => makeChain(examDoc)],
        [tbl_paper, "find", () => makeChain([attemptDoc])],
        [tbl_paper, "findOne", () => makeChain(attemptDoc)],
        [
          PlacementDrive,
          "updateOne",
          async () => {
            driveUpdated = true;
            return { modifiedCount: 1 };
          },
        ],
      ],
      async () => {
        const recalc = await recalculateCodingRoundResults(examId, {
          userId: tpoId,
          role: "TPO",
          instituteId: instId,
        });
        assert.equal(recalc.recalculated_attempts, 1);
        assert.equal(attemptDoc.score, 80);
        assert.equal(attemptDoc.passed, true);

        const ov = await overrideCandidateCodingOutcome(
          examId,
          studentA,
          { outcome: "SHORTLISTED", reason: "Strong edge-case handling" },
          { userId: tpoId, role: "TPO", instituteId: instId }
        );
        assert.equal(ov.outcome, "SHORTLISTED");
        assert.equal(driveUpdated, true);

        const candRes = await listCodingRoundCandidates(examId, {
          userId: tpoId,
          role: "TPO",
          instituteId: instId,
        });
        assert.equal(candRes.candidates.length, 1);

        const csvRes = await exportCodingRoundReport(
          examId,
          { format: "csv" },
          { userId: tpoId, role: "TPO", instituteId: instId }
        );
        assert.equal(csvRes.format, "csv");
        assert.ok(csvRes.csv.includes("QUALIFIED"));
        assert.ok(!csvRes.csv.includes("expected_output"));
      }
    );
  });

  it("enforces strict eligibility on empty registrations, handles pending/infra errors in recalc, and preserves real previous_status & sync failure state", async () => {
    const emptyDriveExam = {
      _id: examId,
      title: "Strict Round",
      institute_id: instId,
      placement_drive_id: driveId,
      job_id: new mongoose.Types.ObjectId(),
      total_marks: 100,
      passing_percentage: 50,
      assigned_candidate_ids: [],
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_exam, "findById", () => makeChain(emptyDriveExam)],
        [tbl_student, "find", () => makeChain([{ _id: studentA, institute_id: instId }])],
        [PlacementDrive, "findById", () => makeChain({ _id: driveId, registrations: [] })],
      ],
      async () => {
        // Must NOT skip validation when drive.registrations is empty
        await assert.rejects(
          () =>
            assignCandidatesToCodingRound(
              examId,
              { student_ids: [studentA] },
              { userId: tpoId, role: "TPO", instituteId: instId }
            ),
          (err) => err.statusCode === 400
        );
      }
    );

    // Pending and infrastructure_error attempts must not be marked evaluated or passed=false
    const pendingAttempt = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: String(examId),
      student_id: studentA,
      coding_submissions: [{ problem_id: String(libProbId), evaluation_status: "PENDING", score: 0 }],
      save: async () => {},
    };
    const infraAttempt = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: String(examId),
      student_id: studentB,
      coding_submissions: [{ problem_id: String(libProbId), evaluation_status: "EVALUATION_FAILED", score: 0 }],
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_exam, "findById", () => makeChain(emptyDriveExam)],
        [tbl_paper, "find", () => makeChain([pendingAttempt, infraAttempt])],
      ],
      async () => {
        const recalc = await recalculateCodingRoundResults(examId, {
          userId: tpoId,
          role: "TPO",
          instituteId: instId,
        });
        assert.equal(recalc.pending_evaluation_attempts, 1);
        assert.equal(recalc.infrastructure_error_attempts, 1);
        assert.equal(pendingAttempt.evaluation_status, "pending_evaluation");
        assert.equal(infraAttempt.evaluation_status, "infrastructure_error");
        assert.equal(infraAttempt.passed, null);
      }
    );

    // Finalize uses real previous_status and records SYNC_FAILED on error instead of silent swallow
    const appId = new mongoose.Types.ObjectId();
    const finAttempt = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: String(examId),
      student_id: studentA,
      application_id: appId,
      status: "in_progress",
      coding_submissions: [{ problem_id: String(libProbId), verdict: "ACCEPTED", score: 100 }],
      proctoring: {},
      save: async () => {},
    };
    const finExam = {
      _id: examId,
      title: "Final Round",
      institute_id: instId,
      placement_drive_id: driveId,
      stage_id: new mongoose.Types.ObjectId(),
      passing_marks: 40,
      passing_percentage: 40,
      problems: [{ _id: libProbId, marks: 100, is_active: true }],
    };

    let recordedPrevStatus = null;
    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_paper, "findById", () => makeChain(finAttempt)],
        [tbl_exam, "findById", () => makeChain(finExam)],
        [tbl_application, "findById", () => makeChain({ _id: appId, application_status: "Shortlisted" })],
        [tbl_application, "findByIdAndUpdate", async () => ({ _id: appId })],
        [
          tbl_application_status_history,
          "create",
          async (doc) => {
            recordedPrevStatus = doc.previous_status;
            return doc;
          },
        ],
        [
          PlacementDrive,
          "findById",
          () => {
            throw new Error("DB transient sync failure");
          },
        ],
      ],
      async () => {
        await finalizeCodingAttempt(finAttempt._id, {}, { userId: studentA, role: "Student" });
        assert.equal(recordedPrevStatus, "Shortlisted");
        assert.equal(finAttempt.proctoring.reconciliation_status, "SYNC_FAILED");
      }
    );
  });
});
