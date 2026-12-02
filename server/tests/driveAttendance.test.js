import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  bulkMarkDriveAttendance,
  getStudentDriveAttendance,
  listDriveAttendance,
  markDriveAttendance,
  updateDriveAttendance,
} from "../src/modules/placementDrive/placementDrive.service.js";
import {
  bulkMarkDriveAttendanceHandler,
  getStudentDriveAttendanceHandler,
  listDriveAttendanceHandler,
  markDriveAttendanceHandler,
  updateDriveAttendanceHandler,
} from "../src/modules/placementDrive/placementDrive.controller.js";
import { PLACEMENT_DRIVE_MODES, PLACEMENT_DRIVE_STATUS, PLACEMENT_DRIVE_TYPES } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindOneAndUpdate = PlacementDrive.findOneAndUpdate;
const origDriveBulkWrite = PlacementDrive.bulkWrite;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.findOneAndUpdate = origDriveFindOneAndUpdate;
  PlacementDrive.bulkWrite = origDriveBulkWrite;
  tbl_audit_log.create = origAuditCreate;
});

function chainLean(value) {
  return {
    select() {
      return this;
    },
    lean: async () => value,
  };
}

describe("S5-09 Drive Attendance — Marking, Correction, Bulk, Summary & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const actorId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const stuWithdrawn = new mongoose.Types.ObjectId();
  const stuUnregistered = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(actorId), role: "TPO", instituteId: String(instA) };
  const stuActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  const baseDrive = {
    _id: driveId,
    institute_id: instA,
    company_id: companyId,
    name: "S5-09 Campus Drive",
    drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
    mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
    status: PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
    registrations: [
      { student_id: stuA, status: "REGISTERED", attendance_status: "" },
      { student_id: stuB, status: "REGISTERED", attendance_status: "" },
      { student_id: stuWithdrawn, status: "WITHDRAWN", attendance_status: "" },
    ],
    is_deleted: false,
  };

  it("marks attendance for registered student, blocks duplicates, unregistered, withdrawn, and student actors", async () => {
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    // Student cannot mark attendance
    await assert.rejects(
      () =>
        markDriveAttendance(String(driveId), String(stuA), { attendance_status: "PRESENT" }, stuActorA),
      (err) => err instanceof UnauthorizedError,
    );

    // Invalid status rejected
    await assert.rejects(
      () =>
        markDriveAttendance(String(driveId), String(stuA), { attendance_status: "UNKNOWN" }, tpoActor),
      (err) => err instanceof BadRequestError,
    );

    // DRAFT / CANCELLED drive blocks attendance
    PlacementDrive.findOne = () =>
      chainLean({ ...baseDrive, status: PLACEMENT_DRIVE_STATUS.CANCELLED });
    await assert.rejects(
      () =>
        markDriveAttendance(String(driveId), String(stuA), { attendance_status: "PRESENT" }, tpoActor),
      (err) => err instanceof BadRequestError && /CANCELLED/i.test(err.message),
    );

    // Unregistered and WITHDRAWN students rejected
    PlacementDrive.findOne = () => chainLean(baseDrive);
    await assert.rejects(
      () =>
        markDriveAttendance(
          String(driveId),
          String(stuUnregistered),
          { attendance_status: "PRESENT" },
          tpoActor,
        ),
      (err) => err instanceof BadRequestError && /not registered/i.test(err.message),
    );
    await assert.rejects(
      () =>
        markDriveAttendance(
          String(driveId),
          String(stuWithdrawn),
          { attendance_status: "PRESENT" },
          tpoActor,
        ),
      (err) => err instanceof BadRequestError && /WITHDRAWN/i.test(err.message),
    );

    // Valid mark succeeds
    PlacementDrive.findOneAndUpdate = async () => baseDrive;
    const res = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await markDriveAttendanceHandler(
      {
        params: { id: String(driveId) },
        user: tpoActor,
        body: { studentId: String(stuA), attendance_status: "PRESENT" },
      },
      res,
    );
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.attendance.attendance_status, "PRESENT");
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_ATTENDANCE_MARKED");

    // Duplicate mark blocked with ConflictError
    PlacementDrive.findOne = () =>
      chainLean({
        ...baseDrive,
        registrations: [{ student_id: stuA, status: "REGISTERED", attendance_status: "PRESENT" }],
      });
    await assert.rejects(
      () =>
        markDriveAttendance(String(driveId), String(stuA), { attendance_status: "PRESENT" }, tpoActor),
      (err) => err instanceof ConflictError,
    );
  });

  it("supports attendance correction with mandatory reason and audit log", async () => {
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    PlacementDrive.findOne = () =>
      chainLean({
        ...baseDrive,
        registrations: [{ student_id: stuA, status: "REGISTERED", attendance_status: "PRESENT" }],
      });

    // Missing correction reason rejected when changing recorded attendance
    await assert.rejects(
      () =>
        updateDriveAttendance(
          String(driveId),
          String(stuA),
          { attendance_status: "LATE" },
          tpoActor,
        ),
      (err) => err instanceof BadRequestError && /reason/i.test(err.message),
    );

    PlacementDrive.findOneAndUpdate = async () => baseDrive;
    const res = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await updateDriveAttendanceHandler(
      {
        params: { id: String(driveId), studentId: String(stuA) },
        user: tpoActor,
        body: { attendance_status: "LATE", reason: "Arrived 15 mins after check-in" },
      },
      res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.attendance.previous_status, "PRESENT");
    assert.equal(res.body.attendance.attendance_status, "LATE");
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_ATTENDANCE_CORRECTED");
  });

  it("processes bulk attendance with partial failure reporting, summary metrics, and IDOR/tenant isolation", async () => {
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    PlacementDrive.findOne = () =>
      chainLean({
        ...baseDrive,
        registrations: [
          { student_id: stuA, status: "REGISTERED", attendance_status: "PRESENT" },
          { student_id: stuB, status: "REGISTERED", attendance_status: "" },
          { student_id: stuWithdrawn, status: "WITHDRAWN", attendance_status: "" },
        ],
      });

    let bulkOps = [];
    PlacementDrive.bulkWrite = async (ops) => {
      bulkOps = ops;
      return { modifiedCount: ops.length };
    };

    const bulkRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await bulkMarkDriveAttendanceHandler(
      {
        params: { id: String(driveId) },
        user: tpoActor,
        body: {
          entries: [
            { studentId: String(stuB), attendance_status: "PRESENT" },
            { studentId: String(stuB), attendance_status: "ABSENT" }, // duplicate in request
            { studentId: String(stuA), attendance_status: "ABSENT" }, // already marked
            { studentId: String(stuWithdrawn), attendance_status: "PRESENT" }, // withdrawn
            { studentId: "bad-id", attendance_status: "PRESENT" }, // invalid
          ],
        },
      },
      bulkRes,
    );
    assert.equal(bulkRes.statusCode, 200);
    assert.equal(bulkRes.body.marked_count, 1);
    assert.equal(bulkRes.body.already_marked_count, 1);
    assert.equal(bulkRes.body.not_registered_count, 1);
    assert.equal(bulkRes.body.duplicate_in_request_count, 1);
    assert.equal(bulkRes.body.invalid_student_count, 1);
    assert.equal(bulkOps.length, 1);
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_BULK_ATTENDANCE_MARKED");

    // Summary & listDriveAttendance
    const listRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await listDriveAttendanceHandler(
      { params: { id: String(driveId) }, user: tpoActor, query: {} },
      listRes,
    );
    assert.equal(listRes.statusCode, 200);
    assert.equal(listRes.body.summary.total_registered, 2);
    assert.equal(listRes.body.summary.present_count, 1);
    assert.equal(listRes.body.summary.participation_percentage, 50);

    // Student can view own attendance, blocked from viewing another student's attendance (IDOR)
    const ownRes = {
      statusCode: null,
      body: null,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.body = payload;
        return this;
      },
    };
    await getStudentDriveAttendanceHandler(
      { params: { id: String(driveId), studentId: String(stuA) }, user: stuActorA },
      ownRes,
    );
    assert.equal(ownRes.statusCode, 200);
    assert.equal(ownRes.body.attendance.attendance_status, "PRESENT");

    await assert.rejects(
      () => getStudentDriveAttendance(String(driveId), String(stuB), stuActorA),
      (err) => err instanceof UnauthorizedError,
    );

    // Cross-institute TPO blocked
    PlacementDrive.findOne = () => chainLean(null);
    await assert.rejects(
      () =>
        listDriveAttendance(String(driveId), {
          userId: String(actorId),
          role: "TPO",
          instituteId: String(instB),
        }),
      (err) => err instanceof NotFoundError,
    );
  });
});
