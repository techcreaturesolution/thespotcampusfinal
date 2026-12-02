import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  addDriveStage,
  deleteDriveStage,
  getCandidateStageHistory,
  getDriveStages,
  reorderDriveStages,
  updateDriveCandidateStage,
  updateDriveStage,
} from "../src/modules/placementDrive/placementDrive.service.js";
import {
  addDriveStageHandler,
  deleteDriveStageHandler,
  getCandidateStageHistoryHandler,
  getDriveStagesHandler,
  reorderDriveStagesHandler,
  updateDriveStageHandler,
} from "../src/modules/placementDrive/placementDrive.controller.js";
import { PLACEMENT_DRIVE_MODES, PLACEMENT_DRIVE_STATUS, PLACEMENT_DRIVE_TYPES } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindOneAndUpdate = PlacementDrive.findOneAndUpdate;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.findOneAndUpdate = origDriveFindOneAndUpdate;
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

describe("S5-10 Configurable Recruitment Stages — Config, Ordering, Attendance Gate, History & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const actorId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const stage1Id = new mongoose.Types.ObjectId();
  const stage2Id = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(actorId), role: "TPO", instituteId: String(instA) };
  const stuActorA = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  function makeDrive(overrides = {}) {
    return {
      _id: driveId,
      institute_id: instA,
      company_id: companyId,
      name: "S5-10 Configurable Drive",
      drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
      mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
      status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
      recruitment_stages: [
        {
          stage_id: stage1Id,
          name: "Screening",
          key: "SCREENING",
          order: 1,
          type: "SCREENING",
          active: true,
          requires_attendance: false,
        },
        {
          stage_id: stage2Id,
          name: "Technical Interview",
          key: "TECHNICAL_INTERVIEW",
          order: 2,
          type: "TECHNICAL_INTERVIEW",
          active: true,
          requires_attendance: true,
        },
      ],
      registrations: [
        {
          student_id: stuA,
          status: "REGISTERED",
          attendance_status: "PRESENT",
          current_stage: "Screening",
          current_stage_id: stage1Id,
          outcome: "PENDING",
          stage_history: [
            {
              stage_id: stage1Id,
              stage_name: "Screening",
              stage_key: "SCREENING",
              previous_stage: "",
              outcome: "PASSED",
              timestamp: new Date(),
            },
          ],
        },
        {
          student_id: stuB,
          status: "REGISTERED",
          attendance_status: "",
          current_stage: "Screening",
          current_stage_id: stage1Id,
          outcome: "PENDING",
          stage_history: [],
        },
      ],
      is_deleted: false,
      ...overrides,
    };
  }

  it("supports creating, updating, reordering, and safe deactivation/deletion of stages with audit logs", async () => {
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    const drive = makeDrive();
    PlacementDrive.findOne = () => chainLean(drive);
    PlacementDrive.findOneAndUpdate = async () => drive;

    // 1. Add stage
    const addRes = {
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
    await addDriveStageHandler(
      {
        params: { id: String(driveId) },
        user: tpoActor,
        body: { name: "HR Interview", type: "HR_INTERVIEW" },
      },
      addRes,
    );
    assert.equal(addRes.statusCode, 201);
    assert.equal(addRes.body.stages.length, 3);
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_STAGE_CREATED");

    // 2. Duplicate stage rejected
    await assert.rejects(
      () => addDriveStage(String(driveId), { name: "Screening" }, tpoActor),
      (err) => err instanceof ConflictError,
    );

    // 3. Update stage
    const updRes = {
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
    await updateDriveStageHandler(
      {
        params: { id: String(driveId), stageId: String(stage2Id) },
        user: tpoActor,
        body: { name: "Tech Panel Round" },
      },
      updRes,
    );
    assert.equal(updRes.statusCode, 200);
    assert.equal(updRes.body.stage.name, "Tech Panel Round");

    // 4. Reorder stages
    const reoRes = {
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
    await reorderDriveStagesHandler(
      {
        params: { id: String(driveId) },
        user: tpoActor,
        body: { stageIds: [String(stage2Id), String(stage1Id)] },
      },
      reoRes,
    );
    assert.equal(reoRes.statusCode, 200);
    assert.equal(reoRes.body.stages[0].order, 1);
    assert.equal(String(reoRes.body.stages[0].stage_id), String(stage2Id));

    // Invalid permutation rejected
    await assert.rejects(
      () => reorderDriveStages(String(driveId), [String(stage1Id)], tpoActor),
      (err) => err instanceof BadRequestError,
    );

    // 5. Delete referenced stage -> deactivates instead of erasing history
    const delRes = {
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
    await deleteDriveStageHandler(
      { params: { id: String(driveId), stageId: String(stage1Id) }, user: tpoActor },
      delRes,
    );
    assert.equal(delRes.statusCode, 200);
    assert.equal(delRes.body.action, "DEACTIVATED");
  });

  it("enforces configured stage validation, S5-09 attendance prerequisite, rejection lock, and stage history", async () => {
    tbl_audit_log.create = async (doc) => doc;
    const drive = makeDrive();
    PlacementDrive.findOne = () => chainLean(drive);

    // 1. Unconfigured stage rejected
    await assert.rejects(
      () =>
        updateDriveCandidateStage(
          String(driveId),
          String(stuA),
          { stage: "Nonexistent Round" },
          tpoActor,
        ),
      (err) => err instanceof BadRequestError && /not configured/i.test(err.message),
    );

    // 2. S5-09 Attendance prerequisite enforced (stuB has no attendance)
    await assert.rejects(
      () =>
        updateDriveCandidateStage(
          String(driveId),
          String(stuB),
          { stage: "Technical Interview" },
          tpoActor,
        ),
      (err) => err instanceof BadRequestError && /Attendance/i.test(err.message),
    );

    // 3. stuA (PRESENT) advances to Technical Interview and records stage_history
    let pushedHistory = null;
    PlacementDrive.findOneAndUpdate = async (_f, update) => {
      pushedHistory = update.$push["registrations.$.stage_history"];
      return drive;
    };

    const moved = await updateDriveCandidateStage(
      String(driveId),
      String(stuA),
      { stage: "Technical Interview", stage_outcome: "PASSED", reason: "Cleared coding round" },
      tpoActor,
    );
    assert.equal(moved.current_stage, "Technical Interview");
    assert.equal(moved.stage_outcome, "PASSED");
    assert.equal(pushedHistory.previous_stage, "Screening");

    // 4. REJECTED candidate cannot progress without override
    PlacementDrive.findOne = () =>
      chainLean(
        makeDrive({
          registrations: [
            {
              student_id: stuA,
              status: "REJECTED",
              outcome: "REJECTED",
              attendance_status: "PRESENT",
              current_stage: "Screening",
            },
          ],
        }),
      );
    await assert.rejects(
      () =>
        updateDriveCandidateStage(
          String(driveId),
          String(stuA),
          { stage: "Technical Interview" },
          tpoActor,
        ),
      (err) => err instanceof BadRequestError && /REJECTED/i.test(err.message),
    );
  });

  it("enforces RBAC, IDOR protection, and institute isolation across stage endpoints", async () => {
    const drive = makeDrive();
    PlacementDrive.findOne = () => chainLean(drive);

    // Student cannot configure stages or change own stage
    await assert.rejects(
      () => addDriveStage(String(driveId), { name: "Bypass Round" }, stuActorA),
      (err) => err instanceof UnauthorizedError,
    );
    await assert.rejects(
      () => updateDriveStage(String(driveId), String(stage1Id), { name: "Hack" }, stuActorA),
      (err) => err instanceof UnauthorizedError,
    );
    await assert.rejects(
      () => deleteDriveStage(String(driveId), String(stage1Id), stuActorA),
      (err) => err instanceof UnauthorizedError,
    );
    await assert.rejects(
      () =>
        updateDriveCandidateStage(
          String(driveId),
          String(stuA),
          { stage: "Technical Interview" },
          stuActorA,
        ),
      (err) => err instanceof UnauthorizedError,
    );

    // Student can view active stages and own stage history, but NOT another student's history (IDOR)
    const stagesRes = {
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
    await getDriveStagesHandler({ params: { id: String(driveId) }, user: stuActorA }, stagesRes);
    assert.equal(stagesRes.statusCode, 200);
    assert.equal(stagesRes.body.stages.length, 2);

    const histRes = {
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
    await getCandidateStageHistoryHandler(
      { params: { id: String(driveId), studentId: String(stuA) }, user: stuActorA },
      histRes,
    );
    assert.equal(histRes.statusCode, 200);
    assert.equal(histRes.body.history.length, 1);

    await assert.rejects(
      () => getCandidateStageHistory(String(driveId), String(stuB), stuActorA),
      (err) => err instanceof UnauthorizedError,
    );

    // Cross-institute TPO blocked
    PlacementDrive.findOne = () => chainLean(null);
    await assert.rejects(
      () =>
        getDriveStages(String(driveId), {
          userId: String(actorId),
          role: "TPO",
          instituteId: String(instB),
        }),
      (err) => err instanceof NotFoundError,
    );
  });
});
