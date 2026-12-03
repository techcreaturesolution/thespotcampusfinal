import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_branch from "../src/modules/branch/branch.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_eligibility_result from "../src/modules/eligibility/eligibilityResult.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  exportEligibleVsPlacedCsv,
  getEligibleVsPlacedDrilldown,
  getEligibleVsPlacedReport,
} from "../src/modules/analytics/eligibleVsPlaced.service.js";
import { getPlacementPercentage } from "../src/modules/analytics/placementAnalytics.service.js";
import {
  ACADEMIC_STATUS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_VERIFICATION_STATUS,
  STATUS,
} from "../src/utils/constants.js";

const originals = {
  studentFind: tbl_student.find,
  branchFind: tbl_branch.find,
  companyFind: tbl_company.find,
  jobFind: tbl_jobpost.find,
  driveFind: PlacementDrive.find,
  eligFind: tbl_eligibility_result.find,
  placementFind: tbl_placement_record.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_student.find = originals.studentFind;
  tbl_branch.find = originals.branchFind;
  tbl_company.find = originals.companyFind;
  tbl_jobpost.find = originals.jobFind;
  PlacementDrive.find = originals.driveFind;
  tbl_eligibility_result.find = originals.eligFind;
  tbl_placement_record.find = originals.placementFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S9-06 Eligible vs Placed Analytics", () => {
  test("1. Computes Eligible ∩ Placed intersection (Eligible={A,B,C,D,E}, Placed={A,C,E,F} -> 3/5=60%), multi-drive deduplication, and CSV consistency", async () => {
    const instId = oid();
    const tpoId = oid();
    const deptId = oid();
    const job1 = oid();
    const job2 = oid();
    const sA = oid();
    const sB = oid();
    const sC = oid();
    const sD = oid();
    const sE = oid();
    const sF = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_branch.find = async () => [{ _id: deptId, branch_name: "Computer Engineering" }];
    tbl_company.find = async () => [];
    tbl_jobpost.find = async () => [];
    PlacementDrive.find = async () => [];
    tbl_student.find = async () =>
      [sA, sB, sC, sD, sE, sF].map((id) => ({
        _id: id,
        institute_id: instId,
        branch_id: deptId,
        academic_year: "2025-26",
        academic_batch: "2026",
        academic_status: ACADEMIC_STATUS.ACTIVE,
        student_status: STATUS.ACTIVE,
      }));

    // sA eligible for BOTH job1 and job2 (must count once!)
    // sF is INELIGIBLE in eligibility engine, yet has a placement record (Placed Outside Eligible = 1)
    tbl_eligibility_result.find = async () => [
      { institute_id: instId, opportunity_id: job1, student_id: sA, eligible: true, status: "ELIGIBLE" },
      { institute_id: instId, opportunity_id: job2, student_id: sA, eligible: true, status: "ELIGIBLE" },
      { institute_id: instId, opportunity_id: job1, student_id: sB, eligible: true, status: "ELIGIBLE" },
      { institute_id: instId, opportunity_id: job1, student_id: sC, eligible: true, status: "ELIGIBLE" },
      { institute_id: instId, opportunity_id: job1, student_id: sD, eligible: true, status: "ELIGIBLE" },
      { institute_id: instId, opportunity_id: job1, student_id: sE, eligible: true, status: "ELIGIBLE" },
      { institute_id: instId, opportunity_id: job1, student_id: sF, eligible: false, status: "INELIGIBLE" },
    ];

    // Placed: A, C, E, F (plus duplicate A and revoked B)
    tbl_placement_record.find = async () => [
      { _id: oid(), institute_id: instId, student_id: sA, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED, verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED },
      { _id: oid(), institute_id: instId, student_id: sA, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED, verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED },
      { _id: oid(), institute_id: instId, student_id: sC, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED, verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED },
      { _id: oid(), institute_id: instId, student_id: sE, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED, verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED },
      { _id: oid(), institute_id: instId, student_id: sF, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED, verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED },
      { _id: oid(), institute_id: instId, student_id: sB, placement_status: PLACEMENT_RECORD_STATUS.REVOKED, verification_status: PLACEMENT_VERIFICATION_STATUS.REVOKED },
    ];

    const res = await getEligibleVsPlacedReport({}, actor);
    assert.equal(res.summary.eligibleStudents, 5);
    assert.equal(res.summary.uniqueStudentsPlaced, 4);
    assert.equal(res.summary.eligibleAndPlacedStudents, 3);
    assert.equal(res.summary.eligibleButNotPlaced, 2);
    assert.equal(res.summary.placedOutsideEligiblePopulation, 1);
    assert.equal(res.summary.placementPercentage, 60);

    const drill = await getEligibleVsPlacedDrilldown({}, actor);
    assert.equal(drill.eligible_and_placed_student_ids.length, 3);
    assert.equal(drill.eligible_not_placed_student_ids.length, 2);
    assert.equal(drill.placed_outside_eligible_student_ids.length, 1);

    const csv = await exportEligibleVsPlacedCsv({}, actor);
    assert.ok(csv.includes("OVERALL,Institution Scope,5,4,3,2,1,60.00%"));
  });

  test("2. Institutional consistency with S9-01, zero denominator, and security isolation", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    const s1 = oid();
    const s2 = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });
    const actor = { userId: String(tpoA), role: "TPO" };

    tbl_student.find = async () => [
      { _id: s1, institute_id: instA, academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s2, institute_id: instA, academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
    ];
    tbl_eligibility_result.find = async () => [];
    tbl_placement_record.find = async () => [
      { _id: oid(), institute_id: instA, student_id: s1, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED, verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED },
    ];
    tbl_branch.find = async () => [];
    tbl_company.find = async () => [];
    PlacementDrive.find = async () => [];

    const s906 = await getEligibleVsPlacedReport({}, actor);
    const s901 = await getPlacementPercentage({}, actor);
    assert.equal(s906.summary.eligibleStudents, s901.eligible_students);
    assert.equal(s906.summary.eligibleAndPlacedStudents, s901.placed_students);
    assert.equal(s906.summary.placementPercentage, s901.placement_percentage);

    // Zero denominator
    tbl_student.find = async () => [];
    tbl_placement_record.find = async () => [];
    const zero = await getEligibleVsPlacedReport({}, actor);
    assert.equal(zero.summary.eligibleStudents, 0);
    assert.equal(zero.summary.placementPercentage, 0);

    // Security checks
    await assert.rejects(
      () => getEligibleVsPlacedReport({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getEligibleVsPlacedReport({ institute_id: String(instB) }, actor),
      (err) => err.statusCode === 403,
    );
  });
});
