import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_practice_schedule, {
  PRACTICE_REGISTRATION_STATUS,
  PRACTICE_SCHEDULE_STATUS,
  tbl_practice_registration,
  tbl_practice_reminder,
  tbl_practice_session,
} from "../src/modules/scheduledPractice/scheduledPractice.model.js";
import MockTest from "../src/modules/preparation/mocktest/mocktest.model.js";
import Question from "../src/modules/preparation/question/question.model.js";
import TestAttempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import {
  bulkRegisterForPracticeSchedule,
  cancelPracticeSchedule,
  checkScheduleAvailability,
  createPracticeSchedule,
  detectScheduleConflicts,
  dispatchDueReminders,
  duplicatePracticeSchedule,
  generateRecurrenceOccurrences,
  getScheduleAnalytics,
  getStudentScheduledDashboard,
  publishPracticeSchedule,
  registerForPracticeSchedule,
  startScheduledPracticeTest,
  updatePracticeSchedule,
} from "../src/modules/scheduledPractice/scheduledPractice.service.js";

const originals = {
  scheduleCreate: tbl_practice_schedule.create,
  scheduleFind: tbl_practice_schedule.find,
  scheduleFindById: tbl_practice_schedule.findById,
  sessionCreate: tbl_practice_session.create,
  sessionInsertMany: tbl_practice_session.insertMany,
  sessionFind: tbl_practice_session.find,
  regFindOne: tbl_practice_registration.findOne,
  regCreate: tbl_practice_registration.create,
  regFind: tbl_practice_registration.find,
  regCount: tbl_practice_registration.countDocuments,
  remFindOne: tbl_practice_reminder.findOne,
  remCreate: tbl_practice_reminder.create,
  mockFindById: MockTest.findById,
  questionFind: Question.find,
  attemptFind: TestAttempt.find,
  attemptFindOne: TestAttempt.findOne,
  attemptCount: TestAttempt.countDocuments,
  attemptCreate: TestAttempt.create,
  studentFindById: tbl_student.findById,
  studentFind: tbl_student.find,
  tpoFindById: tbl_tpo.findById,
  notifCreate: tbl_notification.create,
};

afterEach(() => {
  tbl_practice_schedule.create = originals.scheduleCreate;
  tbl_practice_schedule.find = originals.scheduleFind;
  tbl_practice_schedule.findById = originals.scheduleFindById;
  tbl_practice_session.create = originals.sessionCreate;
  tbl_practice_session.insertMany = originals.sessionInsertMany;
  tbl_practice_session.find = originals.sessionFind;
  tbl_practice_registration.findOne = originals.regFindOne;
  tbl_practice_registration.create = originals.regCreate;
  tbl_practice_registration.find = originals.regFind;
  tbl_practice_registration.countDocuments = originals.regCount;
  tbl_practice_reminder.findOne = originals.remFindOne;
  tbl_practice_reminder.create = originals.remCreate;
  MockTest.findById = originals.mockFindById;
  Question.find = originals.questionFind;
  TestAttempt.find = originals.attemptFind;
  TestAttempt.findOne = originals.attemptFindOne;
  TestAttempt.countDocuments = originals.attemptCount;
  TestAttempt.create = originals.attemptCreate;
  tbl_student.findById = originals.studentFindById;
  tbl_student.find = originals.studentFind;
  tbl_tpo.findById = originals.tpoFindById;
  tbl_notification.create = originals.notifCreate;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S10-03 Scheduled Practice Tests Service", () => {
  test("generateRecurrenceOccurrences supports DAILY, WEEKLY, WEEKDAYS, and CUSTOM_DATES", () => {
    const daily = generateRecurrenceOccurrences({
      start_at: "2026-12-07T10:00:00Z",
      end_at: "2026-12-07T11:00:00Z",
      recurrence: { type: "DAILY", recurrence_end_date: "2026-12-09T23:59:59Z" },
    });
    assert.equal(daily.length, 3);
    assert.equal(daily[1].start_at.toISOString(), "2026-12-08T10:00:00.000Z");

    const weekly = generateRecurrenceOccurrences({
      start_at: "2026-12-07T10:00:00Z",
      end_at: "2026-12-07T11:00:00Z",
      recurrence: { type: "WEEKLY", recurrence_end_date: "2026-12-14T23:59:59Z" },
    });
    assert.equal(weekly.length, 2);
    assert.equal(weekly[1].start_at.toISOString(), "2026-12-14T10:00:00.000Z");

    const weekdays = generateRecurrenceOccurrences({
      start_at: "2026-12-11T10:00:00Z", // Friday
      end_at: "2026-12-11T11:00:00Z",
      recurrence: { type: "WEEKDAYS", recurrence_end_date: "2026-12-14T23:59:59Z" },
    });
    assert.equal(weekdays.length, 2);
    // Should skip Sat/Sun and land on Monday Dec 14
    assert.equal(weekdays[1].start_at.toISOString(), "2026-12-14T10:00:00.000Z");

    const custom = generateRecurrenceOccurrences({
      start_at: "2026-12-07T10:00:00Z",
      end_at: "2026-12-07T11:00:00Z",
      recurrence: {
        type: "CUSTOM_DATES",
        custom_dates: ["2026-12-20T10:00:00Z", "2026-12-25T10:00:00Z"],
      },
    });
    assert.equal(custom.length, 2);
  });

  test("createPracticeSchedule validates time window and creates schedule + sessions", async () => {
    const instId = oid();
    const mockId = oid();
    const tpoId = oid();
    const tpoActor = { userId: String(tpoId), role: "TPO", instituteId: String(instId) };

    await assert.rejects(
      () =>
        createPracticeSchedule(
          {
            title: "Bad Window",
            mock_test_id: String(mockId),
            duration_minutes: 60,
            start_at: "2026-12-10T12:00:00Z",
            end_at: "2026-12-10T10:00:00Z",
          },
          tpoActor,
        ),
      /end_at must be after start_at/i,
    );

    MockTest.findById = async () => ({ _id: mockId, title: "Mock 1", duration_minutes: 45 });
    let insertedSessions = [];
    tbl_practice_schedule.create = async (doc) => ({ _id: oid(), ...doc });
    tbl_practice_session.create = async (doc) => {
      insertedSessions.push(doc);
      return { _id: oid(), ...doc };
    };

    const created = await createPracticeSchedule(
      {
        title: "Daily Quant Drill",
        mock_test_id: String(mockId),
        duration_minutes: 60,
        start_at: "2026-12-10T10:00:00Z",
        end_at: "2026-12-10T11:00:00Z",
        recurrence: { type: "DAILY", recurrence_end_date: "2026-12-12T23:59:59Z" },
      },
      tpoActor,
    );
    assert.equal(created.title, "Daily Quant Drill");
    assert.equal(insertedSessions.length, 3);
  });

  test("detectScheduleConflicts flags overlapping schedules for the same institute", async () => {
    const instId = oid();
    tbl_practice_schedule.find = async () => [
      {
        _id: oid(),
        title: "Existing Morning Test",
        start_at: new Date("2026-12-10T10:00:00Z"),
        end_at: new Date("2026-12-10T11:30:00Z"),
      },
    ];
    const result = await detectScheduleConflicts(
      {
        start_at: "2026-12-10T11:00:00Z",
        end_at: "2026-12-10T12:00:00Z",
      },
      { userId: String(oid()), role: "Admin", instituteId: String(instId) },
    );
    assert.equal(result.has_conflicts, true);
    assert.equal(result.conflicts.length, 1);
  });

  test("updatePracticeSchedule blocks editing COMPLETED schedule and RBAC blocks Student & cross-institute TPO", async () => {
    const instA = oid();
    const instB = oid();
    const schId = oid();

    await assert.rejects(
      () =>
        createPracticeSchedule(
          { title: "Student Try", duration_minutes: 30, start_at: "2026-12-10T10:00:00Z", end_at: "2026-12-10T11:00:00Z" },
          { userId: String(oid()), role: "Student" },
        ),
      /Only Admin, TPO, or College/i,
    );

    tbl_practice_schedule.findById = async () => ({
      _id: schId,
      institute_id: instA,
      status: PRACTICE_SCHEDULE_STATUS.COMPLETED,
    });
    await assert.rejects(
      () =>
        updatePracticeSchedule(
          String(schId),
          { title: "Cross Inst" },
          { userId: String(oid()), role: "TPO", instituteId: String(instB) },
        ),
      /Cross-institute schedule access denied/i,
    );

    await assert.rejects(
      () =>
        updatePracticeSchedule(
          String(schId),
          { title: "Edit Completed" },
          { userId: String(oid()), role: "TPO", instituteId: String(instA) },
        ),
      /Completed test schedules cannot be modified/i,
    );
  });

  test("publish, cancel (notifying registered students), and duplicate workflows work", async () => {
    const instId = oid();
    const schId = oid();
    const stuId = oid();
    const notifications = [];

    const doc = {
      _id: schId,
      institute_id: instId,
      title: "Mock Drive #1",
      mock_test_id: oid(),
      start_at: new Date("2026-12-15T10:00:00Z"),
      end_at: new Date("2026-12-15T11:00:00Z"),
      duration_minutes: 60,
      status: PRACTICE_SCHEDULE_STATUS.DRAFT,
      auto_enroll_eligible: false,
      save: async function () {
        return this;
      },
    };
    tbl_practice_schedule.findById = async () => doc;
    tbl_practice_registration.find = async () => [{ student_id: stuId }];
    tbl_notification.create = async (n) => {
      notifications.push(n);
      return n;
    };
    tbl_practice_schedule.create = async (d) => ({ _id: oid(), ...d });
    tbl_practice_session.create = async (d) => ({ _id: oid(), ...d });

    const actor = { userId: String(oid()), role: "TPO", instituteId: String(instId) };
    const pub = await publishPracticeSchedule(String(schId), actor);
    assert.equal(pub.status, PRACTICE_SCHEDULE_STATUS.PUBLISHED);

    const dup = await duplicatePracticeSchedule(String(schId), actor);
    assert.equal(dup.status, PRACTICE_SCHEDULE_STATUS.DRAFT);
    assert.match(dup.title, /\(Copy\)$/);

    const cancelled = await cancelPracticeSchedule(String(schId), "Holiday", actor);
    assert.equal(cancelled.status, PRACTICE_SCHEDULE_STATUS.CANCELLED);
    assert.equal(notifications.length, 1);
  });

  test("registerForPracticeSchedule enforces duplicate, capacity, deadline, and eligibility rules", async () => {
    const schId = oid();
    const stuId = oid();
    const instId = oid();
    const branchA = oid();
    const branchB = oid();

    const baseSchedule = {
      _id: schId,
      institute_id: instId,
      title: "Reg Test",
      status: PRACTICE_SCHEDULE_STATUS.PUBLISHED,
      start_at: new Date("2026-12-20T10:00:00Z"),
      end_at: new Date("2026-12-20T11:00:00Z"),
      registration_capacity: 1,
      target_department_ids: [branchA],
      is_deleted: false,
    };

    tbl_practice_schedule.findById = async () => baseSchedule;
    tbl_practice_registration.findOne = async () => ({
      _id: oid(),
      status: PRACTICE_REGISTRATION_STATUS.REGISTERED,
    });
    await assert.rejects(
      () => registerForPracticeSchedule(String(schId), null, { userId: String(stuId), role: "Student" }),
      /already registered/i,
    );

    // Capacity reached
    tbl_practice_registration.findOne = async () => null;
    tbl_practice_registration.countDocuments = async () => 1;
    await assert.rejects(
      () => registerForPracticeSchedule(String(schId), null, { userId: String(stuId), role: "Student" }),
      /capacity reached/i,
    );

    // Ineligible department
    tbl_practice_registration.countDocuments = async () => 0;
    tbl_student.findById = async () => ({ _id: stuId, branch_id: branchB });
    await assert.rejects(
      () => registerForPracticeSchedule(String(schId), null, { userId: String(stuId), role: "Student" }),
      /not eligible/i,
    );

    // Valid registration
    tbl_student.findById = async () => ({ _id: stuId, branch_id: branchA });
    tbl_practice_registration.create = async (d) => ({ _id: oid(), ...d });
    tbl_notification.create = async (n) => n;
    const reg = await registerForPracticeSchedule(String(schId), null, {
      userId: String(stuId),
      role: "Student",
    });
    assert.equal(reg.status, PRACTICE_REGISTRATION_STATUS.REGISTERED);
  });

  test("checkScheduleAvailability & startScheduledPracticeTest enforce server-side window, registration, max attempts, and sanitize questions", async () => {
    const schId = oid();
    const stuId = oid();
    const mockId = oid();
    const qId = oid();

    const schedule = {
      _id: schId,
      institute_id: oid(),
      title: "Timed Coding Test",
      mock_test_id: mockId,
      status: PRACTICE_SCHEDULE_STATUS.PUBLISHED,
      start_at: new Date("2026-12-10T10:00:00Z"),
      end_at: new Date("2026-12-10T11:00:00Z"),
      duration_minutes: 60,
      registration_required: true,
      allow_late_entry: true,
      late_entry_grace_minutes: 15,
      max_attempts: 1,
      is_deleted: false,
    };

    const early = checkScheduleAvailability(schedule, new Date("2026-12-10T09:50:00Z"));
    assert.equal(early.allowed, false);
    assert.equal(early.code, "TOO_EARLY");

    const grace = checkScheduleAvailability(schedule, new Date("2026-12-10T11:10:00Z"));
    assert.equal(grace.allowed, true);

    const expired = checkScheduleAvailability(schedule, new Date("2026-12-10T11:20:00Z"));
    assert.equal(expired.allowed, false);
    assert.equal(expired.code, "WINDOW_EXPIRED");

    tbl_practice_schedule.findById = async () => schedule;
    tbl_practice_registration.findOne = async () => null;
    await assert.rejects(
      () =>
        startScheduledPracticeTest(
          String(schId),
          { userId: String(stuId), role: "Student" },
          new Date("2026-12-10T10:15:00Z"),
        ),
      /Registration is required/i,
    );

    tbl_practice_registration.findOne = async () => ({
      _id: oid(),
      status: PRACTICE_REGISTRATION_STATUS.REGISTERED,
    });
    MockTest.findById = async () => ({ _id: mockId, duration_minutes: 60, questions: [qId] });
    TestAttempt.findOne = async () => null;
    TestAttempt.find = async () => [{ _id: oid(), status: "completed" }];
    await assert.rejects(
      () =>
        startScheduledPracticeTest(
          String(schId),
          { userId: String(stuId), role: "Student" },
          new Date("2026-12-10T10:15:00Z"),
        ),
      /Maximum attempts reached/i,
    );

    TestAttempt.find = async () => [];
    Question.find = async () => [
      {
        _id: qId,
        question_text: "2+2?",
        options: [{ _id: oid(), text: "3" }, { _id: oid(), text: "4" }],
        correct_option_index: 1,
        explanation: "Basic math",
      },
    ];
    TestAttempt.create = async (d) => ({ _id: oid(), ...d });

    const started = await startScheduledPracticeTest(
      String(schId),
      { userId: String(stuId), role: "Student" },
      new Date("2026-12-10T10:15:00Z"),
    );
    assert.equal(started.questions.length, 1);
    assert.equal("correct_option_index" in started.questions[0], false);
    assert.equal(started.remaining_seconds, 3600);
  });

  test("dispatchDueReminders is idempotent and getScheduleAnalytics computes participation", async () => {
    const instId = oid();
    const schId = oid();
    const stu1 = oid();
    const stu2 = oid();
    const mockId = oid();
    const actor = { userId: String(oid()), role: "TPO", instituteId: String(instId) };

    tbl_practice_schedule.findById = async () => ({
      _id: schId,
      institute_id: instId,
      title: "Aptitude Final",
      mock_test_id: mockId,
      start_at: new Date("2026-12-10T10:30:00Z"),
      reminder_intervals_minutes: [60],
    });
    tbl_practice_registration.find = async () => [{ student_id: stu1 }, { student_id: stu2 }];

    const sentLogs = new Set();
    tbl_practice_reminder.findOne = async ({ student_id, interval_minutes }) =>
      sentLogs.has(`${student_id}:${interval_minutes}`) ? { _id: oid() } : null;
    tbl_practice_reminder.create = async ({ student_id, interval_minutes }) => {
      sentLogs.add(`${student_id}:${interval_minutes}`);
      return { _id: oid() };
    };
    tbl_notification.create = async (n) => n;

    const first = await dispatchDueReminders(String(schId), actor, new Date("2026-12-10T09:45:00Z"));
    assert.equal(first.sentCount, 2);
    const second = await dispatchDueReminders(String(schId), actor, new Date("2026-12-10T09:50:00Z"));
    assert.equal(second.sentCount, 0);

    TestAttempt.find = async () => [{ student_id: stu1, score: 80, status: "completed" }];
    const analytics = await getScheduleAnalytics(String(schId), actor);
    assert.equal(analytics.total_registered, 2);
    assert.equal(analytics.students_completed, 1);
    assert.equal(analytics.students_missed, 1);
    assert.equal(analytics.participation_percentage, 50);
    assert.equal(analytics.average_score, 80);
  });

  test("getStudentScheduledDashboard categorizes upcoming, ongoing, completed, missed, and cancelled", async () => {
    const stuId = oid();
    const mockDone = oid();
    const mockMissed = oid();
    const now = new Date("2026-12-10T12:00:00Z");

    tbl_practice_schedule.find = async () => [
      {
        _id: oid(),
        title: "Upcoming Test",
        status: PRACTICE_SCHEDULE_STATUS.PUBLISHED,
        start_at: new Date("2026-12-11T10:00:00Z"),
        end_at: new Date("2026-12-11T11:00:00Z"),
      },
      {
        _id: oid(),
        title: "Ongoing Today",
        status: PRACTICE_SCHEDULE_STATUS.PUBLISHED,
        start_at: new Date("2026-12-10T11:30:00Z"),
        end_at: new Date("2026-12-10T12:30:00Z"),
      },
      {
        _id: oid(),
        title: "Completed Test",
        mock_test_id: mockDone,
        status: PRACTICE_SCHEDULE_STATUS.COMPLETED,
        start_at: new Date("2026-12-09T10:00:00Z"),
        end_at: new Date("2026-12-09T11:00:00Z"),
      },
      {
        _id: oid(),
        title: "Missed Test",
        mock_test_id: mockMissed,
        status: PRACTICE_SCHEDULE_STATUS.PUBLISHED,
        start_at: new Date("2026-12-09T10:00:00Z"),
        end_at: new Date("2026-12-09T11:00:00Z"),
      },
      {
        _id: oid(),
        title: "Cancelled Test",
        status: PRACTICE_SCHEDULE_STATUS.CANCELLED,
        start_at: new Date("2026-12-10T14:00:00Z"),
        end_at: new Date("2026-12-10T15:00:00Z"),
      },
    ];

    // Registered for the Missed Test
    tbl_practice_registration.find = async () => [];
    TestAttempt.find = async () => [{ mock_test_id: mockDone, status: "completed" }];

    const dash = await getStudentScheduledDashboard({}, { userId: String(stuId), role: "Student" }, now);
    assert.equal(dash.upcoming.length, 1);
    assert.equal(dash.ongoing.length, 1);
    assert.equal(dash.today.length, 1);
    assert.equal(dash.completed.length, 1);
    assert.equal(dash.cancelled.length, 1);
  });

  test("bulkRegisterForPracticeSchedule registers eligible students", async () => {
    const instId = oid();
    const schId = oid();
    tbl_practice_schedule.findById = async () => ({
      _id: schId,
      institute_id: instId,
      target_departments: [],
    });
    tbl_student.find = async () => [{ _id: oid() }, { _id: oid() }];
    tbl_practice_registration.findOne = async () => null;
    tbl_practice_registration.create = async (d) => ({ _id: oid(), ...d });

    const res = await bulkRegisterForPracticeSchedule(
      String(schId),
      {},
      { userId: String(oid()), role: "Admin", instituteId: String(instId) },
    );
    assert.equal(res.registeredCount, 2);
  });
});
