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
  manualOverrideInterviewResult,
  markInterviewAttendance,
  publishTechnicalInterviewResults,
  scheduleTechnicalInterviewSession,
  submitTechnicalEvaluation,
} from "../src/modules/interview/technicalInterview.service.js";
import { HR_OUTCOME, HR_RECOMMENDATION } from "../src/utils/constants.js";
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

describe("S7-07 HR Interview Round — Eligibility, Panel Aggregation, Override, Notes Privacy & E2E", () => {
  const instA = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const hr1User = new mongoose.Types.ObjectId();
  const hr2User = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const stageHrId = new mongoose.Types.ObjectId();
  const stageFinalOfferId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const appId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  const crit1Id = new mongoose.Types.ObjectId();
  const crit2Id = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const hr1Actor = { userId: String(hr1User), role: "Recruiter", instituteId: String(instA) };
  const hr2Actor = { userId: String(hr2User), role: "Recruiter", instituteId: String(instA) };
  const studentActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  function makeHrExam(overrides = {}) {
    return {
      _id: examId,
      institute_id: instA,
      placement_drive_id: driveId,
      stage_id: stageHrId,
      assessment_kind: "HR_INTERVIEW",
      title: "Campus HR Interview",
      timeLimit: 30,
      total_marks: 100,
      passing_marks: 60,
      passing_percentage: 60,
      result_visibility: "published_only",
      hr_config: {
        allow_manual_override: true,
        required_interviewers_count: 2,
        require_all_panel_evaluations: true,
        max_candidates_per_slot: 1,
      },
      gd_criteria: [
        { _id: crit1Id, name: "Communication Skills", max_score: 10, weight: 50, is_mandatory: true, scope: "individual", is_active: true },
        { _id: crit2Id, name: "Culture Fit", max_score: 10, weight: 50, is_mandatory: true, scope: "individual", is_active: true },
      ],
      save: async function save() {
        return this;
      },
      ...overrides,
    };
  }

  it("blocks scheduling eliminated/failed-stage candidates and rejects past interview dates", async () => {
    const exam = makeHrExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_application.findById = () =>
      chainLean({
        _id: appId,
        student_id: stuA,
        placement_drive_id: driveId,
        application_status: "Rejected",
        round_status: "eliminated",
      });

    await assert.rejects(
      () =>
        scheduleTechnicalInterviewSession(
          String(examId),
          { student_id: String(stuA), application_id: String(appId), scheduled_at: new Date(Date.now() + 3600000) },
          tpoActor,
        ),
      UnauthorizedError,
    );

    tbl_application.findById = () =>
      chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });
    await assert.rejects(
      () =>
        scheduleTechnicalInterviewSession(
          String(examId),
          { student_id: String(stuA), application_id: String(appId), scheduled_at: new Date(Date.now() - 3600000) },
          tpoActor,
        ),
      BadRequestError,
    );
  });

  it("enforces panel evaluation completion before finalization, supports manual override, and protects private notes", async () => {
    const exam = makeHrExam();
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA, registrations: [{ student_id: stuA, status: "REGISTERED" }] });
    PlacementDrive.findById = () =>
      chainLean({
        recruitment_stages: [
          { stage_id: stageHrId, name: "HR Interview", order: 1, active: true },
          { stage_id: stageFinalOfferId, name: "Offer Rollout", order: 2, active: true },
        ],
      });
    let driveSet = null;
    let historyNewStatus = null;
    PlacementDrive.updateOne = async (_f, u) => {
      driveSet = u.$set;
      return { modifiedCount: 1 };
    };
    tbl_application.findById = () => chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });
    tbl_application.findByIdAndUpdate = async () => ({ _id: appId });
    tbl_application_status_history.create = async (doc) => {
      historyNewStatus = doc.new_status;
    };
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
      stage_id: stageHrId,
      exam_id: examId,
      student_id: stuA,
      scheduled_at: new Date(Date.now() + 3600000),
      duration_minutes: 30,
      evaluation_mode: "combined",
      interviewers: [
        { user_id: hr1User, weight: 1, is_primary: true },
        { user_id: hr2User, weight: 1, is_primary: false },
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

    const created = await createOrConfigureTechnicalInterviewRound(
      {
        title: "Campus HR Interview",
        assessment_kind: "HR_INTERVIEW",
        placement_drive_id: String(driveId),
        stage_id: String(stageHrId),
        allow_manual_override: true,
        required_interviewers_count: 2,
        require_all_panel_evaluations: true,
        criteria: exam.gd_criteria,
      },
      tpoActor,
    );
    assert.equal(created.assessment_kind, "HR_INTERVIEW");

    await scheduleTechnicalInterviewSession(
      String(examId),
      {
        student_id: String(stuA),
        application_id: String(appId),
        scheduled_at: new Date(Date.now() + 3600000),
        evaluation_mode: "combined",
        interviewers: [{ user_id: String(hr1User) }, { user_id: String(hr2User) }],
      },
      tpoActor,
    );

    await markInterviewAttendance(String(sessionId), { attendance_status: "present" }, hr1Actor);

    // Panel interviewer 1 submits -> stays REQUIRES_REVIEW until interviewer 2 submits!
    await submitTechnicalEvaluation(
      String(sessionId),
      {
        criterion_scores: [
          { criterion_id: String(crit1Id), score: 8 },
          { criterion_id: String(crit2Id), score: 8 },
        ],
        private_notes: "Confidential HR note",
        recommendation: HR_RECOMMENDATION.RECOMMEND,
      },
      hr1Actor,
    );
    assert.equal(sessionDoc.hr_outcome, HR_OUTCOME.REQUIRES_REVIEW);
    assert.equal(sessionDoc.session_lifecycle, "IN_PROGRESS");

    // Panel interviewer 2 submits -> finalizes & advances dynamically to next stage (Offer Rollout)!
    await submitTechnicalEvaluation(
      String(sessionId),
      {
        criterion_scores: [
          { criterion_id: String(crit1Id), score: 7 },
          { criterion_id: String(crit2Id), score: 9 },
        ],
        recommendation: HR_RECOMMENDATION.STRONGLY_RECOMMEND,
      },
      hr2Actor,
    );
    assert.equal(sessionDoc.hr_outcome, HR_OUTCOME.PASSED);
    assert.equal(sessionDoc.final_score, 80);
    assert.equal(historyNewStatus, "HR_INTERVIEW_COMPLETED");
    assert.equal(String(driveSet["registrations.$.current_stage_id"]), String(stageFinalOfferId));

    // Manual override requires reason
    await assert.rejects(
      () => manualOverrideInterviewResult(String(sessionId), { passed: false, reason: "" }, tpoActor),
      BadRequestError,
    );
    const overridden = await manualOverrideInterviewResult(
      String(sessionId),
      { passed: true, hr_outcome: HR_OUTCOME.PASSED, reason: "Panel consensus confirmed" },
      tpoActor,
    );
    assert.equal(overridden.hr_outcome, HR_OUTCOME.PASSED);

    tbl_interview.updateMany = async () => {
      sessionDoc.result_published = true;
    };
    await publishTechnicalInterviewResults(String(examId), tpoActor);
    await assert.rejects(() => publishTechnicalInterviewResults(String(examId), tpoActor), ConflictError);

    tbl_interview.findOne = () => chainLean(sessionDoc);
    const studentView = await getStudentTechnicalInterviewOverview(String(examId), {}, studentActorA);
    assert.equal(studentView.session.result.final_score, 80);
    assert.equal(studentView.session.evaluations, undefined);
    assert.equal(studentView.session.result.private_notes, undefined);
  });
});
