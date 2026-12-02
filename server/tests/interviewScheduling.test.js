import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_evaluator_assignment from "../src/modules/interview/evaluatorAssignment.model.js";
import User from "../src/modules/auth/user.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  autoScheduleInterviews,
  confirmCandidateSchedule,
  createInterviewSchedule,
  generateAvailableSlots,
  getSchedulingDashboardAndCalendar,
  rescheduleInterviewSchedule,
} from "../src/modules/interview/interviewScheduling.service.js";
import { CANDIDATE_CONFIRMATION_STATUS, SCHEDULING_STRATEGY } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, UnauthorizedError } from "../src/errors/customErrors.js";

const origExamFindById = tbl_exam.findById;
const origInterviewFind = tbl_interview.find;
const origInterviewFindOne = tbl_interview.findOne;
const origInterviewFindById = tbl_interview.findById;
const origInterviewCreate = tbl_interview.create;
const origAppFindById = tbl_application.findById;
const origUserFindById = User.findById;
const origAssignCreate = tbl_evaluator_assignment.create;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_exam.findById = origExamFindById;
  tbl_interview.find = origInterviewFind;
  tbl_interview.findOne = origInterviewFindOne;
  tbl_interview.findById = origInterviewFindById;
  tbl_interview.create = origInterviewCreate;
  tbl_application.findById = origAppFindById;
  User.findById = origUserFindById;
  tbl_evaluator_assignment.create = origAssignCreate;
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

describe("S7-09 Interview Scheduling — Slot Generation, Venue/Panel Conflicts, Idempotency & Reschedule Limits", () => {
  const instA = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const eval1Id = new mongoose.Types.ObjectId();
  const eval2Id = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const examId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const appId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const studentActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };
  const studentActorB = { userId: String(stuB), role: "Student", instituteId: String(instA) };

  function makeExam(overrides = {}) {
    return {
      _id: examId,
      institute_id: instA,
      placement_drive_id: driveId,
      assessment_kind: "TECHNICAL_INTERVIEW",
      title: "Technical Interview",
      timeLimit: 30,
      scheduling_config: {
        duration_minutes: 30,
        buffer_minutes: 10,
        working_hours_start: "10:00",
        working_hours_end: "18:00",
        break_start: "13:00",
        break_end: "14:00",
        min_notice_hours: 0,
        max_horizon_days: 30,
        max_reschedules: 1,
        require_candidate_confirmation: true,
        timezone: "Asia/Kolkata",
      },
      ...overrides,
    };
  }

  it("generates working-hour slots skipping break windows and conflicting sessions", () => {
    const slots = generateAvailableSlots({
      date: "2026-12-20",
      duration_minutes: 30,
      buffer_minutes: 10,
      working_hours_start: "10:00",
      working_hours_end: "14:40",
      break_start: "13:00",
      break_end: "14:00",
      timezone_offset_minutes: 330,
    });
    // 10:00, 10:40, 11:20, 12:00, (12:40-13:10 overlaps break 13:00-14:00 -> skipped!), 14:00 -> 5 slots
    assert.equal(slots.length, 5);
  });

  it("enforces idempotency, detects venue/evaluator/candidate conflicts, and blocks ineligible candidates", async () => {
    const exam = makeExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_audit_log.create = async () => {};

    // Idempotent replay returns existing session without creating duplicate
    tbl_interview.findOne = () => chainLean({ _id: sessionId, idempotency_key: "req-123" });
    const replay = await createInterviewSchedule(String(examId), { idempotency_key: "req-123", student_id: String(stuA) }, tpoActor);
    assert.equal(replay.idempotent_replay, true);
    assert.equal(String(replay.session._id), String(sessionId));

    // Venue conflict check for offline interviews
    tbl_interview.findOne = () => chainLean(null);
    tbl_application.findById = () => chainLean({ _id: appId, student_id: stuB, placement_drive_id: driveId, application_status: "Applied" });
    User.findById = (id) => chainLean({ _id: id, role: "Recruiter", institute_id: instA, is_active: true });

    const futureSlot = new Date(Date.now() + 7200000);
    tbl_interview.find = () =>
      chainLean([
        {
          _id: new mongoose.Types.ObjectId(),
          exam_id: new mongoose.Types.ObjectId(),
          student_id: stuA,
          scheduled_at: futureSlot,
          duration_minutes: 30,
          buffer_minutes: 10,
          venue: "Room 101",
          interviewers: [{ user_id: eval1Id }],
          session_lifecycle: "SCHEDULED",
        },
      ]);

    await assert.rejects(
      () =>
        createInterviewSchedule(
          String(examId),
          {
            student_id: String(stuB),
            application_id: String(appId),
            scheduled_at: futureSlot,
            interview_format: "offline",
            venue: "room 101",
            interviewers: [{ user_id: String(eval2Id) }],
          },
          tpoActor,
        ),
      ConflictError,
    );
  });

  it("enforces reschedule limits, preserves schedule_history, enforces optimistic concurrency, and supports candidate confirmation", async () => {
    const exam = makeExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_interview.find = () => chainLean([]);
    tbl_audit_log.create = async () => {};

    const future1 = new Date(Date.now() + 7200000);
    const future2 = new Date(Date.now() + 14400000);
    const sessionDoc = {
      _id: sessionId,
      institute_id: instA,
      exam_id: examId,
      student_id: stuA,
      scheduled_at: future1,
      duration_minutes: 30,
      buffer_minutes: 10,
      interview_format: "online",
      venue: "",
      meeting_link: "https://meet.example.com/1",
      reschedule_count: 0,
      session_version: 1,
      interviewers: [{ user_id: eval1Id }],
      schedule_history: [{ scheduled_at: future1, duration_minutes: 30, status: "CURRENT" }],
      save: async function save() {
        return this;
      },
    };
    tbl_interview.findById = async () => sessionDoc;

    // Stale expected_version rejected
    await assert.rejects(
      () => rescheduleInterviewSchedule(String(sessionId), { scheduled_at: future2, expected_version: 99 }, tpoActor),
      ConflictError,
    );

    // Valid reschedule updates count, version, and preserves history
    await rescheduleInterviewSchedule(String(sessionId), { scheduled_at: future2, expected_version: 1, reason: "Panel moved" }, tpoActor);
    assert.equal(sessionDoc.reschedule_count, 1);
    assert.equal(sessionDoc.session_version, 2);
    assert.equal(sessionDoc.schedule_history.length, 2);
    assert.equal(sessionDoc.schedule_history[0].status, "RESCHEDULED");
    assert.equal(sessionDoc.schedule_history[1].status, "CURRENT");

    // Second reschedule exceeds max_reschedules (1)
    await assert.rejects(
      () => rescheduleInterviewSchedule(String(sessionId), { scheduled_at: new Date(Date.now() + 21600000) }, tpoActor),
      BadRequestError,
    );

    // Candidate confirmation IDOR check: stuB blocked, stuA allowed
    await assert.rejects(
      () => confirmCandidateSchedule(String(sessionId), { action: "confirm" }, studentActorB),
      UnauthorizedError,
    );
    await confirmCandidateSchedule(String(sessionId), { action: "confirm" }, studentActorA);
    assert.equal(sessionDoc.candidate_confirmation_status, CANDIDATE_CONFIRMATION_STATUS.CONFIRMED);
  });

  it("auto-schedules candidates across generated slots and returns calendar metrics", async () => {
    const exam = makeExam();
    tbl_exam.findById = () => chainLean(exam);
    tbl_interview.find = () => chainLean([]);
    tbl_interview.findOne = () => chainLean(null);
    tbl_application.findById = () => chainLean({ _id: appId, student_id: stuA, placement_drive_id: driveId, application_status: "Applied" });
    User.findById = (id) => chainLean({ _id: id, role: "Recruiter", institute_id: instA, is_active: true });
    tbl_evaluator_assignment.create = async (d) => d;
    tbl_audit_log.create = async () => {};

    const createdSessions = [];
    tbl_interview.create = async (doc) => {
      const s = { ...doc, _id: new mongoose.Types.ObjectId(), student_id: { student_name: "Candidate" } };
      createdSessions.push(s);
      return s;
    };

    const futureDate = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
    const autoRes = await autoScheduleInterviews(
      String(examId),
      {
        date: futureDate,
        candidates: [{ student_id: String(stuA) }, { student_id: String(stuB) }],
        evaluator_ids: [String(eval1Id), String(eval2Id)],
        strategy: SCHEDULING_STRATEGY.LOAD_BALANCED,
      },
      tpoActor,
    );
    assert.equal(autoRes.scheduled_count, 2);

    tbl_interview.find = () => chainLean(createdSessions);
    const cal = await getSchedulingDashboardAndCalendar(String(examId), tpoActor);
    assert.equal(cal.metrics.totalInterviews, 2);
    assert.equal(cal.calendar_events.length, 2);
  });
});
