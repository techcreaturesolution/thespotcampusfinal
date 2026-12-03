import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_candidate_round from "../src/modules/interview/round.model.js";
import tbl_candidate_advancement from "../src/modules/interview/candidateAdvancement.model.js";
import tbl_round_history_event from "../src/modules/interview/roundHistoryEvent.model.js";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_branch from "../src/modules/branch/branch.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  exportCompanyWiseRecruitmentCsv,
  getCompanyWiseRecruitmentDetail,
  getCompanyWiseRecruitmentReport,
} from "../src/modules/analytics/companyRecruitment.service.js";
import {
  ACADEMIC_STATUS,
  DREAM_COMPANY_CLASSIFICATION,
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_DRIVE_TYPES,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_VERIFICATION_STATUS,
  STATUS,
} from "../src/utils/constants.js";

const originals = {
  companyFind: tbl_company.find,
  jobFind: tbl_jobpost.find,
  driveFind: PlacementDrive.find,
  appFind: tbl_application.find,
  roundFind: tbl_candidate_round.find,
  advFind: tbl_candidate_advancement.find,
  historyFind: tbl_round_history_event.find,
  offerFind: tbl_offer.find,
  joiningFind: tbl_joining_status.find,
  placementFind: tbl_placement_record.find,
  studentFind: tbl_student.find,
  branchFind: tbl_branch.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_company.find = originals.companyFind;
  tbl_jobpost.find = originals.jobFind;
  PlacementDrive.find = originals.driveFind;
  tbl_application.find = originals.appFind;
  tbl_candidate_round.find = originals.roundFind;
  tbl_candidate_advancement.find = originals.advFind;
  tbl_round_history_event.find = originals.historyFind;
  tbl_offer.find = originals.offerFind;
  tbl_joining_status.find = originals.joiningFind;
  tbl_placement_record.find = originals.placementFind;
  tbl_student.find = originals.studentFind;
  tbl_branch.find = originals.branchFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S9-03 Company-wise Recruitment Analytics & Reports", () => {
  test("1. Groups by company_id, separates record vs distinct student counts, multiple offers, cross-company attribution, and raw-count summary", async () => {
    const instId = oid();
    const tpoId = oid();
    const compA = oid();
    const compB = oid();
    const jobA1 = oid();
    const jobA2 = oid();
    const jobB1 = oid();
    const driveA = oid();
    const driveB = oid();
    const s1 = oid();
    const s2 = oid();
    const s3 = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_company.find = async () => [
      {
        _id: compA,
        company_name: "Acme Corp",
        company_type: "Private",
        company_master_status: "ACTIVE",
        dream_company_classification: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
      },
      {
        _id: compB,
        company_name: "Beta Tech",
        company_type: "MNC",
        company_master_status: "ACTIVE",
        dream_company_classification: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
      },
    ];
    tbl_student.find = async () => [
      { _id: s1, institute_id: instId, academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s2, institute_id: instId, academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s3, institute_id: instId, academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
    ];
    tbl_jobpost.find = async () => [
      { _id: jobA1, job_company_id: compA, job_title: "SDE 1" },
      { _id: jobA2, job_company_id: compA, job_title: "Analyst" },
      { _id: jobB1, job_company_id: compB, job_title: "SDE 2" },
    ];
    tbl_placement_record.find = async () => [
      // s1 has accepted offer from A and B, but authoritative placement is with B
      {
        _id: oid(),
        institute_id: instId,
        company_id: compB,
        job_id: jobB1,
        placement_drive_id: driveB,
        student_id: s1,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        verified: true,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
        package_snapshot: { total_ctc: 2400000, fixed_ctc: 2000000, variable_ctc: 400000 },
      },
      // Cancelled placement for compA must NOT count
      {
        _id: oid(),
        institute_id: instId,
        company_id: compA,
        job_id: jobA1,
        placement_drive_id: driveA,
        student_id: s2,
        placement_status: PLACEMENT_RECORD_STATUS.CANCELLED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
      },
    ];
    PlacementDrive.find = async () => [
      {
        _id: driveA,
        institute_id: instId,
        company_id: compA,
        job_id: jobA1,
        name: "Acme Drive",
        drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
        registrations: [
          { student_id: s1, attendance_status: "PRESENT", status: "PARTICIPATED" },
          { student_id: s2, attendance_status: "PRESENT", status: "SELECTED", outcome: "SELECTED" },
        ],
      },
      {
        _id: driveB,
        institute_id: instId,
        company_id: compB,
        job_id: jobB1,
        name: "Beta Drive",
        drive_type: PLACEMENT_DRIVE_TYPES.VIRTUAL,
        registrations: [{ student_id: s1, attendance_status: "PRESENT", status: "SELECTED" }],
      },
    ];
    // s1 applied to BOTH jobA1 and jobA2 at compA (applications=2, applicants=1)
    tbl_application.find = async () => [
      { _id: oid(), institute_id: instId, student_id: s1, job_id: jobA1, placement_drive_id: driveA, eligibility_status: "ELIGIBLE", final_result: "selected" },
      { _id: oid(), institute_id: instId, student_id: s1, job_id: jobA2, placement_drive_id: driveA, eligibility_status: "ELIGIBLE", final_result: "pending" },
      { _id: oid(), institute_id: instId, student_id: s2, job_id: jobA1, placement_drive_id: driveA, eligibility_status: "ELIGIBLE", final_result: "selected" },
      { _id: oid(), institute_id: instId, student_id: s1, job_id: jobB1, placement_drive_id: driveB, eligibility_status: "ELIGIBLE", final_result: "selected" },
      { _id: oid(), institute_id: instId, student_id: s3, job_id: jobB1, placement_drive_id: driveB, eligibility_status: "ELIGIBLE", final_result: "pending" },
    ];
    // s1 got 2 offers from compA (offers=2, students_with_offers=1) and 1 accepted offer from compB
    tbl_offer.find = async () => [
      { _id: oid(), institute_id: instId, company_id: compA, job_id: jobA1, placement_drive_id: driveA, student_id: s1, status: OFFER_STATUS.DECLINED },
      { _id: oid(), institute_id: instId, company_id: compA, job_id: jobA2, placement_drive_id: driveA, student_id: s1, status: OFFER_STATUS.SENT },
      { _id: oid(), institute_id: instId, company_id: compB, job_id: jobB1, placement_drive_id: driveB, student_id: s1, status: OFFER_STATUS.ACCEPTED },
    ];
    tbl_joining_status.find = async () => [
      { _id: oid(), institute_id: instId, company_id: compB, student_id: s1, status: JOINING_STATUS.JOINED },
    ];

    const report = await getCompanyWiseRecruitmentReport({}, actor);
    assert.equal(report.companies.length, 2);
    // Default sort: placed_students DESC -> Beta Tech first
    assert.equal(report.companies[0].company_id, String(compB));
    const beta = report.companies[0];
    const acme = report.companies[1];

    assert.equal(acme.applications, 3);
    assert.equal(acme.applicants, 2);
    assert.equal(acme.offers, 2);
    assert.equal(acme.students_with_offers, 1);
    assert.equal(acme.placed_students, 0);
    assert.equal(acme.revoked_placements, 1);
    assert.equal(acme.average_package, null);

    assert.equal(beta.applicants, 2);
    assert.equal(beta.offers, 1);
    assert.equal(beta.accepted_students, 1);
    assert.equal(beta.joined_students, 1);
    assert.equal(beta.placed_students, 1);
    assert.equal(beta.super_dream_placements, 1);
    assert.equal(beta.average_package, 2400000);
    assert.equal(beta.application_to_placement_percentage, 50);

    // Overall summary: 3 distinct applicants (s1, s2, s3), 1 placed -> 33.33% (NOT average of 0% and 50%)
    assert.equal(report.summary.companies, 2);
    assert.equal(report.summary.applicants, 3);
    assert.equal(report.summary.placed_students, 1);
    assert.equal(report.summary.application_to_placement_percentage, 33.33);
  });

  test("2. Dynamic recruitment stage breakdown, department comparison, drive breakdown, and CSV export consistency", async () => {
    const instId = oid();
    const tpoId = oid();
    const compId = oid();
    const driveId = oid();
    const jobId = oid();
    const branchId = oid();
    const s1 = oid();
    const s2 = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_company.find = async () => [{ _id: compId, company_name: "Delta Systems" }];
    tbl_branch.find = async () => [{ _id: branchId, branch_name: "Computer Engineering" }];
    tbl_student.find = async () => [
      { _id: s1, institute_id: instId, branch_id: branchId, academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s2, institute_id: instId, branch_id: branchId, academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
    ];
    tbl_jobpost.find = async () => [{ _id: jobId, job_company_id: compId, job_title: "Backend Dev" }];
    PlacementDrive.find = async () => [
      {
        _id: driveId,
        institute_id: instId,
        company_id: compId,
        job_id: jobId,
        name: "Delta Campus Drive",
        drive_type: PLACEMENT_DRIVE_TYPES.ON_CAMPUS,
        recruitment_stages: [
          { name: "MCQ Test", type: "MCQ", order: 1 },
          { name: "Coding Round", type: "CODING", order: 2 },
          { name: "HR Interview", type: "HR_INTERVIEW", order: 3 },
        ],
        registrations: [],
      },
    ];
    tbl_application.find = async () => [
      { _id: oid(), institute_id: instId, student_id: s1, job_id: jobId, placement_drive_id: driveId, eligibility_status: "ELIGIBLE", final_result: "selected" },
      { _id: oid(), institute_id: instId, student_id: s2, job_id: jobId, placement_drive_id: driveId, eligibility_status: "ELIGIBLE", final_result: "rejected" },
    ];
    tbl_candidate_round.find = async () => [
      { job_id: jobId, student_id: s1, round_type: "MCQ", round_number: 1 },
      { job_id: jobId, student_id: s2, round_type: "MCQ", round_number: 1 },
      { job_id: jobId, student_id: s1, round_type: "CODING", round_number: 2 },
      { job_id: jobId, student_id: s1, round_type: "HR_INTERVIEW", round_number: 3 },
    ];
    tbl_offer.find = async () => [
      { _id: oid(), institute_id: instId, company_id: compId, job_id: jobId, placement_drive_id: driveId, student_id: s1, status: OFFER_STATUS.ACCEPTED },
    ];
    tbl_joining_status.find = async () => [
      { _id: oid(), institute_id: instId, company_id: compId, placement_drive_id: driveId, student_id: s1, status: JOINING_STATUS.JOINED },
    ];
    tbl_placement_record.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        company_id: compId,
        job_id: jobId,
        placement_drive_id: driveId,
        student_id: s1,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        package_snapshot: { total_ctc: 900000 },
      },
    ];

    const detail = await getCompanyWiseRecruitmentDetail(String(compId), {}, actor);
    assert.equal(detail.stage_breakdown.length, 3);
    assert.equal(detail.stage_breakdown[0].stage_type, "MCQ");
    assert.equal(detail.stage_breakdown[0].candidates, 2);
    assert.equal(detail.stage_breakdown[1].stage_type, "CODING");
    assert.equal(detail.stage_breakdown[1].candidates, 1);
    assert.equal(detail.stage_breakdown[1].conversion_from_previous_percentage, 50);
    assert.equal(detail.department_breakdown.length, 1);
    assert.equal(detail.department_breakdown[0].department_name, "Computer Engineering");
    assert.equal(detail.drive_breakdown.length, 1);
    assert.equal(detail.drive_breakdown[0].placed_students, 1);

    const csv = await exportCompanyWiseRecruitmentCsv({}, actor);
    const lines = csv.trim().split("\n");
    assert.equal(lines.length, 3);
    assert.ok(lines[1].startsWith("Delta Systems,"));
    assert.ok(lines[2].startsWith("OVERALL TOTAL,"));
  });

  test("3. Security, validation, and zero-denominator safety", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });

    await assert.rejects(
      () => getCompanyWiseRecruitmentReport({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        getCompanyWiseRecruitmentReport(
          { institute_id: String(instB) },
          { userId: String(tpoA), role: "TPO" },
        ),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        getCompanyWiseRecruitmentReport(
          { start_date: "2026-07-01", end_date: "2026-01-01" },
          { userId: String(tpoA), role: "TPO" },
        ),
      (err) => err.statusCode === 400,
    );

    tbl_company.find = async () => [];
    tbl_student.find = async () => [];
    tbl_jobpost.find = async () => [];
    PlacementDrive.find = async () => [];
    tbl_application.find = async () => [];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];
    tbl_placement_record.find = async () => [];

    const emptyReport = await getCompanyWiseRecruitmentReport({}, { userId: String(tpoA), role: "TPO" });
    assert.equal(emptyReport.summary.companies, 0);
    assert.equal(emptyReport.summary.application_to_placement_percentage, 0);
    assert.equal(emptyReport.summary.average_package, null);
  });
});
