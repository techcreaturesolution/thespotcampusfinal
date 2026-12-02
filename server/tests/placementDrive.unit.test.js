import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import { validateCreatePlacementDrivePayload } from "../src/modules/placementDrive/placementDrive.validation.js";
import {
  PLACEMENT_DRIVE_MODES,
  PLACEMENT_DRIVE_STATUS,
  PLACEMENT_DRIVE_TYPES,
} from "../src/utils/constants.js";
import { BadRequestError } from "../src/errors/customErrors.js";

describe("S5-01 PlacementDrive Model & Validation Unit Tests", () => {
  const validCompanyId = new mongoose.Types.ObjectId().toString();
  const validJobId = new mongoose.Types.ObjectId().toString();

  function makeValidPayload(overrides = {}) {
    return {
      name: "TCS Campus Recruitment Drive 2026",
      drive_code: "tcs-2026-01",
      description: "Annual campus hiring drive for B.Tech CSE/IT.",
      drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
      company_id: validCompanyId,
      job_id: validJobId,
      start_date: "2026-12-15",
      end_date: "2026-12-16",
      start_time: "09:30",
      end_time: "17:00",
      timezone: "Asia/Kolkata",
      mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
      location: { venue: "Main Auditorium", address: "Block A, Campus" },
      maximum_candidates: 250,
      ...overrides,
    };
  }

  it("declares expected schema defaults, enums, and query/unique indexes", () => {
    assert.equal(PlacementDrive.schema.path("status").defaultValue, PLACEMENT_DRIVE_STATUS.DRAFT);
    assert.equal(PlacementDrive.schema.path("institute_id").isRequired, true);
    assert.equal(PlacementDrive.schema.path("company_id").isRequired, true);

    const indexes = PlacementDrive.schema.indexes();
    assert.ok(
      indexes.find(([f]) => f.institute_id === 1 && f.status === 1 && f.start_date === -1),
      "Expected (institute_id, status, start_date) index",
    );
    assert.ok(
      indexes.find(([f]) => f.institute_id === 1 && f.company_id === 1 && f.status === 1),
      "Expected (institute_id, company_id, status) index",
    );
    assert.ok(
      indexes.find(([f]) => f.institute_id === 1 && f.drive_type === 1 && f.start_date === -1),
      "Expected (institute_id, drive_type, start_date) index",
    );
    assert.ok(
      indexes.find(([f, o]) => f.institute_id === 1 && f.drive_code === 1 && o?.unique === true),
      "Expected unique partial index on (institute_id, drive_code)",
    );
  });

  it("validates valid PHYSICAL and VIRTUAL drive payloads cleanly", () => {
    const physical = validateCreatePlacementDrivePayload(makeValidPayload());
    assert.equal(physical.drive_code, "TCS-2026-01");
    assert.equal(physical.drive_type, "ON_CAMPUS");
    assert.equal(physical.mode, "PHYSICAL");
    assert.equal(physical.maximum_candidates, 250);
    assert.deepEqual(physical.job_ids, [validJobId]);

    const virtual = validateCreatePlacementDrivePayload(
      makeValidPayload({
        drive_type: PLACEMENT_DRIVE_TYPES.VIRTUAL,
        mode: PLACEMENT_DRIVE_MODES.VIRTUAL,
        location: {},
        meeting_link: "https://meet.google.com/abc-defg-hij",
        job_id: undefined,
      }),
    );
    assert.equal(virtual.drive_type, "VIRTUAL");
    assert.equal(virtual.job_id, null);
    assert.deepEqual(virtual.job_ids, []);
  });

  it("rejects protected server-managed fields", () => {
    for (const field of ["institute_id", "college_id", "status", "created_by", "created_at", "is_deleted"]) {
      assert.throws(
        () => validateCreatePlacementDrivePayload(makeValidPayload({ [field]: "tampered" })),
        BadRequestError,
      );
    }
  });

  it("rejects invalid drive_type, mode, schedule, timezone, URL, capacity, and IDs", () => {
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeValidPayload({ drive_type: "INVALID" })),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeValidPayload({ mode: "TELEPORT" })),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeValidPayload({ drive_type: "VIRTUAL", mode: "PHYSICAL" }),
        ),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeValidPayload({ start_date: "2026-12-20", end_date: "2026-12-19" }),
        ),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeValidPayload({ start_date: "2026-02-30", end_date: "2026-03-01" }),
        ),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeValidPayload({
            start_date: "2026-12-15",
            end_date: "2026-12-15",
            start_time: "14:00",
            end_time: "14:00",
          }),
        ),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeValidPayload({ timezone: "Mars/Olympus" })),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeValidPayload({ location: { venue: "", address: "" } }),
        ),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeValidPayload({
            drive_type: "VIRTUAL",
            mode: "VIRTUAL",
            meeting_link: "javascript:alert(1)",
          }),
        ),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeValidPayload({ maximum_candidates: 0 })),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeValidPayload({ maximum_candidates: 12.5 })),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeValidPayload({ company_id: "bad-id" })),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeValidPayload({ job_id: "bad-id" })),
      BadRequestError,
    );
  });
});
