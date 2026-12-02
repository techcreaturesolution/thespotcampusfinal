import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  createPlacementDrive,
  getPlacementDriveById,
  listPlacementDrives,
} from "../src/modules/placementDrive/placementDrive.service.js";
import { createPlacementDriveHandler } from "../src/modules/placementDrive/placementDrive.controller.js";
import { up as runDriveMigration } from "../src/migrations/015_placement_drive_indexes.js";
import {
  COMPANY_MASTER_STATUS,
  PLACEMENT_DRIVE_MODES,
  PLACEMENT_DRIVE_STATUS,
  PLACEMENT_DRIVE_TYPES,
} from "../src/utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../src/errors/customErrors.js";

const origDriveCreate = PlacementDrive.create;
const origDriveFind = PlacementDrive.find;
const origDriveCount = PlacementDrive.countDocuments;
const origDriveFindOne = PlacementDrive.findOne;
const origDriveSyncIndexes = PlacementDrive.syncIndexes;
const origCompanyFindById = tbl_company.findById;
const origJobFindById = tbl_jobpost.findById;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  PlacementDrive.create = origDriveCreate;
  PlacementDrive.find = origDriveFind;
  PlacementDrive.countDocuments = origDriveCount;
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.syncIndexes = origDriveSyncIndexes;
  tbl_company.findById = origCompanyFindById;
  tbl_jobpost.findById = origJobFindById;
  tbl_audit_log.create = origAuditCreate;
});

describe("S5-01 PlacementDrive Integration — Service, Controller, Isolation, Audit & Migration", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const companyA = new mongoose.Types.ObjectId();
  const companyB = new mongoose.Types.ObjectId();
  const jobA = new mongoose.Types.ObjectId();
  const jobB = new mongoose.Types.ObjectId();
  const actorA = new mongoose.Types.ObjectId();

  const validPayload = {
    name: "Infosys Pool Drive 2026",
    drive_code: "INFY-2026",
    description: "Pool campus drive",
    drive_type: PLACEMENT_DRIVE_TYPES.POOL,
    company_id: String(companyA),
    job_id: String(jobA),
    start_date: "2026-12-20",
    end_date: "2026-12-21",
    start_time: "09:00",
    end_time: "18:00",
    timezone: "Asia/Kolkata",
    mode: PLACEMENT_DRIVE_MODES.HYBRID,
    location: { venue: "Auditorium 1" },
    meeting_link: "https://meet.google.com/pool-drive",
    maximum_candidates: 400,
  };

  it("creates a DRAFT placement drive with server-derived institute_id, actor, and audit log", async () => {
    const auditLogs = [];
    tbl_company.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: companyA,
          company_name: "Infosys",
          lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
          is_deleted: false,
          institute_id: instA,
        }),
      }),
    });
    tbl_jobpost.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: jobA,
          job_title: "Systems Engineer",
          job_company_id: companyA,
          institute_id: instA,
          is_deleted: false,
        }),
      }),
    });
    PlacementDrive.create = async (doc) => ({
      _id: new mongoose.Types.ObjectId(),
      ...doc,
      toObject() {
        return this;
      },
    });
    tbl_audit_log.create = async (entry) => {
      auditLogs.push(entry);
      return entry;
    };

    const created = await createPlacementDrive(validPayload, {
      role: "TPO",
      userId: String(actorA),
      instituteId: String(instA),
    });

    assert.equal(created.status, PLACEMENT_DRIVE_STATUS.DRAFT);
    assert.equal(String(created.institute_id), String(instA));
    assert.equal(String(created.created_by), String(actorA));
    assert.equal(created.created_by_role, "TPO");
    assert.equal(auditLogs.length, 1);
    assert.equal(auditLogs[0].action, "PLACEMENT_DRIVE_CREATED");
    assert.equal(String(auditLogs[0].institute_id), String(instA));
  });

  it("enforces authorization and rejects Student, Company, Recruiter, and unauthenticated actors", async () => {
    for (const badActor of [
      null,
      { role: "Student", userId: String(actorA), instituteId: String(instA) },
      { role: "Company", userId: String(actorA) },
      { role: "Recruiter", userId: String(actorA) },
    ]) {
      await assert.rejects(
        () => createPlacementDrive(validPayload, badActor),
        UnauthorizedError,
      );
    }
  });

  it("enforces institute isolation for companies/jobs and rejects inactive/missing entities", async () => {
    const actor = { role: "College", userId: String(instA), instituteId: String(instA) };

    // Cross-institute company
    tbl_company.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: companyB,
          lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
          is_deleted: false,
          institute_id: instB,
        }),
      }),
    });
    await assert.rejects(
      () => createPlacementDrive({ ...validPayload, company_id: String(companyB) }, actor),
      UnauthorizedError,
    );

    // Suspended company
    tbl_company.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: companyA,
          lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED,
          is_deleted: false,
          institute_id: instA,
        }),
      }),
    });
    await assert.rejects(() => createPlacementDrive(validPayload, actor), BadRequestError);

    // Missing company
    tbl_company.findById = () => ({ select: () => ({ lean: async () => null }) });
    await assert.rejects(() => createPlacementDrive(validPayload, actor), NotFoundError);

    // Cross-institute job
    tbl_company.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: companyA,
          lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
          is_deleted: false,
          institute_id: instA,
        }),
      }),
    });
    tbl_jobpost.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: jobB,
          job_company_id: companyA,
          institute_id: instB,
          is_deleted: false,
        }),
      }),
    });
    await assert.rejects(
      () => createPlacementDrive({ ...validPayload, job_id: String(jobB) }, actor),
      UnauthorizedError,
    );
  });

  it("handles duplicate drive_code (11000) as ConflictError and wires controller + read scoping + migration", async () => {
    tbl_company.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: companyA,
          lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
          is_deleted: false,
          institute_id: instA,
        }),
      }),
    });
    tbl_jobpost.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: jobA,
          job_company_id: companyA,
          institute_id: instA,
          is_deleted: false,
        }),
      }),
    });
    PlacementDrive.create = async () => {
      const err = new Error("Duplicate drive_code");
      err.code = 11000;
      throw err;
    };

    await assert.rejects(
      () =>
        createPlacementDrive(validPayload, {
          role: "College",
          userId: String(instA),
          instituteId: String(instA),
        }),
      ConflictError,
    );

    // Controller 201 test
    PlacementDrive.create = async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc });
    let statusCode = null;
    let body = null;
    await createPlacementDriveHandler(
      {
        body: validPayload,
        user: { role: "College", userId: String(instA), instituteId: String(instA) },
      },
      {
        status(code) {
          statusCode = code;
          return this;
        },
        json(payload) {
          body = payload;
        },
      },
    );
    assert.equal(statusCode, 201);
    assert.equal(body.drive.status, PLACEMENT_DRIVE_STATUS.DRAFT);

    // Read scoping
    let capturedFilter = null;
    PlacementDrive.find = (filter) => {
      capturedFilter = filter;
      return {
        populate: () => ({
          populate: () => ({
            sort: () => ({
              skip: () => ({
                limit: () => ({ lean: async () => [] }),
              }),
            }),
          }),
        }),
      };
    };
    PlacementDrive.countDocuments = async () => 0;
    await listPlacementDrives({ role: "TPO", userId: String(actorA), instituteId: String(instA) });
    assert.equal(String(capturedFilter.institute_id), String(instA));

    PlacementDrive.findOne = () => ({
      populate: () => ({
        populate: () => ({ lean: async () => null }),
      }),
    });
    await assert.rejects(
      () =>
        getPlacementDriveById(String(new mongoose.Types.ObjectId()), {
          role: "TPO",
          userId: String(actorA),
          instituteId: String(instB),
        }),
      NotFoundError,
    );

    // Migration 015
    let synced = false;
    PlacementDrive.syncIndexes = async () => {
      synced = true;
    };
    await runDriveMigration();
    assert.equal(synced, true);
  });
});
