import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import { validateCreatePlacementDrivePayload } from "../src/modules/placementDrive/placementDrive.validation.js";
import { createPlacementDrive } from "../src/modules/placementDrive/placementDrive.service.js";
import { createPlacementDriveHandler } from "../src/modules/placementDrive/placementDrive.controller.js";
import {
  COMPANY_MASTER_STATUS,
  PLACEMENT_DRIVE_MODES,
  PLACEMENT_DRIVE_STATUS,
  PLACEMENT_DRIVE_TYPES,
} from "../src/utils/constants.js";
import { BadRequestError, UnauthorizedError } from "../src/errors/customErrors.js";

const origDriveCreate = PlacementDrive.create;
const origCompanyFindById = tbl_company.findById;
const origJobFindById = tbl_jobpost.findById;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  PlacementDrive.create = origDriveCreate;
  tbl_company.findById = origCompanyFindById;
  tbl_jobpost.findById = origJobFindById;
  tbl_audit_log.create = origAuditCreate;
});

describe("S5-03 Off-Campus Drive — Validation, Service, API & Isolation", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const companyA = new mongoose.Types.ObjectId();
  const companyB = new mongoose.Types.ObjectId();
  const jobA = new mongoose.Types.ObjectId();
  const jobB = new mongoose.Types.ObjectId();
  const actorA = new mongoose.Types.ObjectId();

  function makeOffCampusPayload(overrides = {}) {
    return {
      name: "Cognizant Off-Campus Drive 2026",
      drive_code: "CTS-OFF-2026",
      description: "Off-campus recruitment event at Cognizant Park",
      drive_type: PLACEMENT_DRIVE_TYPES.OFF_CAMPUS,
      company_id: String(companyA),
      job_id: String(jobA),
      start_date: "2026-12-24",
      end_date: "2026-12-25",
      start_time: "10:00",
      end_time: "17:30",
      timezone: "Asia/Kolkata",
      mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
      location: {
        venue: "Cognizant Tech Park",
        address: "Plot 42, Infocity",
        city: "Gandhinagar",
        state: "Gujarat",
      },
      maximum_candidates: 200,
      ...overrides,
    };
  }

  it("accepts OFF_CAMPUS with external location and rejects malformed/empty location or invalid type", () => {
    const valid = validateCreatePlacementDrivePayload(makeOffCampusPayload());
    assert.equal(valid.drive_type, PLACEMENT_DRIVE_TYPES.OFF_CAMPUS);
    assert.equal(valid.location.venue, "Cognizant Tech Park");
    assert.equal(valid.meeting_link, "");

    assert.throws(
      () => validateCreatePlacementDrivePayload(makeOffCampusPayload({ drive_type: "OFFCAMPUS" })),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeOffCampusPayload({ location: "invalid-string" })),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeOffCampusPayload({ location: ["bad"] })),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeOffCampusPayload({ location: { venue: "", address: "" } }),
        ),
      BadRequestError,
    );
  });

  it("creates OFF_CAMPUS drive in DRAFT state with server-derived institute_id and audit log", async () => {
    const auditLogs = [];
    tbl_company.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: companyA,
          company_name: "Cognizant",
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
          job_title: "Programmer Analyst",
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

    const created = await createPlacementDrive(makeOffCampusPayload(), {
      role: "TPO",
      userId: String(actorA),
      instituteId: String(instA),
    });

    assert.equal(created.drive_type, PLACEMENT_DRIVE_TYPES.OFF_CAMPUS);
    assert.equal(created.status, PLACEMENT_DRIVE_STATUS.DRAFT);
    assert.equal(String(created.institute_id), String(instA));
    assert.equal(created.location.city, "Gandhinagar");
    assert.equal(auditLogs[0].action, "PLACEMENT_DRIVE_CREATED");
    assert.equal(auditLogs[0].new_values.drive_type, PLACEMENT_DRIVE_TYPES.OFF_CAMPUS);
  });

  it("rejects unauthorized actors, cross-institute company/job, and protected field injection", async () => {
    const actor = { role: "College", userId: String(instA), instituteId: String(instA) };

    await assert.rejects(
      () => createPlacementDrive(makeOffCampusPayload(), null),
      UnauthorizedError,
    );
    await assert.rejects(
      () =>
        createPlacementDrive(makeOffCampusPayload(), {
          role: "Student",
          userId: String(actorA),
          instituteId: String(instA),
        }),
      UnauthorizedError,
    );

    for (const field of ["institute_id", "status", "created_by", "created_at", "updated_at"]) {
      await assert.rejects(
        () => createPlacementDrive(makeOffCampusPayload({ [field]: "forged" }), actor),
        BadRequestError,
      );
    }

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
      () => createPlacementDrive(makeOffCampusPayload({ company_id: String(companyB) }), actor),
      UnauthorizedError,
    );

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
      () => createPlacementDrive(makeOffCampusPayload({ job_id: String(jobB) }), actor),
      UnauthorizedError,
    );
  });

  it("API handler returns 201 for valid OFF_CAMPUS drive creation", async () => {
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
    PlacementDrive.create = async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc });
    tbl_audit_log.create = async (e) => e;

    let statusCode = null;
    let body = null;
    await createPlacementDriveHandler(
      {
        body: makeOffCampusPayload(),
        user: { role: "TPO", userId: String(actorA), instituteId: String(instA) },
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
    assert.equal(body.drive.drive_type, PLACEMENT_DRIVE_TYPES.OFF_CAMPUS);
    assert.equal(body.drive.status, PLACEMENT_DRIVE_STATUS.DRAFT);
  });
});
