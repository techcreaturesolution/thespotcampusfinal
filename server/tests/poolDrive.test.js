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
import {
  createPlacementDrive,
  getDriveCandidatePool,
  inviteStudentsToDrive,
  registerForPlacementDrive,
  updateDriveCandidateStage,
} from "../src/modules/placementDrive/placementDrive.service.js";
import {
  COMPANY_MASTER_STATUS,
  PLACEMENT_DRIVE_MODES,
  PLACEMENT_DRIVE_STATUS,
  PLACEMENT_DRIVE_TYPES,
} from "../src/utils/constants.js";
import { BadRequestError, UnauthorizedError } from "../src/errors/customErrors.js";

const origDriveCreate = PlacementDrive.create;
const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindOneAndUpdate = PlacementDrive.findOneAndUpdate;
const origCompanyFindById = tbl_company.findById;
const origJobFind = tbl_jobpost.find;
const origStudentFind = tbl_student.find;
const origStudentFindById = tbl_student.findById;
const origAuditCreate = tbl_audit_log.create;
const origRuleSetFind = EligibilityRuleSet.find;
const origRuleSetFindOne = EligibilityRuleSet.findOne;
const origStudentSkillFind = StudentSkill.find;
const origCertFind = Certification.find;

afterEach(() => {
  PlacementDrive.create = origDriveCreate;
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.findOneAndUpdate = origDriveFindOneAndUpdate;
  tbl_company.findById = origCompanyFindById;
  tbl_jobpost.find = origJobFind;
  tbl_student.find = origStudentFind;
  tbl_student.findById = origStudentFindById;
  tbl_audit_log.create = origAuditCreate;
  EligibilityRuleSet.find = origRuleSetFind;
  EligibilityRuleSet.findOne = origRuleSetFindOne;
  StudentSkill.find = origStudentSkillFind;
  Certification.find = origCertFind;
});

describe("S5-05 Pool Drive — Multi-Job Candidate Pool, Invitations, Stages & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const companyA = new mongoose.Types.ObjectId();
  const jobA = new mongoose.Types.ObjectId();
  const jobB = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const actorA = new mongoose.Types.ObjectId();
  const stu1 = new mongoose.Types.ObjectId();
  const stu2 = new mongoose.Types.ObjectId();
  const stu3 = new mongoose.Types.ObjectId();

  it("creates a POOL drive with multiple linked jobs and recruitment_stages", async () => {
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
    tbl_jobpost.find = () => ({
      select: () => ({
        lean: async () => [
          { _id: jobA, job_company_id: companyA, institute_id: instA, is_deleted: false },
          { _id: jobB, job_company_id: companyA, institute_id: instA, is_deleted: false },
        ],
      }),
    });
    PlacementDrive.create = async (doc) => ({
      _id: driveId,
      ...doc,
      toObject() {
        return this;
      },
    });
    tbl_audit_log.create = async (e) => e;

    const created = await createPlacementDrive(
      {
        name: "Annual Mega Pool Drive 2026",
        drive_code: "POOL-2026-01",
        drive_type: PLACEMENT_DRIVE_TYPES.POOL,
        company_id: String(companyA),
        job_ids: [String(jobA), String(jobB)],
        recruitment_stages: ["Online Assessment", "Technical Round", "HR Round"],
        start_date: "2026-12-28",
        end_date: "2026-12-29",
        start_time: "09:00",
        end_time: "18:00",
        timezone: "Asia/Kolkata",
        mode: PLACEMENT_DRIVE_MODES.HYBRID,
        location: { venue: "Convention Center" },
        meeting_link: "https://meet.google.com/pool-2026",
        maximum_candidates: 2,
      },
      { role: "TPO", userId: String(actorA), instituteId: String(instA) },
    );

    assert.equal(created.drive_type, PLACEMENT_DRIVE_TYPES.POOL);
    assert.equal(created.status, PLACEMENT_DRIVE_STATUS.DRAFT);
    assert.equal(created.job_ids.length, 2);
    assert.equal(created.recruitment_stages.length, 3);
    assert.equal(created.recruitment_stages[0].name, "Online Assessment");
  });

  it("computes per-job candidate pool, blocks Student/cross-institute, and supports invite -> register -> stage -> outcome", async () => {
    const driveDoc = {
      _id: driveId,
      institute_id: instA,
      company_id: companyA,
      job_id: jobA,
      job_ids: [jobA, jobB],
      name: "Annual Mega Pool Drive 2026",
      drive_type: PLACEMENT_DRIVE_TYPES.POOL,
      mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
      status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
      maximum_candidates: 2,
      recruitment_stages: [
        { name: "Online Assessment", order: 1 },
        { name: "Technical Round", order: 2 },
      ],
      registrations: [],
      is_deleted: false,
    };

    PlacementDrive.findOne = (filter) => {
      const instMatch =
        !filter.institute_id || String(filter.institute_id) === String(driveDoc.institute_id);
      return { lean: async () => (instMatch ? driveDoc : null) };
    };
    PlacementDrive.findOneAndUpdate = async (filter, update) => {
      if (update.$push?.registrations?.$each) {
        driveDoc.registrations.push(...update.$push.registrations.$each);
      } else if (update.$push?.registrations) {
        driveDoc.registrations.push(update.$push.registrations);
      } else if (update.$set) {
        const stuMatch =
          filter.registrations?.$elemMatch?.student_id || filter["registrations.student_id"];
        const target = driveDoc.registrations.find(
          (r) => String(r.student_id) === String(stuMatch),
        );
        if (!target) return null;
        if (update.$set["registrations.$.status"]) target.status = update.$set["registrations.$.status"];
        if (update.$set["registrations.$.current_stage"])
          target.current_stage = update.$set["registrations.$.current_stage"];
        if (update.$set["registrations.$.outcome"]) target.outcome = update.$set["registrations.$.outcome"];
      }
      return driveDoc;
    };

    // jobA requires CGPA >= 8.0, jobB requires CGPA >= 7.0
    const ruleSets = [
      {
        job_id: jobA,
        active: true,
        ruleSetVersion: 1,
        rootGroup: {
          group_id: "root",
          logic: "AND",
          rules: [{ rule_id: "rA", rule_type: "CGPA", operator: "GTE", value: 8.0 }],
          groups: [],
        },
      },
      {
        job_id: jobB,
        active: true,
        ruleSetVersion: 1,
        rootGroup: {
          group_id: "root",
          logic: "AND",
          rules: [{ rule_id: "rB", rule_type: "CGPA", operator: "GTE", value: 7.0 }],
          groups: [],
        },
      },
    ];
    EligibilityRuleSet.find = () => ({ lean: async () => ruleSets });
    EligibilityRuleSet.findOne = (q) => ({
      lean: async () => ruleSets.find((r) => String(r.job_id) === String(q.job_id)) || null,
    });

    const students = [
      { _id: stu1, institute_id: instA, cgpa: 8.5 }, // eligible for jobA & jobB
      { _id: stu2, institute_id: instA, cgpa: 7.5 }, // eligible for jobB only
      { _id: stu3, institute_id: instA, cgpa: 6.2 }, // ineligible for both
    ];
    tbl_student.find = (q) => ({
      select: () => ({
        populate: () => ({
          populate: () => ({ lean: async () => students }),
        }),
        lean: async () =>
          students.filter((s) =>
            (q._id?.$in || []).some((id) => String(id) === String(s._id)),
          ),
      }),
    });
    tbl_student.findById = (id) => ({
      select: () => ({
        populate: () => ({
          populate: () => ({
            lean: async () => students.find((s) => String(s._id) === String(id)) || null,
          }),
        }),
        lean: async () => students.find((s) => String(s._id) === String(id)) || null,
      }),
    });
    StudentSkill.find = () => ({ select: () => ({ populate: () => ({ lean: async () => [] }) }) });
    Certification.find = () => ({ select: () => ({ lean: async () => [] }) });
    tbl_audit_log.create = async (e) => e;

    const tpoActor = { role: "TPO", userId: String(actorA), instituteId: String(instA) };

    // Student & cross-institute blocked from pool
    await assert.rejects(
      () => getDriveCandidatePool(String(driveId), { role: "Student", userId: String(stu1) }),
      UnauthorizedError,
    );
    await assert.rejects(
      () =>
        getDriveCandidatePool(String(driveId), {
          role: "College",
          userId: String(instB),
          instituteId: String(instB),
        }),
      Error,
    );

    const pool = await getDriveCandidatePool(String(driveId), tpoActor);
    assert.equal(pool.total, 3);
    assert.equal(pool.eligible_count, 2);
    const c1 = pool.candidates.find((c) => c.student_id === String(stu1));
    const c2 = pool.candidates.find((c) => c.student_id === String(stu2));
    const c3 = pool.candidates.find((c) => c.student_id === String(stu3));
    assert.deepEqual(c1.eligible_job_ids, [String(jobA), String(jobB)]);
    assert.deepEqual(c2.eligible_job_ids, [String(jobB)]);
    assert.equal(c3.eligible, false);

    // Ineligible student cannot be invited
    await assert.rejects(
      () => inviteStudentsToDrive(String(driveId), [String(stu3)], tpoActor),
      UnauthorizedError,
    );

    // Invite eligible stu1 & stu2
    const inv = await inviteStudentsToDrive(String(driveId), [String(stu1), String(stu2)], tpoActor);
    assert.equal(inv.invited_count, 2);

    // Duplicate invitation skipped cleanly
    const dupInv = await inviteStudentsToDrive(String(driveId), [String(stu1)], tpoActor);
    assert.equal(dupInv.invited_count, 0);
    assert.equal(dupInv.skipped_existing_count, 1);

    // Invited stu1 registers -> transitions INVITED -> REGISTERED with eligible job_ids
    const reg = await registerForPlacementDrive(String(driveId), {
      role: "Student",
      userId: String(stu1),
      instituteId: String(instA),
    });
    assert.equal(reg.status, "REGISTERED");
    assert.deepEqual(reg.applied_job_ids, [String(jobA), String(jobB)]);

    // Stage & outcome transition
    const stageRes = await updateDriveCandidateStage(
      String(driveId),
      String(stu1),
      { stage: "Technical Round", outcome: "SELECTED" },
      tpoActor,
    );
    assert.equal(stageRes.current_stage, "Technical Round");
    assert.equal(stageRes.outcome, "SELECTED");

    // Invalid outcome rejected
    await assert.rejects(
      () =>
        updateDriveCandidateStage(
          String(driveId),
          String(stu1),
          { outcome: "INVALID_OUTCOME" },
          tpoActor,
        ),
      BadRequestError,
    );
  });
});
