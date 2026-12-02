import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_company_recruiter from "../src/modules/companyRecruiters/companyRecruiter.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  createPlacementDrive,
  listLinkableJobsForCompany,
  sanitizeDriveForStudent,
  updatePlacementDrive,
} from "../src/modules/placementDrive/placementDrive.service.js";
import { listLinkableJobsForCompanyHandler } from "../src/modules/placementDrive/placementDrive.controller.js";
import {
  COMPANY_MASTER_STATUS,
  JOB_LIFECYCLE_STATUS,
  JOB_TYPE,
  PLACEMENT_DRIVE_MODES,
  PLACEMENT_DRIVE_STATUS,
  PLACEMENT_DRIVE_TYPES,
  STATUS,
} from "../src/utils/constants.js";
import { BadRequestError, UnauthorizedError } from "../src/errors/customErrors.js";

const origDriveCreate = PlacementDrive.create;
const origDriveFindOne = PlacementDrive.findOne;
const origDriveFindOneAndUpdate = PlacementDrive.findOneAndUpdate;
const origCompanyFindById = tbl_company.findById;
const origRecruiterFindById = tbl_company_recruiter.findById;
const origJobFind = tbl_jobpost.find;
const origJobFindById = tbl_jobpost.findById;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  PlacementDrive.create = origDriveCreate;
  PlacementDrive.findOne = origDriveFindOne;
  PlacementDrive.findOneAndUpdate = origDriveFindOneAndUpdate;
  tbl_company.findById = origCompanyFindById;
  tbl_company_recruiter.findById = origRecruiterFindById;
  tbl_jobpost.find = origJobFind;
  tbl_jobpost.findById = origJobFindById;
  tbl_audit_log.create = origAuditCreate;
});

function chainLean(value) {
  return {
    select() {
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

describe("S5-06 Company and Job Linking — Validation, Lifecycle, Lookup & Security", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const actorId = new mongoose.Types.ObjectId();
  const companyA = new mongoose.Types.ObjectId();
  const companyB = new mongoose.Types.ObjectId();
  const jobA = new mongoose.Types.ObjectId();
  const internA = new mongoose.Types.ObjectId();
  const jobOtherCompany = new mongoose.Types.ObjectId();
  const closedJobA = new mongoose.Types.ObjectId();
  const recruiterA = new mongoose.Types.ObjectId();
  const recruiterB = new mongoose.Types.ObjectId();

  const tpoActor = { userId: String(actorId), role: "TPO", instituteId: String(instA) };

  const basePayload = {
    name: "Acme Campus Drive 2026",
    drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
    mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
    company_id: String(companyA),
    start_date: "2026-12-20",
    end_date: "2026-12-20",
    start_time: "09:30",
    end_time: "17:00",
    timezone: "Asia/Kolkata",
    location: { venue: "Main Block", city: "Pune", state: "MH" },
  };

  it("links company, internship/multi-jobs, and valid recruiter on drive creation", async () => {
    tbl_company.findById = () =>
      chainLean({
        _id: companyA,
        company_name: "Acme Tech",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        institute_id: instA,
        is_deleted: false,
      });

    tbl_company_recruiter.findById = () =>
      chainLean({
        _id: recruiterA,
        company_id: companyA,
        institute_id: instA,
        status: "ACTIVE",
        is_deleted: false,
      });

    tbl_jobpost.find = () =>
      chainLean([
        {
          _id: jobA,
          job_title: "Software Engineer",
          job_type: JOB_TYPE.FULL_TIME,
          job_company_id: companyA,
          institute_id: instA,
          lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
          job_status: STATUS.ACTIVE,
          is_deleted: false,
        },
        {
          _id: internA,
          job_title: "SWE Intern",
          job_type: JOB_TYPE.INTERNSHIP,
          job_company_id: companyA,
          institute_id: instA,
          lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
          job_status: STATUS.ACTIVE,
          is_deleted: false,
        },
      ]);

    const auditActions = [];
    tbl_audit_log.create = async (doc) => {
      auditActions.push(doc);
      return doc;
    };
    PlacementDrive.create = async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc });

    const created = await createPlacementDrive(
      {
        ...basePayload,
        job_id: String(jobA),
        job_ids: [String(jobA), String(internA)],
        recruiter_id: String(recruiterA),
      },
      tpoActor,
    );

    assert.equal(String(created.company_id), String(companyA));
    assert.equal(String(created.job_id), String(jobA));
    assert.equal(created.job_ids.length, 2);
    assert.equal(String(created.recruiter_id), String(recruiterA));
    assert.equal(auditActions[0].action, "PLACEMENT_DRIVE_CREATED");
  });

  it("rejects job-company mismatch, closed/archived jobs, and cross-company recruiters", async () => {
    tbl_company.findById = () =>
      chainLean({
        _id: companyA,
        company_name: "Acme Tech",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        institute_id: instA,
        is_deleted: false,
      });

    // 1. Job belongs to companyB
    tbl_jobpost.findById = () =>
      chainLean({
        _id: jobOtherCompany,
        job_title: "Wrong Co Job",
        job_company_id: companyB,
        institute_id: instA,
        lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        job_status: STATUS.ACTIVE,
        is_deleted: false,
      });

    await assert.rejects(
      () => createPlacementDrive({ ...basePayload, job_id: String(jobOtherCompany) }, tpoActor),
      (err) => err instanceof BadRequestError && /selected company/i.test(err.message),
    );

    // 2. Closed job cannot be linked
    tbl_jobpost.findById = () =>
      chainLean({
        _id: closedJobA,
        job_title: "Closed Job",
        job_company_id: companyA,
        institute_id: instA,
        lifecycle_status: JOB_LIFECYCLE_STATUS.CLOSED,
        job_status: STATUS.ACTIVE,
        is_deleted: false,
      });

    await assert.rejects(
      () => createPlacementDrive({ ...basePayload, job_id: String(closedJobA) }, tpoActor),
      (err) => err instanceof BadRequestError && /CLOSED/i.test(err.message),
    );

    // 3. Recruiter belongs to companyB
    tbl_company_recruiter.findById = () =>
      chainLean({
        _id: recruiterB,
        company_id: companyB,
        institute_id: instA,
        status: "ACTIVE",
        is_deleted: false,
      });

    await assert.rejects(
      () => createPlacementDrive({ ...basePayload, recruiter_id: String(recruiterB) }, tpoActor),
      (err) => err instanceof BadRequestError && /recruiter does not belong/i.test(err.message),
    );
  });

  it("allows updating links in DRAFT with audit log, but blocks link changes when PUBLISHED or COMPLETED", async () => {
    const driveId = new mongoose.Types.ObjectId();

    tbl_company.findById = () =>
      chainLean({
        _id: companyA,
        company_name: "Acme Tech",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        institute_id: instA,
        is_deleted: false,
      });
    tbl_jobpost.findById = () =>
      chainLean({
        _id: internA,
        job_title: "SWE Intern",
        job_company_id: companyA,
        institute_id: instA,
        lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        job_status: STATUS.ACTIVE,
        is_deleted: false,
      });

    const audits = [];
    tbl_audit_log.create = async (doc) => {
      audits.push(doc);
      return doc;
    };

    // DRAFT update succeeds and logs PLACEMENT_DRIVE_COMPANY_JOB_UPDATED
    PlacementDrive.findOne = () =>
      chainLean({
        _id: driveId,
        institute_id: instA,
        company_id: companyA,
        job_id: jobA,
        job_ids: [jobA],
        status: PLACEMENT_DRIVE_STATUS.DRAFT,
        name: "Acme Drive",
        drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
        mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
        location: { venue: "Main Block" },
        start_date: new Date("2026-12-20T00:00:00Z"),
        end_date: new Date("2026-12-20T00:00:00Z"),
        start_time: "09:30",
        end_time: "17:00",
        timezone: "Asia/Kolkata",
        registrations: [],
      });

    PlacementDrive.findOneAndUpdate = (_f, update) =>
      chainLean({
        _id: driveId,
        institute_id: instA,
        ...update.$set,
      });

    const updated = await updatePlacementDrive(
      String(driveId),
      { job_id: String(internA), job_ids: [String(internA)] },
      tpoActor,
    );
    assert.equal(String(updated.job_id), String(internA));
    assert.equal(audits[0].action, "PLACEMENT_DRIVE_COMPANY_JOB_UPDATED");

    // PUBLISHED drive blocks job/company link changes
    PlacementDrive.findOne = () =>
      chainLean({
        _id: driveId,
        institute_id: instA,
        company_id: companyA,
        job_id: jobA,
        job_ids: [jobA],
        status: PLACEMENT_DRIVE_STATUS.PUBLISHED,
        name: "Acme Drive",
        drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
        mode: PLACEMENT_DRIVE_MODES.PHYSICAL,
        location: { venue: "Main Block" },
        start_date: new Date("2026-12-20T00:00:00Z"),
        end_date: new Date("2026-12-20T00:00:00Z"),
        start_time: "09:30",
        end_time: "17:00",
        timezone: "Asia/Kolkata",
        registrations: [],
      });

    await assert.rejects(
      () =>
        updatePlacementDrive(
          String(driveId),
          { job_id: String(internA), job_ids: [String(internA)] },
          tpoActor,
        ),
      (err) => err instanceof BadRequestError && /PUBLISHED/i.test(err.message),
    );
  });

  it("lists linkable jobs for company, enforces tenant isolation, and strips recruiter_id for students", async () => {
    tbl_company.findById = () =>
      chainLean({
        _id: companyA,
        company_name: "Acme Tech",
        display_name: "Acme",
        industry: "Software",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        institute_id: instA,
        is_deleted: false,
      });

    tbl_jobpost.find = () =>
      chainLean([
        {
          _id: jobA,
          job_title: "Backend Engineer",
          job_type: JOB_TYPE.FULL_TIME,
          job_company_id: companyA,
          institute_id: instA,
          lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        },
        {
          _id: new mongoose.Types.ObjectId(),
          job_title: "Cross Institute Job",
          job_company_id: companyA,
          institute_id: instB,
          lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED,
        },
      ]);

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
    await listLinkableJobsForCompanyHandler(
      { params: { companyId: String(companyA) }, user: tpoActor, query: {} },
      res,
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.jobs.length, 1);
    assert.equal(res.body.jobs[0].job_title, "Backend Engineer");

    await assert.rejects(
      () =>
        listLinkableJobsForCompany(String(companyA), {
          userId: String(actorId),
          role: "Student",
          instituteId: String(instA),
        }),
      (err) => err instanceof UnauthorizedError,
    );

    const sanitized = sanitizeDriveForStudent(
      {
        _id: new mongoose.Types.ObjectId(),
        name: "Acme Drive",
        company_id: { _id: companyA, company_name: "Acme Tech", industry: "Software" },
        job_id: { _id: jobA, job_title: "Backend Engineer", job_type: "Full-Time" },
        recruiter_id: recruiterA,
        registrations: [],
      },
      actorId,
    );
    assert.equal("recruiter_id" in sanitized, false);
    assert.equal(sanitized.company_id.company_name, "Acme Tech");
    assert.equal(sanitized.job_id.job_title, "Backend Engineer");
  });
});
