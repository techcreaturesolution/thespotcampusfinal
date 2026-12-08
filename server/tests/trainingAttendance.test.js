import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  tbl_training_attendance,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_session,
} from "../src/modules/training/training.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_notification from "../src/modules/notifications/notification.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  exportBatchAttendanceReport,
  getBatchAttendanceSummary,
  getSessionAttendanceRoster,
  getStudentAttendanceHistory,
  markSessionAttendance,
  requestAttendanceCorrection,
  reviewAttendanceCorrection,
} from "../src/modules/training/training.service.js";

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

describe("S12-05 Training Attendance Management", () => {
  const instA = new mongoose.Types.ObjectId();
  const tpoA = new mongoose.Types.ObjectId();
  const trainerA = new mongoose.Types.ObjectId();
  const trainerOther = new mongoose.Types.ObjectId();
  const progId = new mongoose.Types.ObjectId();
  const batchId = new mongoose.Types.ObjectId();
  const sessionId = new mongoose.Types.ObjectId();
  const studentA = new mongoose.Types.ObjectId();
  const studentB = new mongoose.Types.ObjectId();

  it("loads session roster for authorized trainer, prevents unauthorized trainer, and locks attendance on submit", async () => {
    const sessionDoc = {
      _id: sessionId,
      program_id: progId,
      batch_id: batchId,
      trainer_id: trainerA,
      institute_id: instA,
      title: "Arrays & Two Pointers",
      session_date: new Date("2026-12-10"),
      status: "SCHEDULED",
      attendance_status: "NOT_STARTED",
      save: async () => {},
    };
    const batchDoc = {
      _id: batchId,
      program_id: progId,
      institute_id: instA,
      batch_name: "Batch A",
      batch_code: "BA",
      assigned_trainer_id: trainerA,
      assigned_trainer_ids: [trainerA],
    };

    const notifs = [];
    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async (n) => { notifs.push(n); return n; }],
        [tbl_training_session, "findById", () => makeChain(sessionDoc)],
        [tbl_training_batch, "findOne", () => makeChain(batchDoc)],
        [
          tbl_training_enrollment,
          "find",
          () =>
            makeChain([
              { student_id: { _id: studentA, student_name: "Alice" }, status: "ENROLLED" },
              { student_id: { _id: studentB, student_name: "Bob" }, status: "ENROLLED" },
            ]),
        ],
        [tbl_training_attendance, "find", () => makeChain([])],
        [tbl_training_attendance, "findOne", () => makeChain(null)],
        [tbl_training_attendance, "create", async (d) => ({ _id: new mongoose.Types.ObjectId(), ...d })],
      ],
      async () => {
        // Unauthorized trainer blocked
        await assert.rejects(
          () => getSessionAttendanceRoster(sessionId, { userId: trainerOther, role: "Faculty", instituteId: instA }),
          (err) => err.statusCode === 403
        );

        const roster = await getSessionAttendanceRoster(sessionId, { userId: trainerA, role: "Faculty", instituteId: instA });
        assert.equal(roster.roster.length, 2);

        // Incomplete submit rejected
        await assert.rejects(
          () =>
            markSessionAttendance(
              sessionId,
              { records: [{ student_id: studentA, status: "PRESENT" }], submit: true },
              { userId: trainerA, role: "Faculty", instituteId: instA }
            ),
          (err) => err.statusCode === 400
        );

        // Complete submit succeeds and locks session
        const sub = await markSessionAttendance(
          sessionId,
          {
            records: [
              { student_id: studentA, status: "PRESENT" },
              { student_id: studentB, status: "ABSENT" },
            ],
            submit: true,
          },
          { userId: trainerA, role: "Faculty", instituteId: instA }
        );
        assert.equal(sub.attendance_status, "SUBMITTED");
        assert.equal(notifs.length, 1); // ABSENT notification for studentB

        // Subsequent overwrite blocked once SUBMITTED
        await assert.rejects(
          () =>
            markSessionAttendance(
              sessionId,
              {
                records: [
                  { student_id: studentA, status: "ABSENT" },
                  { student_id: studentB, status: "PRESENT" },
                ],
                submit: false,
              },
              { userId: trainerA, role: "Faculty", instituteId: instA }
            ),
          (err) => err.statusCode === 409
        );
      }
    );
  });

  it("handles attendance correction workflow, percentage calculations, low-attendance monitoring, IDOR, and CSV export", async () => {
    const attId = new mongoose.Types.ObjectId();
    const corrId = new mongoose.Types.ObjectId();
    const attDoc = {
      _id: attId,
      program_id: progId,
      batch_id: batchId,
      session_id: sessionId,
      student_id: studentA,
      institute_id: instA,
      status: "ABSENT",
      correction_requests: [],
      save: async () => {},
    };

    const recordsForSummary = [
      { student_id: studentA, status: "PRESENT" },
      { student_id: studentA, status: "LATE" },
      { student_id: studentA, status: "EXCUSED" },
      { student_id: studentB, status: "ABSENT" },
    ];

    await withMocks(
      [
        [tbl_audit_log, "create", async () => ({})],
        [tbl_notification, "create", async () => ({})],
        [tbl_tpo, "findById", () => makeChain({ _id: tpoA, institute_id: instA })],
        [tbl_student, "findById", () => makeChain({ _id: studentA, institute_id: instA })],
        [
          tbl_training_attendance,
          "findById",
          () => makeChain(attDoc),
        ],
        [tbl_training_attendance, "find", () => makeChain(recordsForSummary)],
        [tbl_training_batch, "findOne", () => makeChain({ _id: batchId, batch_code: "BA", institute_id: instA })],
        [tbl_training_session, "find", () => makeChain([{ attendance_status: "SUBMITTED" }])],
        [
          tbl_training_enrollment,
          "find",
          () =>
            makeChain([
              { student_id: { _id: studentA, student_name: "Alice" } },
              { student_id: { _id: studentB, student_name: "Bob" } },
            ]),
        ],
      ],
      async () => {
        const reqRes = await requestAttendanceCorrection(
          attId,
          { requested_status: "PRESENT", reason: "Biometric glitch" },
          { userId: trainerA, role: "Faculty", instituteId: instA }
        );
        reqRes.attendance.correction_requests[0]._id = corrId;

        const revRes = await reviewAttendanceCorrection(
          attId,
          corrId,
          { decision: "APPROVED", review_remarks: "Verified with lab log" },
          { userId: tpoA, role: "TPO" }
        );
        assert.equal(revRes.attendance.status, "PRESENT");

        // Student B cannot view Student A's attendance
        await assert.rejects(
          () => getStudentAttendanceHistory(studentA, {}, { userId: studentB, role: "Student", instituteId: instA }),
          (err) => err.statusCode === 403
        );

        const stHist = await getStudentAttendanceHistory(studentA, {}, { userId: studentA, role: "Student" });
        // 2 PRESENT/LATE out of 3 non-EXCUSED? Wait: recordsForSummary has 3 records for studentA: PRESENT, LATE, EXCUSED -> eligible = 2, attended = 2 -> 100%
        assert.equal(stHist.summary.present, 1);
        assert.equal(stHist.summary.late, 1);
        assert.equal(stHist.summary.excused, 1);

        const batchSum = await getBatchAttendanceSummary(batchId, { threshold: 75 }, { userId: tpoA, role: "TPO" });
        assert.equal(batchSum.overview.low_attendance_count, 1); // Bob has 0%

        const csvRes = await exportBatchAttendanceReport(batchId, { format: "csv" }, { userId: tpoA, role: "TPO" });
        assert.equal(csvRes.format, "csv");
        assert.ok(csvRes.csv.includes("attendance_percentage"));
      }
    );
  });
});
