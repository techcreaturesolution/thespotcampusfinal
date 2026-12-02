import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_exam from "../src/modules/exam/exam.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_application_status_history from "../src/modules/application/applicationStatusHistory.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  addGdTopic,
  assignGdEvaluators,
  assignStudentToGdGroup,
  autoAssignGdGroups,
  calculateGdWeightedScore,
  createGdGroup,
  createOrConfigureGdRound,
  evaluateGdParticipant,
  getGdDashboardStats,
  getStudentGdOverview,
  markGdAttendance,
  publishGdResults,
  scheduleOrUpdateGdSession,
  validateGdConfigPayload,
} from "../src/modules/exam/gd.service.js";
import { GD_EVALUATION_STATUS, GD_SESSION_STATUS } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, UnauthorizedError } from "../src/errors/customErrors.js";

const origExamCreate = tbl_exam.create;
const origExamFindById = tbl_exam.findById;
const origExamFindOneAndUpdate = tbl_exam.findOneAndUpdate;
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
  tbl_exam.findOneAndUpdate = origExamFindOneAndUpdate;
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

describe("S7-05 Group Discussion (GD) Round — Grouping, Concurrency, Attendance, Weighted Scoring & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const evalUser = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const stageGdId = new mongoose.Types.ObjectId();
  const stageNextId = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const group1Id = new mongoose.Types.ObjectId();
  const group2Id = new mongoose.Types.ObjectId();
  const topicId = new mongoose.Types.ObjectId();
  const appId = new mongoose.Types.ObjectId();
  const crit1Id = new mongoose.Types.ObjectId();
  const crit2Id = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const otherInstTpo = { userId: String(tpoUser), role: "TPO", instituteId: String(instB) };
  const evalActor = { userId: String(evalUser), role: "Recruiter", instituteId: String(instA) };
  const studentActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  function makeGdExam(overrides = {}) {
    return {
      _id: examId,
      institute_id: instA,
      placement_drive_id: driveId,
      stage_id: stageGdId,
      assessment_kind: "GROUP_DISCUSSION",
      title: "Campus GD Round",
      subject: "Group Discussion",
      total_marks: 100,
      passing_marks: 50,
      passing_percentage: 50,
      result_visibility: "published_only",
      exam_version: 1,
      gd_config: {
        prep_time_minutes: 5,
        discussion_duration_minutes: 20,
        min_participants_per_group: 1,
        max_participants_per_group: 2,
        assignment_mode: "automatic",
        reveal_topic_on_start: true,
        require_attendance: true,
      },
      gd_topics: [{ _id: topicId, title: "AI Ethics in Hiring", description: "Discuss pros & cons", is_active: true }],
      gd_criteria: [
        { _id: crit1Id, name: "Communication", max_score: 10, weight: 2, is_mandatory: true, scope: "individual", is_active: true },
        { _id: crit2Id, name: "Teamwork", max_score: 10, weight: 1, is_mandatory: true, scope: "group", is_active: true },
      ],
      gd_groups: [
        {
          _id: group1Id,
          group_name: "GD Group 1",
          group_number: 1,
          topic_id: topicId,
          session_status: GD_SESSION_STATUS.SCHEDULED,
          evaluators: [{ user_id: evalUser, role: "Recruiter", is_primary: true }],
          participants: [],
        },
        {
          _id: group2Id,
          group_name: "GD Group 2",
          group_number: 2,
          topic_id: topicId,
          session_status: GD_SESSION_STATUS.CREATED,
          evaluators: [],
          participants: [],
        },
      ],
      save: async function save() {
        return this;
      },
      ...overrides,
    };
  }

  it("validates GD configuration and weighted score calculation accurately", () => {
    assert.throws(() => validateGdConfigPayload({ discussion_duration_minutes: 0 }), BadRequestError);
    assert.throws(
      () => validateGdConfigPayload({ min_participants_per_group: 6, max_participants_per_group: 4 }),
      BadRequestError,
    );

    const exam = makeGdExam();
    const res = calculateGdWeightedScore(exam, [
      { criterion_id: String(crit1Id), score: 8 }, // 8*2 = 16
      { criterion_id: String(crit2Id), score: 7 }, // 7*1 = 7 -> total 23 / 30 * 100 = 76.67
    ], { groupScore: 70 });
    assert.equal(res.final_score, 76.67);
    assert.equal(res.individual_score, 80);
    assert.equal(res.group_score, 70);
    assert.equal(res.passed, true);
  });

  it("prevents duplicate active group assignments, over-capacity groups, and concurrency races", async () => {
    const exam = makeGdExam({
      gd_groups: [
        {
          _id: group1Id,
          group_name: "GD Group 1",
          group_number: 1,
          session_status: GD_SESSION_STATUS.SCHEDULED,
          participants: [{ student_id: stuA, application_id: appId }],
        },
        {
          _id: group2Id,
          group_name: "GD Group 2",
          group_number: 2,
          session_status: GD_SESSION_STATUS.CREATED,
          participants: [],
        },
      ],
    });
    tbl_exam.findById = () => chainLean(exam);
    tbl_application.findById = () =>
      chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });

    // Duplicate assignment to group 2 must fail
    await assert.rejects(
      () => assignStudentToGdGroup(String(examId), String(group2Id), { student_id: String(stuA), application_id: String(appId) }, tpoActor),
      ConflictError,
    );

    // Over-capacity guard
    exam.gd_config.max_participants_per_group = 1;
    tbl_application.findById = () =>
      chainLean({ _id: appId, student_id: stuB, placement_drive_id: driveId, application_status: "Applied" });
    await assert.rejects(
      () => assignStudentToGdGroup(String(examId), String(group1Id), { student_id: String(stuB), application_id: String(appId) }, tpoActor),
      BadRequestError,
    );

    // Concurrent optimistic lock conflict
    tbl_exam.findOneAndUpdate = async () => null;
    await assert.rejects(
      () => assignStudentToGdGroup(String(examId), String(group2Id), { student_id: String(stuB), application_id: String(appId) }, tpoActor),
      ConflictError,
    );
  });

  it("protects topic reveal timing, private evaluator notes, and blocks student attendance tampering or cross-institute access", async () => {
    const exam = makeGdExam({
      gd_groups: [
        {
          _id: group1Id,
          group_name: "GD Group 1",
          group_number: 1,
          topic_id: topicId,
          session_status: GD_SESSION_STATUS.SCHEDULED, // Not started yet!
          participants: [
            {
              student_id: stuA,
              attendance_status: "present",
              evaluation_status: GD_EVALUATION_STATUS.EVALUATED,
              final_score: 80,
              private_notes: "CONFIDENTIAL_NOTE",
            },
          ],
        },
      ],
    });
    tbl_exam.findById = () => {
      const p = Promise.resolve(exam);
      p.lean = async () => exam;
      return p;
    };
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA, registrations: [{ student_id: stuA, status: "REGISTERED" }] });

    const overviewBeforeStart = await getStudentGdOverview(String(examId), {}, studentActorA);
    assert.equal(overviewBeforeStart.group.topic, null); // Hidden until session starts!
    assert.equal(overviewBeforeStart.my_status.result, null); // Hidden until published!

    // Student cannot mark their own attendance
    await assert.rejects(
      () => markGdAttendance(String(examId), String(group1Id), { student_id: String(stuA), attendance_status: "present" }, studentActorA),
      UnauthorizedError,
    );

    // Cross-institute TPO blocked
    await assert.rejects(
      () => createOrConfigureGdRound({ title: "Cross", placement_drive_id: String(driveId) }, otherInstTpo),
      UnauthorizedError,
    );
  });

  it("runs complete E2E GD flow: Config -> Topic -> Auto-Group -> Evaluator -> Schedule -> Attendance -> Evaluate -> Publish -> Next Stage", async () => {
    const exam = makeGdExam({ gd_topics: [], gd_groups: [] });
    PlacementDrive.findOne = () => chainLean({ _id: driveId, institute_id: instA, registrations: [{ student_id: stuA, status: "REGISTERED" }] });
    PlacementDrive.findById = () =>
      chainLean({
        recruitment_stages: [
          { stage_id: stageGdId, name: "GD Round", order: 1, active: true },
          { stage_id: stageNextId, name: "Technical Interview", order: 2, active: true },
        ],
      });
    let driveSet = null;
    PlacementDrive.updateOne = async (_f, u) => {
      driveSet = u.$set;
      return { modifiedCount: 1 };
    };
    tbl_application.findByIdAndUpdate = async () => ({ _id: appId });
    tbl_application_status_history.create = async () => {};
    tbl_audit_log.create = async () => {};
    tbl_exam.create = async (doc) => Object.assign(exam, doc);

    await createOrConfigureGdRound(
      {
        title: "Campus GD Round",
        placement_drive_id: String(driveId),
        stage_id: String(stageGdId),
        min_participants_per_group: 1,
        max_participants_per_group: 4,
        criteria: exam.gd_criteria,
      },
      tpoActor,
    );

    tbl_exam.findById = () => {
      const p = Promise.resolve(exam);
      p.lean = async () => exam;
      return p;
    };
    tbl_exam.findOneAndUpdate = async (_f, u) => {
      exam.gd_groups = u.$set.gd_groups.map((g, i) => ({
        ...g,
        _id: i === 0 ? group1Id : new mongoose.Types.ObjectId(),
      }));
      exam.exam_version += 1;
      return exam;
    };

    await addGdTopic(String(examId), { title: "Remote vs Hybrid Work" }, tpoActor);
    assert.equal(exam.gd_topics.length, 1);

    await autoAssignGdGroups(String(examId), { students: [{ student_id: String(stuA), application_id: String(appId) }] }, tpoActor);
    assert.equal(exam.gd_groups.length, 1);

    await assignGdEvaluators(String(examId), String(group1Id), [{ user_id: String(evalUser), role: "Recruiter" }], tpoActor);
    await scheduleOrUpdateGdSession(
      String(examId),
      String(group1Id),
      { scheduled_at: new Date(Date.now() + 3600000), venue: "Seminar Hall A", session_status: GD_SESSION_STATUS.IN_PROGRESS },
      tpoActor,
    );

    await markGdAttendance(String(examId), String(group1Id), { student_id: String(stuA), attendance_status: "present" }, evalActor);
    const evaluated = await evaluateGdParticipant(
      String(examId),
      String(group1Id),
      {
        student_id: String(stuA),
        criterion_scores: [
          { criterion_id: String(crit1Id), score: 9 },
          { criterion_id: String(crit2Id), score: 8 },
        ],
        private_notes: "Strong leadership",
        comments: "Well articulated",
      },
      evalActor,
    );
    assert.equal(evaluated.passed, true);
    assert.equal(String(driveSet["registrations.$.current_stage_id"]), String(stageNextId));

    // Duplicate evaluation prevented unless reopen=true
    await assert.rejects(
      () =>
        evaluateGdParticipant(
          String(examId),
          String(group1Id),
          {
            student_id: String(stuA),
            criterion_scores: [
              { criterion_id: String(crit1Id), score: 5 },
              { criterion_id: String(crit2Id), score: 5 },
            ],
          },
          evalActor,
        ),
      ConflictError,
    );

    await publishGdResults(String(examId), tpoActor);
    const statsRes = await getGdDashboardStats(String(examId), tpoActor);
    assert.equal(statsRes.stats.passed, 1);
    assert.equal(statsRes.stats.attendanceRate, 100);

    // Student sees published result without private_notes
    const studentView = await getStudentGdOverview(String(examId), {}, studentActorA);
    assert.equal(studentView.my_status.result.passed, true);
    assert.equal(studentView.my_status.result.private_notes, undefined);
  });
});
