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
  bulkInviteStudentsToDrive,
  inviteStudentsToDrive,
  listDriveInvitations,
  listStudentDriveInvitations,
  resendDriveInvitation,
  respondToDriveInvitation,
  revokeDriveInvitation,
} from "../src/modules/placementDrive/placementDrive.service.js";
import {
  acceptDriveInvitationHandler,
  bulkInviteStudentsToDriveHandler,
  declineDriveInvitationHandler,
  listDriveInvitationsHandler,
  listStudentDriveInvitationsHandler,
} from "../src/modules/placementDrive/placementDrive.controller.js";
import { PLACEMENT_DRIVE_MODES, PLACEMENT_DRIVE_STATUS, PLACEMENT_DRIVE_TYPES } from "../src/utils/constants.js";
import { BadRequestError, ConflictError, UnauthorizedError } from "../src/errors/customErrors.js";

const origDriveFindOne = PlacementDrive.findOne;
const origDriveFind = PlacementDrive.find;
const origDriveFindOneAndUpdate = PlacementDrive.findOneAndUpdate;
const origStudentFind = tbl_student.find;
const origStudentFindById = tbl_student.findById;
const origAuditCreate = tbl_audit_log.create;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origStudentSkillFind = StudentSkill.find;
const origCertFind = Certification.find;

afterEach(() => {
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.find = origDriveFind;
  PlacementDrive.findOneAndUpdate = origDriveFindOneAndUpdate;
  tbl_student.find = origStudentFind;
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

describe("S5-08 Eligible Student Invitations — Bulk, Lifecycle, Eligibility & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const actorId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const companyId = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();
  const stuEligible = new mongoose.Types.ObjectId();
  const stuIneligible = new mongoose.Types.ObjectId();
  const stuAlreadyInvited = new mongoose.Types.ObjectId();
  const stuCrossInst = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(actorId), role: "TPO", instituteId: String(instA) };
  const studentActor = { userId: String(stuEligible), role: "Student", instituteId: String(instA) };

  const publishedDrive = {
    _id: driveId,
    institute_id: instA,
    company_id: companyId,
    job_id: jobId,
    job_ids: [jobId],
    name: "S5-08 Virtual Drive",
    drive_type: PLACEMENT_DRIVE_TYPES.VIRTUAL,
    mode: PLACEMENT_DRIVE_MODES.VIRTUAL,
    status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
    registration_deadline: new Date(Date.now() + 86400 * 1000 * 4),
    maximum_candidates: 20,
    recruitment_stages: [{ name: "Screening", order: 1 }],
    registrations: [
      {
        student_id: stuAlreadyInvited,
        status: "INVITED",
        invitation_status: "SENT",
        invited_at: new Date(),
      },
    ],
    is_deleted: false,
  };

  function stubRuleAndStudents() {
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
          rules: [{ rule_id: "r1", rule_type: "CGPA", operator: "GTE", value: 7.5 }],
          groups: [],
        },
      });
    tbl_student.find = () =>
      chainLean([
        { _id: stuEligible, institute_id: instA },
        { _id: stuIneligible, institute_id: instA },
        { _id: stuAlreadyInvited, institute_id: instA },
      ]);
    tbl_student.findById = (id) => {
      const sId = String(id);
      if (sId === String(stuEligible)) {
        return chainLean({ _id: stuEligible, institute_id: instA, cgpa: 8.6, active_backlogs: 0, historical_backlogs: 0 });
      }
      if (sId === String(stuIneligible)) {
        return chainLean({ _id: stuIneligible, institute_id: instA, cgpa: 6.0, active_backlogs: 0, historical_backlogs: 0 });
      }
      return chainLean(null);
    };
  }

  it("bulkInviteStudentsToDrive reports partial failures cleanly without inviting ineligible/cross-institute students", async () => {
    stubRuleAndStudents();
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    PlacementDrive.findOne = () => chainLean(publishedDrive);
    let pushed = [];
    PlacementDrive.findOneAndUpdate = async (_f, update) => {
      pushed = update.$push.registrations.$each;
      return publishedDrive;
    };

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
    await bulkInviteStudentsToDriveHandler(
      {
        params: { id: String(driveId) },
        user: tpoActor,
        body: {
          studentIds: [
            String(stuEligible),
            String(stuIneligible),
            String(stuAlreadyInvited),
            String(stuCrossInst),
            "bad-id",
          ],
        },
      },
      res,
    );

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.requested, 5);
    assert.equal(res.body.invited_count, 1);
    assert.equal(res.body.ineligible_count, 1);
    assert.equal(res.body.already_invited_count, 1);
    assert.equal(res.body.unauthorized_count, 1);
    assert.equal(res.body.invalid_count, 1);
    assert.equal(pushed[0].invitation_status, "SENT");
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_BULK_INVITED");

    // Student cannot bulk invite or single invite
    await assert.rejects(
      () => bulkInviteStudentsToDrive(String(driveId), [String(stuEligible)], studentActor),
      (err) => err instanceof UnauthorizedError,
    );
    await assert.rejects(
      () => inviteStudentsToDrive(String(driveId), [String(stuEligible)], studentActor),
      (err) => err instanceof UnauthorizedError,
    );
  });

  it("supports resend, revoke, and blocks accepting revoked or expired invitations", async () => {
    stubRuleAndStudents();
    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };
    PlacementDrive.findOneAndUpdate = async () => publishedDrive;

    // Resend works for active INVITED student
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        registrations: [{ student_id: stuEligible, status: "INVITED", invitation_status: "SENT" }],
      });
    const resent = await resendDriveInvitation(String(driveId), String(stuEligible), tpoActor);
    assert.equal(resent.invitation_status, "SENT");
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_INVITATION_RESENT");

    // Revoke works and blocks subsequent accept
    const revoked = await revokeDriveInvitation(String(driveId), String(stuEligible), tpoActor, {
      reason: "Role closed",
    });
    assert.equal(revoked.invitation_status, "REVOKED");
    assert.equal(audits[1].action, "PLACEMENT_DRIVE_INVITATION_REVOKED");

    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        registrations: [{ student_id: stuEligible, status: "INVITED", invitation_status: "REVOKED" }],
      });
    await assert.rejects(
      () => respondToDriveInvitation(String(driveId), "ACCEPT", studentActor),
      (err) => err instanceof UnauthorizedError && /revoked/i.test(err.message),
    );
  });

  it("allows student to accept (revalidating eligibility -> REGISTERED) or decline own invitation and list my-invitations", async () => {
    stubRuleAndStudents();
    tbl_audit_log.create = async (doc) => doc;

    // 1. Accept -> revalidates eligibility & transitions INVITED -> REGISTERED + invitation_status: ACCEPTED
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        registrations: [{ student_id: stuEligible, status: "INVITED", invitation_status: "SENT" }],
      });
    PlacementDrive.findOneAndUpdate = async () => ({
      ...publishedDrive,
      registrations: [{ student_id: stuEligible, status: "REGISTERED", invitation_status: "ACCEPTED" }],
    });

    const acceptRes = {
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
    await acceptDriveInvitationHandler({ params: { id: String(driveId) }, user: studentActor }, acceptRes);
    assert.equal(acceptRes.statusCode, 200);
    assert.equal(acceptRes.body.invitation.status, "REGISTERED");
    assert.equal(acceptRes.body.invitation.invitation_status, "ACCEPTED");

    // 2. Decline -> transitions invitation_status: DECLINED
    const declineRes = {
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
    await declineDriveInvitationHandler({ params: { id: String(driveId) }, user: studentActor }, declineRes);
    assert.equal(declineRes.statusCode, 200);
    assert.equal(declineRes.body.invitation.invitation_status, "DECLINED");

    // 3. Duplicate decline blocked
    PlacementDrive.findOne = () =>
      chainLean({
        ...publishedDrive,
        registrations: [{ student_id: stuEligible, status: "INVITED", invitation_status: "DECLINED" }],
      });
    await assert.rejects(
      () => respondToDriveInvitation(String(driveId), "DECLINE", studentActor),
      (err) => err instanceof ConflictError,
    );

    // 4. listDriveInvitations & listStudentDriveInvitations
    PlacementDrive.findOne = () => chainLean(publishedDrive);
    const adminInvRes = {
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
    await listDriveInvitationsHandler(
      { params: { id: String(driveId) }, user: tpoActor, query: {} },
      adminInvRes,
    );
    assert.equal(adminInvRes.statusCode, 200);
    assert.equal(adminInvRes.body.total, 1);

    PlacementDrive.find = () =>
      chainLean([
        {
          ...publishedDrive,
          registrations: [
            { student_id: stuEligible, status: "INVITED", invitation_status: "SENT", invited_at: new Date() },
            { student_id: stuAlreadyInvited, status: "INVITED", invitation_status: "SENT", invited_at: new Date() },
          ],
        },
      ]);
    const stuInvRes = {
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
    await listStudentDriveInvitationsHandler({ user: studentActor, query: {} }, stuInvRes);
    assert.equal(stuInvRes.statusCode, 200);
    assert.equal(stuInvRes.body.total, 1);
    assert.equal("registrations" in stuInvRes.body.invitations[0], false);
    assert.equal("meeting_link" in stuInvRes.body.invitations[0], false);

    // Cross-institute TPO cannot view
    PlacementDrive.findOne = () => chainLean(null);
    await assert.rejects(
      () => listDriveInvitations(String(driveId), { userId: String(actorId), role: "TPO", instituteId: String(instB) }),
      (err) => err instanceof BadRequestError || err.statusCode === 404,
    );
  });
});
