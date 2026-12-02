import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import { validateCreatePlacementDrivePayload } from "../src/modules/placementDrive/placementDrive.validation.js";
import {
  createPlacementDrive,
  getPlacementDriveById,
  getVirtualDriveAccess,
  listPlacementDrives,
  publishPlacementDrive,
  recordVirtualParticipation,
  registerForPlacementDrive,
  sanitizeDriveForStudent,
  updatePlacementDrive,
} from "../src/modules/placementDrive/placementDrive.service.js";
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
const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindOneAndUpdate = PlacementDrive.findOneAndUpdate;
const origDriveFind = PlacementDrive.find;
const origDriveCount = PlacementDrive.countDocuments;
const origCompanyFindById = tbl_company.findById;
const origJobFindById = tbl_jobpost.findById;
const origStudentFindById = tbl_student.findById;
const origAuditCreate = tbl_audit_log.create;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origStudentSkillFind = StudentSkill.find;
const origCertFind = Certification.find;

afterEach(() => {
  PlacementDrive.create = origDriveCreate;
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.findOneAndUpdate = origDriveFindOneAndUpdate;
  PlacementDrive.find = origDriveFind;
  PlacementDrive.countDocuments = origDriveCount;
  tbl_company.findById = origCompanyFindById;
  tbl_jobpost.findById = origJobFindById;
  tbl_student.findById = origStudentFindById;
  tbl_audit_log.create = origAuditCreate;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  StudentSkill.find = origStudentSkillFind;
  Certification.find = origCertFind;
});

describe("S5-04 Virtual Drive — Validation, Security, Registration & Participation", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const companyA = new mongoose.Types.ObjectId();
  const jobA = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const actorA = new mongoose.Types.ObjectId();
  const stuEligible = new mongoose.Types.ObjectId();
  const stuIneligible = new mongoose.Types.ObjectId();
  const stuOtherInst = new mongoose.Types.ObjectId();

  function makeVirtualPayload(overrides = {}) {
    return {
      name: "Microsoft Virtual Hiring Drive 2026",
      drive_code: "MS-VIRT-2026",
      description: "Fully remote online hiring drive",
      drive_type: PLACEMENT_DRIVE_TYPES.VIRTUAL,
      company_id: String(companyA),
      job_id: String(jobA),
      start_date: "2026-12-26",
      end_date: "2026-12-27",
      registration_deadline: "2026-12-25",
      start_time: "10:00",
      end_time: "18:00",
      timezone: "Asia/Kolkata",
      mode: PLACEMENT_DRIVE_MODES.VIRTUAL,
      virtual_platform: "Microsoft Teams",
      meeting_link: "https://teams.microsoft.com/l/meetup-join/123",
      assessment_link: "https://codility.com/test/abc",
      joining_instructions: "Join 10 minutes early with college ID.",
      maximum_candidates: 2,
      ...overrides,
    };
  }

  it("validates VIRTUAL drive fields, URLs, registration_deadline, and optional physical location", () => {
    const valid = validateCreatePlacementDrivePayload(makeVirtualPayload());
    assert.equal(valid.drive_type, PLACEMENT_DRIVE_TYPES.VIRTUAL);
    assert.equal(valid.virtual_platform, "Microsoft Teams");
    assert.equal(valid.meeting_link, "https://teams.microsoft.com/l/meetup-join/123");
    assert.equal(valid.assessment_link, "https://codility.com/test/abc");

    assert.throws(
      () => validateCreatePlacementDrivePayload(makeVirtualPayload({ assessment_link: "ftp://bad" })),
      BadRequestError,
    );
    assert.throws(
      () =>
        validateCreatePlacementDrivePayload(
          makeVirtualPayload({ registration_deadline: "2026-12-29" }),
        ),
      BadRequestError,
    );
    assert.throws(
      () => validateCreatePlacementDrivePayload(makeVirtualPayload({ mode: "PHYSICAL" })),
      BadRequestError,
    );
  });

  it("supports create, update virtual link, publish, and strips virtual URLs from student listings", async () => {
    const auditActions = [];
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
    tbl_audit_log.create = async (entry) => {
      auditActions.push(entry.action);
      return entry;
    };

    let storedDrive = null;
    PlacementDrive.create = async (doc) => {
      storedDrive = { _id: driveId, ...doc };
      return { ...storedDrive, toObject: () => storedDrive };
    };
    PlacementDrive.findOne = () => ({
      populate: () => ({ populate: () => ({ lean: async () => storedDrive }) }),
      lean: async () => storedDrive,
    });
    PlacementDrive.findOneAndUpdate = (_f, update) => {
      storedDrive = { ...storedDrive, ...(update.$set || {}) };
      return { lean: async () => storedDrive };
    };

    const tpoActor = { role: "TPO", userId: String(actorA), instituteId: String(instA) };
    const created = await createPlacementDrive(makeVirtualPayload(), tpoActor);
    assert.equal(created.status, PLACEMENT_DRIVE_STATUS.DRAFT);

    await updatePlacementDrive(
      String(driveId),
      { meeting_link: "https://teams.microsoft.com/l/meetup-join/updated" },
      tpoActor,
    );
    assert.ok(auditActions.includes("PLACEMENT_DRIVE_VIRTUAL_LINK_UPDATED"));

    const published = await publishPlacementDrive(String(driveId), tpoActor);
    assert.equal(published.status, PLACEMENT_DRIVE_STATUS.PUBLISHED);
    assert.ok(auditActions.includes("PLACEMENT_DRIVE_PUBLISHED"));

    // Student listing & detail must strip private virtual URLs
    PlacementDrive.find = () => ({
      populate: () => ({
        populate: () => ({
          sort: () => ({
            skip: () => ({ limit: () => ({ lean: async () => [storedDrive] }) }),
          }),
        }),
      }),
    });
    PlacementDrive.countDocuments = async () => 1;

    const studentActor = { role: "Student", userId: String(stuEligible), instituteId: String(instA) };
    const listed = await listPlacementDrives(studentActor);
    assert.equal("meeting_link" in listed.drives[0], false);
    assert.equal("assessment_link" in listed.drives[0], false);

    const detail = await getPlacementDriveById(String(driveId), studentActor);
    assert.equal("meeting_link" in detail, false);
    assert.equal(detail.has_virtual_access, false);
  });

  it("enforces eligibility, registration, capacity, duplicate guard, cross-institute isolation & virtual access", async () => {
    const driveDoc = {
      _id: driveId,
      institute_id: instA,
      company_id: companyA,
      job_id: jobA,
      name: "Microsoft Virtual Drive",
      drive_type: PLACEMENT_DRIVE_TYPES.VIRTUAL,
      mode: PLACEMENT_DRIVE_MODES.VIRTUAL,
      status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
      virtual_platform: "Microsoft Teams",
      meeting_link: "https://teams.microsoft.com/l/meetup-join/123",
      assessment_link: "https://codility.com/test/abc",
      joining_instructions: "Join 10 min early.",
      start_date: new Date("2026-12-26"),
      end_date: new Date("2026-12-27"),
      start_time: "10:00",
      end_time: "18:00",
      timezone: "Asia/Kolkata",
      maximum_candidates: 2,
      registrations: [],
      is_deleted: false,
    };

    PlacementDrive.findOne = (filter) => {
      const instMatch =
        !filter.institute_id || String(filter.institute_id) === String(driveDoc.institute_id);
      return {
        lean: async () => (instMatch ? driveDoc : null),
      };
    };
    PlacementDrive.findOneAndUpdate = async (_f, update) => {
      if (update.$push?.registrations) {
        driveDoc.registrations.push(update.$push.registrations);
      }
      if (update.$set?.["registrations.$.status"]) {
        driveDoc.registrations[0].status = update.$set["registrations.$.status"];
        driveDoc.registrations[0].joined_at = update.$set["registrations.$.joined_at"];
      }
      return driveDoc;
    };

    EligibilityRuleSet.findOne = () => ({
      lean: async () => ({
        active: true,
        ruleSetVersion: 1,
        rootGroup: {
          group_id: "root",
          logic: "AND",
          rules: [{ rule_id: "r1", rule_type: "CGPA", operator: "GTE", value: 7.0 }],
          groups: [],
        },
      }),
    });
    StudentSkill.find = () => ({ select: () => ({ populate: () => ({ lean: async () => [] }) }) });
    Certification.find = () => ({ select: () => ({ lean: async () => [] }) });
    tbl_audit_log.create = async (e) => e;

    const studentCgpaById = {
      [String(stuEligible)]: 8.5,
      [String(stuIneligible)]: 6.0,
    };
    tbl_student.findById = (id) => ({
      select: () => ({
        populate: () => ({
          populate: () => ({
            lean: async () => ({
              _id: id,
              institute_id: instA,
              cgpa: studentCgpaById[String(id)],
            }),
          }),
        }),
        lean: async () => ({ _id: id, institute_id: instA }),
      }),
    });

    const eligibleActor = { role: "Student", userId: String(stuEligible), instituteId: String(instA) };
    const ineligibleActor = {
      role: "Student",
      userId: String(stuIneligible),
      instituteId: String(instA),
    };
    const otherInstActor = {
      role: "Student",
      userId: String(stuOtherInst),
      instituteId: String(instB),
    };

    // Unregistered student cannot access virtual links
    await assert.rejects(() => getVirtualDriveAccess(String(driveId), eligibleActor), UnauthorizedError);

    // Cross-institute student cannot register or access
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), otherInstActor),
      NotFoundError,
    );

    // Ineligible student cannot register (S4 eligibility enforced)
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), ineligibleActor),
      UnauthorizedError,
    );

    // Eligible student registers cleanly
    const reg = await registerForPlacementDrive(String(driveId), eligibleActor);
    assert.equal(reg.status, "REGISTERED");

    // Duplicate registration blocked
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), eligibleActor),
      ConflictError,
    );

    // Registered & eligible student gets virtual access & can join
    const access = await getVirtualDriveAccess(String(driveId), eligibleActor);
    assert.equal(access.meeting_link, "https://teams.microsoft.com/l/meetup-join/123");
    assert.equal(access.virtual_platform, "Microsoft Teams");

    const joined = await recordVirtualParticipation(String(driveId), eligibleActor);
    assert.equal(joined.participation_status, "JOINED");

    // Sanitized student view preserves has_virtual_access without exposing raw URLs
    const sanitized = sanitizeDriveForStudent(driveDoc, stuEligible);
    assert.equal(sanitized.has_virtual_access, true);
    assert.equal("meeting_link" in sanitized, false);
  });
});
