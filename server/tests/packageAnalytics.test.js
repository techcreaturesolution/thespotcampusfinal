import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_branch from "../src/modules/branch/branch.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  exportPackageAnalyticsCsv,
  getPackageAnalytics,
  getPackageAnalyticsDrilldown,
} from "../src/modules/analytics/packageAnalytics.service.js";
import {
  ACADEMIC_STATUS,
  DREAM_COMPANY_CLASSIFICATION,
  OFFER_STATUS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_TYPE,
  PLACEMENT_VERIFICATION_STATUS,
  STATUS,
} from "../src/utils/constants.js";

const originals = {
  offerFind: tbl_offer.find,
  placementFind: tbl_placement_record.find,
  studentFind: tbl_student.find,
  branchFind: tbl_branch.find,
  companyFind: tbl_company.find,
  driveFind: PlacementDrive.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_offer.find = originals.offerFind;
  tbl_placement_record.find = originals.placementFind;
  tbl_student.find = originals.studentFind;
  tbl_branch.find = originals.branchFind;
  tbl_company.find = originals.companyFind;
  PlacementDrive.find = originals.driveFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S9-04 Package Analytics", () => {
  test("1. Calculates average, highest, lowest, median (odd & even), distribution, components, and separates Offer vs Final Placement", async () => {
    const instId = oid();
    const tpoId = oid();
    const comp1 = oid();
    const comp2 = oid();
    const branch1 = oid();
    const branch2 = oid();
    const drive1 = oid();
    const s1 = oid();
    const s2 = oid();
    const s3 = oid();
    const s4 = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_branch.find = async () => [
      { _id: branch1, branch_name: "Computer Engineering" },
      { _id: branch2, branch_name: "IT" },
    ];
    tbl_company.find = async () => [
      { _id: comp1, company_name: "Tech Alpha" },
      { _id: comp2, company_name: "Tech Beta" },
    ];
    PlacementDrive.find = async () => [{ _id: drive1, institute_id: instId, name: "Campus Drive 1" }];
    tbl_student.find = async () => [
      { _id: s1, institute_id: instId, branch_id: branch1, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s2, institute_id: instId, branch_id: branch1, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s3, institute_id: instId, branch_id: branch2, academic_year: "2026-27", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s4, institute_id: instId, branch_id: branch2, academic_year: "2026-27", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
    ];

    // s1 has 2 offers (8 LPA, 12 LPA), declined offer (25 LPA) must be excluded
    tbl_offer.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp1,
        placement_drive_id: drive1,
        student_id: s1,
        status: OFFER_STATUS.ACCEPTED,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
        package_breakdown: { total_ctc: 800000, fixed_ctc: 700000, variable_ctc: 100000, currency: "INR" },
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp2,
        placement_drive_id: drive1,
        student_id: s1,
        status: OFFER_STATUS.SENT,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
        package_breakdown: { total_ctc: 1200000, fixed_ctc: 1000000, variable_ctc: 200000, currency: "INR" },
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp2,
        student_id: s2,
        status: OFFER_STATUS.DECLINED,
        package_breakdown: { total_ctc: 2500000, currency: "INR" },
      },
    ];

    // Final confirmed placements: 400k, 600k, 1000k, 2400k -> sorted [400k, 600k, 1000k, 2400k]
    // Average = 1,100,000; Median (even) = (600k + 1000k) / 2 = 800,000; Highest = 2,400,000; Lowest = 400,000
    // Revoked placement (9900k) & pending verification (5000k) must be excluded
    tbl_placement_record.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp1,
        placement_drive_id: drive1,
        student_id: s1,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        placement_type: PLACEMENT_TYPE.FULL_TIME,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.NORMAL,
        package_snapshot: { total_ctc: 400000, fixed_ctc: 350000, variable_ctc: 50000, currency: "INR" },
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp1,
        placement_drive_id: drive1,
        student_id: s2,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        placement_type: PLACEMENT_TYPE.FULL_TIME,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.NORMAL,
        package_snapshot: { total_ctc: 600000, fixed_ctc: 500000, variable_ctc: 100000, currency: "INR" },
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp2,
        placement_drive_id: drive1,
        student_id: s3,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        placement_type: PLACEMENT_TYPE.INTERNSHIP,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
        package_snapshot: { total_ctc: 1000000, fixed_ctc: 900000, currency: "INR" },
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp2,
        placement_drive_id: drive1,
        student_id: s4,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        placement_type: PLACEMENT_TYPE.FULL_TIME,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
        package_snapshot: { total_ctc: 2400000, fixed_ctc: 2000000, joining_bonus: 200000, currency: "INR" },
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp2,
        student_id: s4,
        placement_status: PLACEMENT_RECORD_STATUS.REVOKED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.REVOKED,
        package_snapshot: { total_ctc: 9900000, currency: "INR" },
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: comp2,
        student_id: s3,
        placement_status: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
        verification_status: PLACEMENT_VERIFICATION_STATUS.PENDING,
        package_snapshot: { total_ctc: 5000000, currency: "INR" },
      },
    ];

    const finalRes = await getPackageAnalytics({ population_mode: "FINAL_PLACEMENT" }, actor);
    assert.equal(finalRes.summary.averagePackage, 1100000);
    assert.equal(finalRes.summary.highestPackage, 2400000);
    assert.equal(finalRes.summary.lowestPackage, 400000);
    assert.equal(finalRes.summary.medianPackage, 800000);
    assert.equal(finalRes.summary.placedStudentsWithPackage, 4);
    assert.equal(finalRes.summary.offersWithPackage, 2);
    assert.equal(finalRes.summary.studentsWithOfferPackage, 1);

    assert.equal(finalRes.departmentWise.length, 2);
    assert.equal(finalRes.companyWise.length, 2);
    assert.equal(finalRes.placementTypeWise.length, 2);
    assert.equal(finalRes.dreamClassificationWise.length, 3);
    assert.equal(finalRes.historicalTrend.length, 2);
    assert.equal(finalRes.components.joining_bonus.highest, 200000);

    // Offer population mode
    const offerRes = await getPackageAnalytics({ population_mode: "OFFER" }, actor);
    assert.equal(offerRes.summary.averagePackage, 1000000);
    assert.equal(offerRes.summary.medianPackage, 1000000);
    assert.equal(offerRes.summary.studentsWithPackage, 1);
    assert.equal(offerRes.summary.offersWithPackage, 2);

    // Drill-down & CSV consistency
    const drill = await getPackageAnalyticsDrilldown({ population_mode: "FINAL_PLACEMENT" }, actor);
    assert.equal(drill.records.length, 4);

    const csv = await exportPackageAnalyticsCsv({ population_mode: "FINAL_PLACEMENT" }, actor);
    assert.ok(csv.includes("SUMMARY,FINAL_PLACEMENT,4,4,1100000,2400000,400000,800000"));
    assert.ok(csv.includes("DEPARTMENT,Computer Engineering"));
    assert.ok(csv.includes("COMPANY,Tech Beta"));
  });

  test("2. Security, filter validation, and safe empty/null handling", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });

    await assert.rejects(
      () => getPackageAnalytics({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getPackageAnalytics({ institute_id: String(instB) }, { userId: String(tpoA), role: "TPO" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getPackageAnalytics({ start_date: "2026-08-01", end_date: "2026-01-01" }, { userId: String(tpoA), role: "TPO" }),
      (err) => err.statusCode === 400,
    );

    tbl_student.find = async () => [];
    tbl_branch.find = async () => [];
    tbl_company.find = async () => [];
    PlacementDrive.find = async () => [];
    tbl_offer.find = async () => [];
    tbl_placement_record.find = async () => [];

    const empty = await getPackageAnalytics({}, { userId: String(tpoA), role: "TPO" });
    assert.equal(empty.summary.averagePackage, null);
    assert.equal(empty.summary.highestPackage, null);
    assert.equal(empty.summary.lowestPackage, null);
    assert.equal(empty.summary.medianPackage, null);
    assert.equal(empty.summary.studentsWithPackage, 0);
  });
});
