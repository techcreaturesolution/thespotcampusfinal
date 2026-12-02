import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_application_status_history from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import { setSandboxRunner, validateCodingLanguage } from "../src/modules/exam/codeExecution.service.js";
import {
  addCodingProblem,
  addProblemTestCase,
  createOrConfigureCodingRound,
  finalizeCodingAttempt,
  getCodingDashboardStats,
  getStudentCodingOverview,
  runSampleTests,
  saveCodingDraft,
  startCodingAttempt,
  submitCodingSolution,
  transitionCodingLifecycle,
} from "../src/modules/exam/coding.service.js";
import { APTITUDE_LIFECYCLE_STATUS, CODING_VERDICTS } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, UnauthorizedError } from "../src/errors/customErrors.js";

const origExamCreate = tbl_exam.create;
const origExamFindById = tbl_exam.findById;
const origPaperCreate = tbl_paper.create;
const origPaperFind = tbl_paper.find;
const origPaperFindById = tbl_paper.findById;
const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindById = PlacementDrive.findById;
const origDriveUpdateOne = PlacementDrive.updateOne;
const origAppFindById = tbl_application.findById;
const origAppFindByIdAndUpdate = tbl_application.findByIdAndUpdate;
const origHistoryCreate = tbl_application_status_history.create;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  setSandboxRunner(null);
  tbl_exam.create = origExamCreate;
  tbl_exam.findById = origExamFindById;
  tbl_paper.create = origPaperCreate;
  tbl_paper.find = origPaperFind;
  tbl_paper.findById = origPaperFindById;
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.findById = origDriveFindById;
  PlacementDrive.updateOne = origDriveUpdateOne;
  tbl_application.findById = origAppFindById;
  tbl_application.findByIdAndUpdate = origAppFindByIdAndUpdate;
  tbl_application_status_history.create = origHistoryCreate;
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

describe("S7-04 Coding Round Integration — Sandbox Isolation, Hidden Test Protection, Limits & E2E", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const stageCodingId = new mongoose.Types.ObjectId();
  const stageInterviewId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const appId = new mongoose.Types.ObjectId();
  const probId = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const otherInstTpo = { userId: String(tpoUser), role: "TPO", instituteId: String(instB) };
  const studentActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };
  const studentActorB = { userId: String(stuB), role: "Student", instituteId: String(instA) };

  function makeCodingExam(overrides = {}) {
    return {
      _id: examId,
      institute_id: instA,
      placement_drive_id: driveId,
      stage_id: stageCodingId,
      assessment_kind: "CODING",
      title: "DSA Coding Round",
      subject: "Coding",
      timeLimit: 60,
      noOfQuestion: 1,
      total_marks: 20,
      passing_marks: 10,
      passing_percentage: 50,
      max_attempts: 1,
      submission_limit_per_problem: 2,
      global_submission_limit: 5,
      allowed_languages: ["python", "javascript"],
      lifecycle_status: APTITUDE_LIFECYCLE_STATUS.OPEN,
      window_start_at: new Date(Date.now() - 60000),
      window_end_at: new Date(Date.now() + 3600000),
      problems: [
        {
          _id: probId,
          title: "Sum Two Numbers",
          statement: "Read a and b, print a + b",
          marks: 20,
          time_limit_ms: 2000,
          memory_limit_kb: 262144,
          supported_languages: ["python", "javascript"],
          order: 1,
          is_active: true,
          test_cases: [
            { _id: new mongoose.Types.ObjectId(), input: "2 3", expected_output: "5", is_sample: true, weight: 1, is_active: true },
            { _id: new mongoose.Types.ObjectId(), input: "100 200", expected_output: "300", is_sample: false, weight: 3, is_active: true },
          ],
        },
      ],
      save: async function save() {
        return this;
      },
      ...overrides,
    };
  }

  it("validates allowed programming languages and fails closed when sandbox runner is unconfigured", async () => {
    assert.throws(() => validateCodingLanguage("ruby"), BadRequestError);
    assert.throws(() => validateCodingLanguage("cpp", ["python", "javascript"]), BadRequestError);

    const exam = makeCodingExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_paper.findById = () =>
      chainLean({
        _id: new mongoose.Types.ObjectId(),
        exam_id: String(examId),
        student_id: stuA,
        status: "in_progress",
        expires_at: new Date(Date.now() + 600000),
      });

    await assert.rejects(
      () =>
        runSampleTests(
          String(new mongoose.Types.ObjectId()),
          { problem_id: String(probId), language: "python", source_code: "print(5)" },
          studentActorA,
        ),
      BadRequestError,
    );
  });

  it("never exposes hidden test cases to students and blocks cross-institute / cross-student IDOR", async () => {
    const exam = makeCodingExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_application.findById = () =>
      chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });
    tbl_paper.find = () => chainLean([]);

    const overview = await getStudentCodingOverview(String(examId), { applicationId: String(appId) }, studentActorA);
    assert.equal(overview.exam.problems.length, 1);
    assert.equal(overview.exam.problems[0].sample_test_cases.length, 1);
    assert.equal(overview.exam.problems[0].sample_test_cases[0].input, "2 3");
    assert.equal(overview.exam.problems[0].test_cases, undefined); // Hidden test cases stripped!

    await assert.rejects(
      () => getStudentCodingOverview(String(examId), { applicationId: String(appId) }, studentActorB),
      UnauthorizedError,
    );

    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA });
    await assert.rejects(
      () =>
        createOrConfigureCodingRound(
          { title: "Cross-Tenant", placement_drive_id: String(driveId) },
          otherInstTpo,
        ),
      UnauthorizedError,
    );
  });

  it("enforces submission limits, isolated sandbox contract, partial scoring, and dynamic S7-01 stage progression", async () => {
    const exam = makeCodingExam({ problems: [], noOfQuestion: 0, total_marks: 0, lifecycle_status: APTITUDE_LIFECYCLE_STATUS.CONFIGURED });
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA });
    PlacementDrive.findById = () =>
      chainLean({
        recruitment_stages: [
          { stage_id: stageCodingId, name: "Coding Round", order: 1, active: true },
          { stage_id: stageInterviewId, name: "Tech Interview", order: 2, active: true },
        ],
      });
    let driveSet = null;
    PlacementDrive.updateOne = async (_f, u) => {
      driveSet = u.$set;
      return { modifiedCount: 1 };
    };
    tbl_audit_log.create = async () => {};
    tbl_exam.create = async (doc) => ({ ...exam, ...doc, _id: examId, save: exam.save });

    await createOrConfigureCodingRound(
      {
        title: "DSA Coding Round",
        placement_drive_id: String(driveId),
        stage_id: String(stageCodingId),
        submission_limit_per_problem: 2,
        allowed_languages: ["python"],
      },
      tpoActor,
    );

    tbl_exam.findById = () => {
      const p = Promise.resolve(exam);
      p.lean = async () => exam;
      return p;
    };

    await addCodingProblem(
      String(examId),
      {
        title: "Sum Two Numbers",
        statement: "Print sum",
        marks: 20,
        test_cases: [{ input: "2 3", expected_output: "5", is_sample: true, weight: 1 }],
      },
      tpoActor,
    );
    const addedProbId = String(exam.problems[0]._id);
    await addProblemTestCase(String(examId), addedProbId, { input: "10 20", expected_output: "30", is_sample: false, weight: 3 }, tpoActor);
    await transitionCodingLifecycle(String(examId), { action: "open" }, tpoActor);

    tbl_application.findById = () =>
      chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });
    tbl_application.findByIdAndUpdate = async () => ({ _id: appId });
    tbl_application_status_history.create = async () => {};
    tbl_paper.find = () => chainLean([]);

    const attemptDoc = {
      _id: new mongoose.Types.ObjectId(),
      exam_id: String(examId),
      student_id: stuA,
      application_id: appId,
      status: "in_progress",
      expires_at: new Date(Date.now() + 1800000),
      code_drafts: [],
      coding_submissions: [],
      save: async function save() {
        return this;
      },
    };
    tbl_paper.create = async (doc) => Object.assign(attemptDoc, doc);
    tbl_paper.findById = () => {
      const p = Promise.resolve(attemptDoc);
      p.lean = async () => attemptDoc;
      return p;
    };

    const started = await startCodingAttempt(String(examId), { applicationId: String(appId) }, studentActorA);
    assert.equal(started.problems.length, 1);

    // Draft save does not count toward submission limit
    await saveCodingDraft(String(attemptDoc._id), { problem_id: addedProbId, language: "python", source_code: "print(5)" }, studentActorA);
    assert.equal(attemptDoc.coding_submissions.length, 0);

    // Register isolated sandbox mock verifying no secrets/hidden metadata leaked into payload
    setSandboxRunner(async (payload) => {
      assert.equal(payload.env, undefined);
      assert.equal(payload.language, "python");
      if (!payload.source_code.includes("a+b")) return { stdout: "0\n", runtime_ms: 10, memory_kb: 1024 };
      if (payload.stdin === "2 3") return { stdout: "5\n", runtime_ms: 12, memory_kb: 1024 };
      return { stdout: "30\n", runtime_ms: 15, memory_kb: 1024 };
    });

    const sub1 = await submitCodingSolution(
      String(attemptDoc._id),
      { problem_id: addedProbId, language: "python", source_code: "a,b=map(int,input().split());print(a+b)" },
      studentActorA,
    );
    assert.equal(sub1.verdict, CODING_VERDICTS.ACCEPTED);
    assert.equal(sub1.score, 20);
    assert.equal(sub1.passed_test_cases, 2);

    // Second submission succeeds; third exceeds per-problem limit (2)
    await submitCodingSolution(String(attemptDoc._id), { problem_id: addedProbId, language: "python", source_code: "print(0)" }, studentActorA);
    await assert.rejects(
      () => submitCodingSolution(String(attemptDoc._id), { problem_id: addedProbId, language: "python", source_code: "print(0)" }, studentActorA),
      BadRequestError,
    );

    const finalized = await finalizeCodingAttempt(String(attemptDoc._id), {}, studentActorA);
    assert.equal(finalized.status, "evaluated");
    assert.equal(attemptDoc.final_score, 20);
    assert.equal(attemptDoc.passed, true);
    assert.equal(String(driveSet["registrations.$.current_stage_id"]), String(stageInterviewId));

    // Cannot submit or finalize again after finalization
    await assert.rejects(
      () => finalizeCodingAttempt(String(attemptDoc._id), {}, studentActorA),
      ConflictError,
    );

    tbl_paper.find = () => chainLean([attemptDoc]);
    const statsRes = await getCodingDashboardStats(String(examId), tpoActor);
    assert.equal(statsRes.stats.passed, 1);
    assert.equal(statsRes.stats.submissionCount, 2);
    assert.equal(statsRes.problemAnalytics[0].acceptanceRate, 50);
  });
});
