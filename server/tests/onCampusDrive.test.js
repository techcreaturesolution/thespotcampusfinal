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

describe("S5-02 On-Campus Drive — Validation, Service, API & Isolation", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const companyA = new mongoose.Types.ObjectId();
  const companyB = new mongoose.Types.ObjectId();
  const jobA = new mongoose.Types.ObjectId();
  const jobB = new mongoose.Types.ObjectId();
  const actorA = new mongoose.Types.ObjectId();

  function makeOnCampusPayload(overrides = {}) {
    return {
      name: "Accenture On-Campus Placement Drive",
      drive_code: "ACN-OC-2026",
      description: "On-campus hiring drive at main campus",
      drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
      company_id: String(companyA),
      job_id: String(jobA),
      start_date: "2026-12-22",
      end_date: "2026-12-22",
      start_time: "09:30",
      end_time: "16:30",
      timezone: "Asia/Kolkata",
      mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
      location: {
        venue: "Main Placement Auditorium",
        address: "Block B, Campus Road",
        city: "Ahmedabad",
      },
      maximum_candidates: 300,
      ...overrides,
    };
  }

  it("requires physical venue/address and rejects virtual-only substitute for ON_CAMPUS", () => {
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeOnCampusPayload({
            mode: PLACEMENT_DRIVE_MODES.VIRTUAL,
            location: {},
            meeting_link: "https://meet.google.com/abc-xyz",
          }),
        ),
      BadRequestError,
    );

    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeOnCampusPayload({
            mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
            location: { venue: "   ", address: "" },
          }),
        ),
      BadRequestError,
    );

    // meeting_link is optional for ON_CAMPUS + PHYSICAL
    const valid = validateCreatePlacementDrivePayload(makeOnCampusPayload());
    assert.equal(valid.drive_type, PLACEMENT_DRIVE_TYPES.ON_CAMPUS);
    assert.equal(valid.mode, PLACEMENT_DRIVE_MODES.PHYSICAL);
    assert.equal(valid.meeting_link, "");
    assert.equal(valid.location.venue, "Main Placement Auditorium");
  });

  it("creates ON_CAMPUS drive in DRAFT state with physical location and audit log", async () => {
    const auditLogs = [];
    tbl_company.findById = () => ({
      select: () => ({
        lean: async () => ({
          _id: companyA,
          company_name: "Accenture",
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
          job_title: "Associate Software Engineer",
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

    const created = await createPlacementDrive(makeOnCampusPayload(), {
      role: "TPO",
      userId: String(actorA),
      instituteId: String(instA),
    });

    assert.equal(created.drive_type, PLACEMENT_DRIVE_TYPES.ON_CAMPUS);
    assert.equal(created.status, PLACEMENT_DRIVE_STATUS.DRAFT);
    assert.equal(created.location.venue, "Main Placement Auditorium");
    assert.equal(auditLogs[0].action, "PLACEMENT_DRIVE_CREATED");
    assert.equal(auditLogs[0].new_values.drive_type, PLACEMENT_DRIVE_TYPES.ON_CAMPUS);
  });

  it("rejects cross-institute company/job, unauthorized actors, and protected field injection", async () => {
    const actor = { role: "College", userId: String(instA), instituteId: String(instA) };

    await assert.rejects(
      () =>
        createPlacementDrive(makeOnCampusPayload(), {
          role: "Student",
          userId: String(actorA),
          instituteId: String(instA),
        }),
      UnauthorizedError,
    );

    await assert.rejects(
      () =>
        createPlacementDrive(
          makeOnCampusPayload({ status: "PUBLISHED" }),
          actor,
        ),
      BadRequestError,
    );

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
      () => createPlacementDrive(makeOnCampusPayload({ company_id: String(companyB) }), actor),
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
      () => createPlacementDrive(makeOnCampusPayload({ job_id: String(jobB) }), actor),
      UnauthorizedError,
    );
  });

  it("API handler returns 201 for valid ON_CAMPUS drive creation", async () => {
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
        body: makeOnCampusPayload(),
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
    assert.equal(body.drive.drive_type, PLACEMENT_DRIVE_TYPES.ON_CAMPUS);
    assert.equal(body.drive.status, PLACEMENT_DRIVE_STATUS.DRAFT);
  });
});
