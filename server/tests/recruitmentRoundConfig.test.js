import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_candidate_round from "../src/modules/interview/round.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import {
  addJobRound,
  archiveOrDeleteJobRound,
  configureJobRounds,
  getJobRoundsConfig,
  reorderJobRounds,
  updateJobRound,
} from "../src/modules/interview/round.service.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../src/errors/customErrors.js";

const origJobFindOne = tbl_jobpost.findOne;
const origJobFindOneAndUpdate = tbl_jobpost.findOneAndUpdate;
const origAppUpdateMany = tbl_application.updateMany;
const origAppCountDocuments = tbl_application.countDocuments;
const origCandDistinct = tbl_candidate_round.distinct;
const origCandCountDocuments = tbl_candidate_round.countDocuments;
const origDriveFindOne = PlacementDrive.findOne;
const origAuditCreate = tbl_audit_log.create;

afterEach(() => {
  tbl_jobpost.findOne = origJobFindOne;
  tbl_jobpost.findOneAndUpdate = origJobFindOneAndUpdate;
  tbl_application.updateMany = origAppUpdateMany;
  tbl_application.countDocuments = origAppCountDocuments;
  tbl_candidate_round.distinct = origCandDistinct;
  tbl_candidate_round.countDocuments = origCandCountDocuments;
  PlacementDrive.findOne = origDriveFindOne;
  tbl_audit_log.create = origAuditCreate;
});

function chainLean(value) {
  return {
    select() {
      return this;
    },
    lean: async () => value,
  };
}

describe("S7-01 Recruitment Round Configuration — CRUD, Ordering, RBAC, Concurrency & Drive Bridge", () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const companyA = new mongoose.Types.ObjectId();
  const companyB = new mongoose.Types.ObjectId();
  const tpoUser = new mongoose.Types.ObjectId();
  const stuUser = new mongoose.Types.ObjectId();
  const jobId = new mongoose.Types.ObjectId();
  const driveId = new mongoose.Types.ObjectId();
  const round1Id = new mongoose.Types.ObjectId();
  const round2Id = new mongoose.Types.ObjectId();

  const companyActor = { userId: String(companyA), companyId: String(companyA), role: "Company", instituteId: String(instA) };
  const tpoActor = { userId: String(tpoUser), role: "TPO", instituteId: String(instA) };
  const otherInstTpo = { userId: String(tpoUser), role: "TPO", instituteId: String(instB) };
  const otherCompanyActor = { userId: String(companyB), companyId: String(companyB), role: "Company", instituteId: String(instA) };
  const studentActor = { userId: String(stuUser), role: "Student", instituteId: String(instA) };

  function makeJob(overrides = {}) {
    return {
      _id: jobId,
      job_title: "Software Engineer",
      job_type: "Full-Time",
      job_company_id: companyA,
      created_by_user_id: companyA,
      institute_id: instA,
      lifecycle_status: "PUBLISHED",
      has_multiple_rounds: true,
      rounds_version: 1,
      rounds: [
        {
          _id: round1Id,
          round_number: 1,
          round_key: "APTITUDE_TEST",
          round_name: "Aptitude Test",
          round_type: "aptitude_test",
          interview_mode: "none",
          duration_minutes: 45,
          is_eliminatory: true,
          active: true,
          is_archived: false,
          status: "pending",
        },
        {
          _id: round2Id,
          round_number: 2,
          round_key: "TECHNICAL_INTERVIEW",
          round_name: "Technical Interview",
          round_type: "technical_interview",
          interview_mode: "video_conference",
          duration_minutes: 60,
          is_eliminatory: true,
          active: true,
          is_archived: false,
          status: "pending",
        },
      ],
      ...overrides,
    };
  }

  it("rejects unauthorized roles and cross-institute / cross-company access", async () => {
    tbl_jobpost.findOne = () => chainLean(makeJob());

    await assert.rejects(
      () => addJobRound(String(jobId), { round_name: "HR", round_type: "hr_interview" }, studentActor),
      UnauthorizedError,
    );
    await assert.rejects(
      () => addJobRound(String(jobId), { round_name: "HR", round_type: "hr_interview" }, otherInstTpo),
      UnauthorizedError,
    );
    await assert.rejects(
      () => addJobRound(String(jobId), { round_name: "HR", round_type: "hr_interview" }, otherCompanyActor),
      UnauthorizedError,
    );
  });

  it("allows TPO within institute to add a round, prevents duplicates, and syncs application total_rounds", async () => {
    const job = makeJob();
    let syncedTotal = null;
    let auditRecorded = null;

    tbl_jobpost.findOne = () => chainLean(job);
    tbl_jobpost.findOneAndUpdate = async (_filter, update) => ({
      ...job,
      ...update.$set,
      rounds_version: job.rounds_version + 1,
    });
    tbl_application.updateMany = async (_filter, update) => {
      syncedTotal = update.$set.total_rounds;
    };
    tbl_audit_log.create = async (entry) => {
      auditRecorded = entry;
    };

    const res = await addJobRound(
      String(jobId),
      { round_name: "HR Round", round_type: "hr_interview", interview_mode: "in_person", duration_minutes: 30 },
      tpoActor,
    );

    assert.equal(res.rounds.length, 3);
    assert.equal(res.rounds_version, 2);
    assert.equal(res.total_active_rounds, 3);
    assert.equal(syncedTotal, 3);
    assert.equal(auditRecorded?.action, "ROUND_ADDED");

    await assert.rejects(
      () => addJobRound(String(jobId), { round_name: "Aptitude Test", round_type: "aptitude_test" }, companyActor),
      ConflictError,
    );
  });

  it("enforces optimistic concurrency version checks and deterministic reorder", async () => {
    const job = makeJob({ rounds_version: 3 });
    tbl_jobpost.findOne = () => chainLean(job);
    tbl_audit_log.create = async () => {};

    await assert.rejects(
      () => reorderJobRounds(String(jobId), [String(round2Id), String(round1Id)], 2, companyActor),
      ConflictError,
    );

    tbl_jobpost.findOneAndUpdate = async (_filter, update) => ({
      ...job,
      ...update.$set,
      rounds_version: 4,
    });

    const reordered = await reorderJobRounds(String(jobId), [String(round2Id), String(round1Id)], 3, companyActor);
    assert.equal(reordered.rounds_version, 4);
    assert.equal(reordered.rounds[0].round_name, "Technical Interview");
    assert.equal(reordered.rounds[0].round_number, 1);
    assert.equal(reordered.rounds[1].round_number, 2);
  });

  it("blocks destructive delete when candidate records reference the round, but allows soft-archiving", async () => {
    const job = makeJob();
    tbl_jobpost.findOne = () => chainLean(job);
    tbl_candidate_round.countDocuments = async () => 2;
    tbl_application.countDocuments = async () => 0;

    await assert.rejects(
      () => archiveOrDeleteJobRound(String(jobId), String(round1Id), { action: "delete" }, companyActor),
      ConflictError,
    );

    let syncedTotal = null;
    tbl_application.updateMany = async (_filter, update) => {
      syncedTotal = update.$set.total_rounds;
    };
    tbl_audit_log.create = async () => {};
    tbl_jobpost.findOneAndUpdate = async (_filter, update) => ({
      ...job,
      ...update.$set,
      rounds_version: 2,
    });

    const archived = await archiveOrDeleteJobRound(String(jobId), String(round1Id), { action: "archive" }, companyActor);
    assert.equal(archived.archived, true);
    assert.equal(archived.rounds.length, 1);
    assert.equal(archived.total_active_rounds, 1);
    assert.equal(syncedTotal, 1);
  });

  it("bridges S5-10 PlacementDrive recruitment_stages when job has no custom rounds and filters student view safely", async () => {
    const driveJob = makeJob({
      placement_drive_id: driveId,
      rounds: [],
      has_multiple_rounds: false,
    });
    tbl_jobpost.findOne = () => chainLean(driveJob);
    PlacementDrive.findOne = () =>
      chainLean({
        _id: driveId,
        recruitment_stages: [
          { stage_id: round1Id, name: "Screening", key: "SCREENING", order: 1, type: "SCREENING", active: true, requires_attendance: false },
          { stage_id: round2Id, name: "Internal Draft Stage", key: "INTERNAL", order: 2, type: "CUSTOM", active: false, requires_attendance: false },
        ],
      });

    const res = await getJobRoundsConfig(String(jobId), studentActor);
    assert.equal(res.source, "placement_drive_stage");
    assert.equal(res.rounds.length, 1);
    assert.equal(res.rounds[0].round_name, "Screening");
    assert.equal(res.rounds[0].pass_criteria, undefined);
  });

  it("validates round payload constraints and bulk configuration", async () => {
    const job = makeJob({ rounds: [] });
    tbl_jobpost.findOne = () => chainLean(job);
    tbl_application.updateMany = async () => {};
    tbl_audit_log.create = async () => {};
    tbl_jobpost.findOneAndUpdate = async (_filter, update) => ({
      ...job,
      ...update.$set,
      rounds_version: 2,
    });

    await assert.rejects(
      () => configureJobRounds(String(jobId), { rounds: [{ round_name: "", round_type: "mcq" }] }, companyActor),
      BadRequestError,
    );
    await assert.rejects(
      () => updateJobRound(String(jobId), String(new mongoose.Types.ObjectId()), { round_name: "Missing" }, companyActor),
      NotFoundError,
    );

    const saved = await configureJobRounds(
      String(jobId),
      {
        rounds: [
          { round_name: "Coding Assessment", round_type: "coding_test", duration_minutes: 90 },
          { round_name: "Final Interview", round_type: "hr_interview", interview_mode: "video_conference" },
        ],
      },
      companyActor,
    );
    assert.equal(saved.rounds.length, 2);
    assert.equal(saved.rounds_version, 2);
  });
});
