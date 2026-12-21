import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildPlacementDrivePayload,
  canCreatePlacementDrive,
  filterJobsByCompany,
  getStudentDriveRegistrationAction,
  validatePlacementDriveForm,
} from "../src/utils/placementDriveValidation.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_ROOT = path.resolve(__dirname, "..");

describe("S5-01 Client Placement Drive Validation & UI Wiring", () => {
  it("canCreatePlacementDrive grants access only to TPO", () => {
    assert.equal(canCreatePlacementDrive("TPO"), true);
    assert.equal(canCreatePlacementDrive("TPO / Placement Officer"), true);
    assert.equal(canCreatePlacementDrive("Admin"), false);
    assert.equal(canCreatePlacementDrive("College"), false);
    assert.equal(canCreatePlacementDrive("Student"), false);
    assert.equal(canCreatePlacementDrive("Company"), false);
    assert.equal(canCreatePlacementDrive("Recruiter"), false);
  });

  it("validatePlacementDriveForm validates required fields, dates, times, mode, and capacity", () => {
    const valid = validatePlacementDriveForm({
      name: "Wipro Campus Drive 2026",
      drive_code: "wipro-2026",
      drive_type: "ON_CAMPUS",
      company_id: "comp1",
      start_date: "2026-12-20",
      end_date: "2026-12-21",
      start_time: "09:30",
      end_time: "17:00",
      timezone: "Asia/Kolkata",
      mode: "PHYSICAL",
      venue: "Main Hall",
      maximum_candidates: "150",
    });
    assert.equal(valid.valid, true);

    const badDates = validatePlacementDriveForm({
      name: "Wipro",
      drive_type: "VIRTUAL",
      company_id: "comp1",
      start_date: "2026-12-21",
      end_date: "2026-12-20",
      start_time: "09:30",
      end_time: "17:00",
      timezone: "Asia/Kolkata",
      mode: "PHYSICAL",
      meeting_link: "bad-url",
      maximum_candidates: "0",
    });
    assert.equal(badDates.valid, false);
    assert.ok(badDates.fieldErrors.end_date);
    assert.ok(badDates.fieldErrors.mode);
    assert.ok(badDates.fieldErrors.maximum_candidates);

    const onCampusVirtualRejected = validatePlacementDriveForm({
      name: "On-Campus Drive",
      drive_type: "ON_CAMPUS",
      company_id: "comp1",
      start_date: "2026-12-20",
      end_date: "2026-12-20",
      start_time: "09:30",
      end_time: "17:00",
      timezone: "Asia/Kolkata",
      mode: "VIRTUAL",
      meeting_link: "https://meet.google.com/abc",
    });
    assert.equal(onCampusVirtualRejected.valid, false);
    assert.ok(onCampusVirtualRejected.fieldErrors.mode);
    assert.equal(onCampusVirtualRejected.fieldErrors.meeting_link, undefined);

    const offCampusValid = validatePlacementDriveForm({
      name: "Off-Campus Drive",
      drive_type: "OFF_CAMPUS",
      company_id: "comp1",
      start_date: "2026-12-24",
      end_date: "2026-12-25",
      start_time: "10:00",
      end_time: "17:00",
      timezone: "Asia/Kolkata",
      mode: "PHYSICAL",
      venue: "External Tech Park",
    });
    assert.equal(offCampusValid.valid, true);

    const virtualValid = validatePlacementDriveForm({
      name: "Virtual Drive 2026",
      drive_type: "VIRTUAL",
      company_id: "comp1",
      start_date: "2026-12-26",
      end_date: "2026-12-27",
      registration_deadline: "2026-12-25",
      start_time: "10:00",
      end_time: "18:00",
      timezone: "Asia/Kolkata",
      mode: "VIRTUAL",
      virtual_platform: "Google Meet",
      meeting_link: "https://meet.google.com/virt-01",
      assessment_link: "https://hackerrank.com/test/1",
    });
    assert.equal(virtualValid.valid, true);

    const virtualBadDeadline = validatePlacementDriveForm({
      name: "Virtual Drive 2026",
      drive_type: "VIRTUAL",
      company_id: "comp1",
      start_date: "2026-12-26",
      end_date: "2026-12-27",
      registration_deadline: "2026-12-29",
      start_time: "10:00",
      end_time: "18:00",
      timezone: "Asia/Kolkata",
      mode: "VIRTUAL",
      meeting_link: "https://meet.google.com/virt-01",
    });
    assert.equal(virtualBadDeadline.valid, false);
    assert.ok(virtualBadDeadline.fieldErrors.registration_deadline);
  });

  it("buildPlacementDrivePayload supports POOL recruitment_stages_text cleanly", () => {
    const poolPayload = buildPlacementDrivePayload({
      name: "Mega Pool Drive",
      drive_type: "POOL",
      company_id: "comp1",
      start_date: "2026-12-28",
      end_date: "2026-12-29",
      start_time: "09:00",
      end_time: "18:00",
      timezone: "Asia/Kolkata",
      mode: "PHYSICAL",
      venue: "Auditorium",
      recruitment_stages_text: "Online Assessment, Technical Round, HR Round",
    });
    assert.deepEqual(poolPayload.recruitment_stages, [
      "Online Assessment",
      "Technical Round",
      "HR Round",
    ]);
  });

  it("buildPlacementDrivePayload omits server-controlled fields and normalizes drive_code", () => {
    const payload = buildPlacementDrivePayload({
      name: "  Wipro Drive  ",
      drive_code: " wip-01 ",
      drive_type: "VIRTUAL",
      company_id: "comp1",
      start_date: "2026-12-20",
      end_date: "2026-12-20",
      start_time: "10:00",
      end_time: "12:00",
      timezone: "Asia/Kolkata",
      mode: "VIRTUAL",
      meeting_link: "https://meet.google.com/wip-01",
      maximum_candidates: "200",
    });
    assert.equal(payload.drive_code, "WIP-01");
    assert.equal(payload.maximum_candidates, 200);
    assert.equal("institute_id" in payload, false);
    assert.equal("status" in payload, false);
  });

  it("PlacementDrives page, App routes, and DashboardLayout sidebar are wired without college_id", () => {
    const pageSrc = fs.readFileSync(
      path.join(CLIENT_ROOT, "src/common/pages/PlacementDrives.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(CLIENT_ROOT, "src/App.jsx"), "utf8");
    const layoutSrc = fs.readFileSync(
      path.join(CLIENT_ROOT, "src/common/pages/DashboardLayout.jsx"),
      "utf8",
    );

    assert.match(pageSrc, /\/placement-drives/);
    assert.match(pageSrc, /\/virtual-access/);
    assert.match(pageSrc, /\/candidates/);
    assert.match(pageSrc, /\/companies\/.*\/jobs/);
    assert.match(pageSrc, /\/withdraw/);
    assert.match(pageSrc, /\/my-registrations/);
    assert.match(pageSrc, /\/my-invitations/);
    assert.match(pageSrc, /\/invitations\/bulk/);
    assert.match(pageSrc, /\/invitations\/decline/);
    assert.match(pageSrc, /\/attendance\/bulk/);
    assert.match(pageSrc, /Mark All Present/);
    assert.match(pageSrc, /\/stages\/reorder/);
    assert.match(pageSrc, /Configured Recruitment Stages/);
    assert.match(pageSrc, /\/calendar\/feed/);
    assert.match(pageSrc, /\/calendar\/export/);
    assert.match(pageSrc, /\/notifications/);
    assert.match(pageSrc, /\/notifications\/preferences/);
    assert.match(pageSrc, /ApplyResumeModal/);
    assert.match(pageSrc, /placementDriveId/);
    assert.match(pageSrc, /Apply to Job/);

    assert.equal(getStudentDriveRegistrationAction({ status: "CANCELLED" }).label, "Drive Cancelled");
    assert.equal(getStudentDriveRegistrationAction({ status: "COMPLETED" }).label, "Registration Closed");
    assert.equal(
      getStudentDriveRegistrationAction({ status: "PUBLISHED", my_registration: { status: "INVITED" } }).label,
      "Accept Invite & Register",
    );
    assert.equal(
      getStudentDriveRegistrationAction({ status: "PUBLISHED", my_registration: { status: "REGISTERED" } }).canWithdraw,
      true,
    );
    assert.equal(
      getStudentDriveRegistrationAction({ status: "PUBLISHED", registration_deadline_passed: true }).canRegister,
      false,
    );

    const filtered = filterJobsByCompany(
      [
        { _id: "j1", job_company_id: "c1" },
        { _id: "j2", job_company_id: { _id: "c2" } },
      ],
      "c1",
    );
    assert.deepEqual(filtered.map((j) => j._id), ["j1"]);
    assert.match(pageSrc, /\/invitations/);
    assert.match(pageSrc, /\/register/);
    assert.match(pageSrc, /\/publish/);
    assert.match(pageSrc, /disabled=\{submitting\}/);
    assert.doesNotMatch(pageSrc, /college_id/);
    assert.match(appSrc, /tpo\/placement-drives/);
    assert.doesNotMatch(appSrc, /college\/placement-drives/);
    assert.doesNotMatch(appSrc, /admin\/placement-drives/);
    assert.match(appSrc, /student\/placement-drives/);
    assert.match(layoutSrc, /Placement Drives/);
  });
});
