import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import EligibilityRuleSet from "../src/modules/eligibility/eligibilityRule.model.js";
import StudentSkill from "../src/modules/skills/studentSkill.model.js";
import Certification from "../src/modules/certifications/certification.model.js";
import {
  getStudentDriveRegistration,
  listStudentDriveRegistrations,
  registerForPlacementDrive,
  withdrawFromPlacementDrive,
} from "../src/modules/placementDrive/placementDrive.service.js";
import {
  getStudentDriveRegistrationHandler,
  listStudentDriveRegistrationsHandler,
  withdrawFromPlacementDriveHandler,
} from "../src/modules/placementDrive/placementDrive.controller.js";
import { PLACEMENT_DRIVE_MODES, PLACEMENT_DRIVE_STATUS, PLACEMENT_DRIVE_TYPES } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from "../src/errors/customErrors.js";

const origDriveFindOne = PlacementDrive.findOne;
const origDriveFind = PlacementDrive.find;
const origDriveFindOneAndUpdate = PlacementDrive.findOneAndUpdate;
const origStudentFindById = tbl_student.findById;
const origAuditCreate = tbl_audit_log.create;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origStudentSkillFind = StudentSkill.find;
const origCertFind = Certification.find;

afterEach(() => {
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.find = origDriveFind;
  PlacementDrive.findOneAndUpdate = origDriveFindOneAndUpdate;
  tbl_student.findById = origStudentFindById;
  tbl_audit_log.create = origAuditCreate;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  StudentSkill.find = origStudentSkillFind;
  Certification.find = origCertFind;
});

function chainLean(value) {
  return {
    select() {
      return this;
    },
    populate() {
      return this;
    },
    sort() {
      return this;
    },
    limit() {
      return this;
    },
    lean: async () => value,
  };
}

describe("S5-07 Drive Registration — Eligibility, Window, Capacity, Withdrawal & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const stuA = new mongoose.Types.ObjectId();
  const stuB = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();

  const studentActor = { userId: String(stuA), role: "Student", instituteId: String(instA) };

  const publishedDrive = {
    _id: driveId,
    institute_id: instA,
    company_id: companyId,
    job_id: jobId,
    job_ids: [jobId],
    name: "S5-07 Campus Drive",
    drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
    mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
    status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
    registration_deadline: new Date(Date.now() + 86400 * 1000 * 5),
    maximum_candidates: 2,
    recruitment_stages: [{ name: "Aptitude Test", order: 1 }],
    registrations: [],
    is_deleted: false,
  };

  function stubEligibility(cgpaValue) {
    tbl_student.findById = () =>
      chainLean({
        _id: stuA,
        institute_id: instA,
        cgpa: cgpaValue,
        active_backlogs: 0,
        historical_backlogs: 0,
      });
    StudentSkill.find = () => chainLean([]);
    Certification.find = () => chainLean([]);
    EligibilityRuleSet.findOne = () =>
      chainLean({
        _id: new mongoose.Types.ObjectId(),
        job_id: jobId,
        institute_id: instA,
        active: true,
        ruleSetVersion: 1,
        rootGroup: {
          group_id: "root",
          logic: "AND",
          rules: [
            {
              rule_id: "r1",
              rule_type: "CGPA",
              operator: "GTE",
              value: 7.0,
            },
          ],
          groups: [],
        },
      });
  }

  it("registers eligible student, enforces eligibility, deadline, duplicate, capacity & anti-spoofing", async () => {
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    // 1. Spoofing another studentId is rejected
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), studentActor, { studentId: String(stuB) }),
      (err) => err instanceof UnauthorizedError,
    );

    // 2. Non-student rejected
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), { userId: String(stuA), role: "TPO" }),
      (err) => err instanceof UnauthorizedError,
    );

    // 3. Cross-institute drive not found
    PlacementDrive.findOne = () => chainLean(null);
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), { userId: String(stuA), role: "Student", instituteId: String(instB) }),
      (err) => err instanceof NotFoundError,
    );

    // 4. Draft drive rejected
    PlacementDrive.findOne = () =>
      chainLean({ ...publishedDrive, status: PLACEMENT_DRIVE_STATUS.DRAFT });
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), studentActor),
      (err) => err instanceof BadRequestError && /published/i.test(err.message),
    );

    // 5. Expired registration deadline rejected
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        registration_deadline: new Date(Date.now() - 86400 * 1000 * 3),
      });
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), studentActor),
      (err) => err instanceof BadRequestError && /deadline/i.test(err.message),
    );

    // 6. Ineligible student rejected
    PlacementDrive.findOne = () => chainLean(publishedDrive);
    stubEligibility(6.1);
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), studentActor),
      (err) => err instanceof UnauthorizedError && /eligibility/i.test(err.message),
    );

    // 7. Eligible student succeeds
    stubEligibility(8.4);
    PlacementDrive.findOneAndUpdate = async (_f, update) => ({
      ...publishedDrive,
      registrations: [update.$push.registrations],
    });
    const res = await registerForPlacementDrive(String(driveId), studentActor);
    assert.equal(res.status, "REGISTERED");
    assert.equal(res.applied_job_ids.length, 1);
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_STUDENT_REGISTERED");

    // 8. Duplicate registration blocked
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        registrations: [{ student_id: stuA, status: "REGISTERED" }],
      });
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), studentActor),
      (err) => err instanceof ConflictError,
    );

    // 9. Full active capacity blocked
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        maximum_candidates: 1,
        registrations: [{ student_id: stuB, status: "REGISTERED" }],
      });
    await assert.rejects(
      () => registerForPlacementDrive(String(driveId), studentActor),
      (err) => err instanceof BadRequestError && /capacity/i.test(err.message),
    );
  });

  it("supports withdrawal before deadline, blocks withdrawal in IN_PROGRESS, and allows re-registration", async () => {
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    // Withdrawal succeeds when PUBLISHED & before deadline
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        registrations: [{ student_id: stuA, status: "REGISTERED" }],
      });
    PlacementDrive.findOneAndUpdate = async () => ({
      ...publishedDrive,
      registrations: [{ student_id: stuA, status: "WITHDRAWN" }],
    });

    const withdrawRes = {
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
    await withdrawFromPlacementDriveHandler(
      { params: { id: String(driveId) }, user: studentActor, body: { reason: "Schedule clash" } },
      withdrawRes,
    );
    assert.equal(withdrawRes.statusCode, 200);
    assert.equal(withdrawRes.body.registration.status, "WITHDRAWN");
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_STUDENT_WITHDRAWN");

    // Withdrawal blocked when IN_PROGRESS
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        status: PLACEMENT_DRIVE_STATUS.IN_PROGRESS,
        registrations: [{ student_id: stuA, status: "REGISTERED" }],
      });
    await assert.rejects(
      () => withdrawFromPlacementDrive(String(driveId), studentActor),
      (err) => err instanceof BadRequestError && /IN_PROGRESS/i.test(err.message),
    );

    // WITHDRAWN does NOT consume active capacity, and student can re-register before deadline
    stubEligibility(8.5);
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        maximum_candidates: 1,
        registrations: [{ student_id: stuA, status: "WITHDRAWN" }],
      });
    PlacementDrive.findOneAndUpdate = async () => ({
      ...publishedDrive,
      registrations: [{ student_id: stuA, status: "REGISTERED" }],
    });

    const rereg = await registerForPlacementDrive(String(driveId), studentActor);
    assert.equal(rereg.status, "REGISTERED");
  });

  it("returns student registration status and paginated my-registrations without leaking other students", async () => {
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        registrations: [
          { student_id: stuA, status: "REGISTERED", current_stage: "Aptitude Test", outcome: "PENDING" },
          { student_id: stuB, status: "SELECTED", current_stage: "HR", outcome: "SELECTED" },
        ],
      });

    const regStatusRes = {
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
    await getStudentDriveRegistrationHandler(
      { params: { id: String(driveId) }, user: studentActor },
      regStatusRes,
    );
    assert.equal(regStatusRes.statusCode, 200);
    assert.equal(regStatusRes.body.registration.status, "REGISTERED");
    assert.equal(regStatusRes.body.capacity_remaining, 0);

    // My Registrations
    PlacementDrive.find = () =>
      chainLean([
        {
          ...publishedDrive,
          company_id: { _id: companyId, company_name: "Acme Tech" },
          job_id: { _id: jobId, job_title: "SWE" },
          registrations: [
            { student_id: stuA, status: "REGISTERED", current_stage: "Aptitude Test", outcome: "PENDING" },
            { student_id: stuB, status: "SELECTED", current_stage: "HR", outcome: "SELECTED" },
          ],
        },
      ]);

    const myRegsRes = {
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
    await listStudentDriveRegistrationsHandler({ user: studentActor, query: {} }, myRegsRes);
    assert.equal(myRegsRes.statusCode, 200);
    assert.equal(myRegsRes.body.total, 1);
    assert.equal("registrations" in myRegsRes.body.registrations[0], false);
    assert.equal(myRegsRes.body.registrations[0].my_registration.status, "REGISTERED");
  });
});
