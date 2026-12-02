import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_application_status_history from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  createOrConfigureTechnicalInterviewRound,
  getStudentTechnicalInterviewOverview,
  getTechnicalInterviewDashboardStats,
  markInterviewAttendance,
  publishTechnicalInterviewResults,
  rescheduleOrCancelInterviewSession,
  scheduleTechnicalInterviewSession,
  submitTechnicalEvaluation,
} from "../src/modules/interview/technicalInterview.service.js";
import { INTERVIEW_RECOMMENDATION } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, UnauthorizedError } from "../src/errors/customErrors.js";

const origExamCreate = tbl_exam.create;
const origExamFindById = tbl_exam.findById;
const origInterviewCreate = tbl_interview.create;
const origInterviewFind = tbl_interview.find;
const origInterviewFindOne = tbl_interview.findOne;
const origInterviewFindById = tbl_interview.findById;
const origInterviewUpdateMany = tbl_interview.updateMany;
const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindById = PlacementDrive.findById;
const origDriveUpdateOne = PlacementDrive.updateOne;
const origAppFindById = tbl_application.findById;
const origAppFindByIdAndUpdate = tbl_application.findByIdAndUpdate;
const origHistoryCreate = tbl_application_status_history.create;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_exam.create = origExamCreate;
  tbl_exam.findById = origExamFindById;
  tbl_interview.create = origInterviewCreate;
  tbl_interview.find = origInterviewFind;
  tbl_interview.findOne = origInterviewFindOne;
  tbl_interview.findById = origInterviewFindById;
  tbl_interview.updateMany = origInterviewUpdateMany;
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

describe("S7-06 Technical Interview Round — Scheduling Conflicts, Multi-Interviewer, Private Notes & E2E", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const int1User = new mongoose.Types.ObjectId();
  const int2User = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const stageTechId = new mongoose.Types.ObjectId();
  const stageHrId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const appId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  const crit1Id = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const otherInstTpo = { userId: String(tpoUser), role: "TPO", instituteId: String(instB) };
  const int1Actor = { userId: String(int1User), role: "Recruiter", instituteId: String(instA) };
  const int2Actor = { userId: String(int2User), role: "Recruiter", instituteId: String(instA) };
  const studentActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  function makeTechExam(overrides = {}) {
    return {
      _id: examId,
      institute_id: instA,
      placement_drive_id: driveId,
      stage_id: stageTechId,
      assessment_kind: "TECHNICAL_INTERVIEW",
      title: "SDE Technical Interview",
      timeLimit: 45,
      total_marks: 100,
      passing_marks: 50,
      passing_percentage: 50,
      result_visibility: "published_only",
      gd_criteria: [
        { _id: crit1Id, name: "Technical Depth", max_score: 10, weight: 1, is_mandatory: true, scope: "individual", is_active: true },
      ],
      save: async function save() {
        return this;
      },
      ...overrides,
    };
  }

  it("prevents candidate and interviewer scheduling conflicts and cross-institute scheduling", async () => {
    const exam = makeTechExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_application.findById = () =>
      chainLean({ _id: appId, student_id: stuB, placement_drive_id: driveId, application_status: "Applied" });

    const baseTime = new Date(Date.now() + 3600000);
    tbl_interview.find = () =>
      chainLean([
        {
          _id: new mongoose.Types.ObjectId(),
          exam_id: new mongoose.Types.ObjectId(),
          student_id: stuA,
          scheduled_at: baseTime,
          duration_minutes: 60,
          interviewers: [{ user_id: int1User }],
          session_lifecycle: "SCHEDULED",
        },
      ]);

    // Overlapping interviewer conflict (stuB with int1User at same time)
    await assert.rejects(
      () =>
        scheduleTechnicalInterviewSession(
          String(examId),
          {
            student_id: String(stuB),
            application_id: String(appId),
            scheduled_at: new Date(baseTime.getTime() + 15 * 60000),
            duration_minutes: 45,
            interviewers: [{ user_id: String(int1User) }],
          },
          tpoActor,
        ),
      ConflictError,
    );

    // Cross-institute TPO blocked
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA });
    await assert.rejects(
      () => createOrConfigureTechnicalInterviewRound({ title: "Cross", placement_drive_id: String(driveId) }, otherInstTpo),
      UnauthorizedError,
    );
  });

  it("blocks absent candidates from passing, prevents duplicate evaluations, and hides private notes from students", async () => {
    const exam = makeTechExam();
    const session = {
      _id: sessionId,
      institute_id: instA,
      exam_id: examId,
      student_id: stuA,
      application_id: appId,
      scheduled_at: new Date(Date.now() + 3600000),
      duration_minutes: 45,
      interview_format: "online",
      meeting_link: "https://meet.example.com/room-1",
      session_lifecycle: "SCHEDULED",
      attendance_status: "absent",
      interviewers: [{ user_id: int1User, role: "Recruiter", is_primary: true, weight: 1 }],
      evaluations: [],
      save: async function save() {
        return this;
      },
    };
    tbl_exam.findById = () => chainLean(exam);
    tbl_interview.findById = async () => session;
    tbl_interview.findOne = () => chainLean({ ...session, evaluations: [{ private_notes: "SECRET_NOTE" }] });
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA, registrations: [{ student_id: stuA, status: "REGISTERED" }] });

    // Student cannot mark attendance
    await assert.rejects(
      () => markInterviewAttendance(String(sessionId), { attendance_status: "present" }, studentActorA),
      UnauthorizedError,
    );

    // Absent candidate cannot be evaluated
    await assert.rejects(
      () =>
        submitTechnicalEvaluation(
          String(sessionId),
          { criterion_scores: [{ criterion_id: String(crit1Id), score: 8 }], recommendation: INTERVIEW_RECOMMENDATION.HIRE },
          int1Actor,
        ),
      BadRequestError,
    );

    const studentView = await getStudentTechnicalInterviewOverview(String(examId), {}, studentActorA);
    assert.equal(studentView.session.evaluations, undefined);
    assert.equal(studentView.session.result, null);
  });

  it("runs complete E2E Technical Interview with combined multi-interviewer scoring, reschedule, publish & S7-01 stage progression", async () => {
    const exam = makeTechExam();
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA, registrations: [{ student_id: stuA, status: "REGISTERED" }] });
    PlacementDrive.findById = () =>
      chainLean({
        recruitment_stages: [
          { stage_id: stageTechId, name: "Technical Interview", order: 1, active: true },
          { stage_id: stageHrId, name: "HR Round", order: 2, active: true },
        ],
      });
    let driveSet = null;
    PlacementDrive.updateOne = async (_f, u) => {
      driveSet = u.$set;
      return { modifiedCount: 1 };
    };
    tbl_application.findById = () => chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });
    tbl_application.findByIdAndUpdate = async () => ({ _id: appId });
    tbl_application_status_history.create = async () => {};
    tbl_audit_log.create = async () => {};
    tbl_exam.create = async (doc) => Object.assign(exam, doc);
    tbl_exam.findById = () => {
      const p = Promise.resolve(exam);
      p.lean = async () => exam;
      return p;
    };
    tbl_interview.find = () => chainLean([]);

    const sessionDoc = {
      _id: sessionId,
      institute_id: instA,
      placement_drive_id: driveId,
      application_id: appId,
      stage_id: stageTechId,
      exam_id: examId,
      student_id: stuA,
      scheduled_at: new Date(Date.now() + 3600000),
      duration_minutes: 45,
      evaluation_mode: "combined",
      interviewers: [
        { user_id: int1User, weight: 2, is_primary: true },
        { user_id: int2User, weight: 1, is_primary: false },
      ],
      evaluations: [],
      attendance_status: "pending",
      session_lifecycle: "SCHEDULED",
      save: async function save() {
        return this;
      },
    };
    tbl_interview.create = async (doc) => Object.assign(sessionDoc, doc);
    tbl_interview.findById = async () => sessionDoc;

    await createOrConfigureTechnicalInterviewRound(
      { title: "SDE Technical Interview", placement_drive_id: String(driveId), stage_id: String(stageTechId), criteria: exam.gd_criteria },
      tpoActor,
    );
    await scheduleTechnicalInterviewSession(
      String(examId),
      {
        student_id: String(stuA),
        application_id: String(appId),
        scheduled_at: new Date(Date.now() + 3600000),
        evaluation_mode: "combined",
        interviewers: [
          { user_id: String(int1User), weight: 2 },
          { user_id: String(int2User), weight: 1 },
        ],
      },
      tpoActor,
    );

    await rescheduleOrCancelInterviewSession(
      String(sessionId),
      { scheduled_at: new Date(Date.now() + 7200000) },
      tpoActor,
    );
    await markInterviewAttendance(String(sessionId), { attendance_status: "present" }, int1Actor);

    // Interviewer 1 gives 9/10 (90, weight 2), Interviewer 2 gives 6/10 (60, weight 1) -> combined = (180+60)/3 = 80
    await submitTechnicalEvaluation(
      String(sessionId),
      {
        criterion_scores: [{ criterion_id: String(crit1Id), score: 9 }],
        private_notes: "Strong DSA",
        recommendation: INTERVIEW_RECOMMENDATION.STRONG_HIRE,
      },
      int1Actor,
    );
    await submitTechnicalEvaluation(
      String(sessionId),
      {
        criterion_scores: [{ criterion_id: String(crit1Id), score: 6 }],
        recommendation: INTERVIEW_RECOMMENDATION.HIRE,
      },
      int2Actor,
    );

    assert.equal(sessionDoc.final_score, 80);
    assert.equal(sessionDoc.passed, true);
    assert.equal(String(driveSet["registrations.$.current_stage_id"]), String(stageHrId));

    // Duplicate evaluation by int1 without reopen fails
    await assert.rejects(
      () =>
        submitTechnicalEvaluation(
          String(sessionId),
          { criterion_scores: [{ criterion_id: String(crit1Id), score: 5 }], recommendation: INTERVIEW_RECOMMENDATION.HOLD },
          int1Actor,
        ),
      ConflictError,
    );

    tbl_interview.updateMany = async () => {
      sessionDoc.result_published = true;
    };
    await publishTechnicalInterviewResults(String(examId), tpoActor);

    tbl_interview.find = () => chainLean([sessionDoc]);
    const statsRes = await getTechnicalInterviewDashboardStats(String(examId), tpoActor);
    assert.equal(statsRes.stats.passed, 1);
    assert.equal(statsRes.stats.averageScore, 80);

    tbl_interview.findOne = () => chainLean(sessionDoc);
    const stuView = await getStudentTechnicalInterviewOverview(String(examId), {}, studentActorA);
    assert.equal(stuView.session.result.final_score, 80);
    assert.equal(stuView.session.result.private_notes, undefined);
  });
});
