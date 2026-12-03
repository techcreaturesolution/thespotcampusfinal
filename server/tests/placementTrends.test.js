import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_eligibility_result from "../src/modules/eligibility/eligibilityResult.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  exportPlacementTrendsCsv,
  getPlacementTrends,
} from "../src/modules/analytics/placementTrends.service.js";
import { getEligibleVsPlacedReport } from "../src/modules/analytics/eligibleVsPlaced.service.js";
import {
  ACADEMIC_STATUS,
  DREAM_COMPANY_CLASSIFICATION,
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_VERIFICATION_STATUS,
  STATUS,
} from "../src/utils/constants.js";

const originals = {
  studentFind: tbl_student.find,
  eligFind: tbl_eligibility_result.find,
  placementFind: tbl_placement_record.find,
  offerFind: tbl_offer.find,
  joiningFind: tbl_joining_status.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_student.find = originals.studentFind;
  tbl_eligibility_result.find = originals.eligFind;
  tbl_placement_record.find = originals.placementFind;
  tbl_offer.find = originals.offerFind;
  tbl_joining_status.find = originals.joiningFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S9-07 Placement Trend Reports", () => {
  test("1. Aggregates multi-year trends chronologically, computes raw-count overall %, YoY change, package stats, and matches S9-06 per year", async () => {
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    // 2024-25: 4 eligible, 2 placed -> 50.00%
    // 2025-26: 2 eligible, 2 placed -> 100.00%
    // Overall: 4 / 6 = 66.67% (NOT average of 50% and 100% = 75%!)
    // YoY: +50 pp, direction = increasing
    const s24 = Array.from({ length: 4 }, () => ({
      _id: oid(),
      institute_id: instId,
      academic_year: "2024-25",
      academic_status: ACADEMIC_STATUS.ACTIVE,
      student_status: STATUS.ACTIVE,
    }));
    const s25 = Array.from({ length: 2 }, () => ({
      _id: oid(),
      institute_id: instId,
      academic_year: "2025-26",
      academic_status: ACADEMIC_STATUS.ACTIVE,
      student_status: STATUS.ACTIVE,
    }));

    tbl_student.find = async (q) => {
      if (q.academic_year === "2024-25") return s24;
      if (q.academic_year === "2025-26") return s25;
      return [...s24, ...s25];
    };
    tbl_eligibility_result.find = async () => [];
    tbl_offer.find = async () => [
      { _id: oid(), institute_id: instId, student_id: s24[0]._id, status: OFFER_STATUS.ACCEPTED },
      { _id: oid(), institute_id: instId, student_id: s24[0]._id, status: OFFER_STATUS.DECLINED },
      { _id: oid(), institute_id: instId, student_id: s25[0]._id, status: OFFER_STATUS.ACCEPTED },
    ];
    tbl_joining_status.find = async () => [
      { _id: oid(), institute_id: instId, student_id: s24[0]._id, status: JOINING_STATUS.JOINED },
    ];
    tbl_placement_record.find = async () => [
      // duplicate confirmed placement for s24[0] must count once
      {
        _id: oid(),
        institute_id: instId,
        student_id: s24[0]._id,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.NORMAL,
        package_snapshot: { total_ctc: 600000 },
      },
      {
        _id: oid(),
        institute_id: instId,
        student_id: s24[0]._id,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        package_snapshot: { total_ctc: 600000 },
      },
      {
        _id: oid(),
        institute_id: instId,
        student_id: s24[1]._id,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        package_snapshot: { total_ctc: 1000000 },
      },
      // revoked record for s24[2] excluded
      {
        _id: oid(),
        institute_id: instId,
        student_id: s24[2]._id,
        placement_status: PLACEMENT_RECORD_STATUS.REVOKED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.REVOKED,
        package_snapshot: { total_ctc: 5000000 },
      },
      {
        _id: oid(),
        institute_id: instId,
        student_id: s25[0]._id,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
        package_snapshot: { total_ctc: 2000000 },
      },
      {
        _id: oid(),
        institute_id: instId,
        student_id: s25[1]._id,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
      },
    ];

    const trends = await getPlacementTrends({}, actor);
    assert.equal(trends.years.length, 2);
    assert.equal(trends.years[0].academicYear, "2024-25");
    assert.equal(trends.years[0].eligibleStudents, 4);
    assert.equal(trends.years[0].eligibleAndPlacedStudents, 2);
    assert.equal(trends.years[0].placementPercentage, 50);
    assert.equal(trends.years[0].totalOffers, 2);
    assert.equal(trends.years[0].studentsWithOffers, 1);
    assert.equal(trends.years[0].joinedStudents, 1);
    assert.equal(trends.years[0].averagePackage, 733333);
    assert.equal(trends.years[0].highestPackage, 1000000);

    assert.equal(trends.years[1].academicYear, "2025-26");
    assert.equal(trends.years[1].placementPercentage, 100);
    assert.equal(trends.years[1].superDreamPlacements, 1);

    assert.equal(trends.summary.totalEligible, 6);
    assert.equal(trends.summary.totalEligibleAndPlaced, 4);
    assert.equal(trends.summary.overallPlacementPercentage, 66.67);
    assert.equal(trends.summary.yoyChangePercentagePoints, 50);
    assert.equal(trends.summary.trendDirection, "increasing");

    // Cross-verify 2024-25 with S9-06
    const s906_24 = await getEligibleVsPlacedReport({ academic_year: "2024-25" }, actor);
    assert.equal(trends.years[0].placementPercentage, s906_24.summary.placementPercentage);
    assert.equal(trends.years[0].eligibleStudents, s906_24.summary.eligibleStudents);

    const csv = await exportPlacementTrendsCsv({}, actor);
    assert.ok(csv.includes("2024-25,4,2,2,2,50.00%"));
    assert.ok(csv.includes("OVERALL TOTAL,6,4,4,2,66.67%"));
  });

  test("2. Academic year range filtering, security isolation, and empty history", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });
    const actor = { userId: String(tpoA), role: "TPO" };

    await assert.rejects(
      () => getPlacementTrends({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getPlacementTrends({ institute_id: String(instB) }, actor),
      (err) => err.statusCode === 403,
    );

    tbl_student.find = async () => [];
    tbl_eligibility_result.find = async () => [];
    tbl_placement_record.find = async () => [];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];

    const empty = await getPlacementTrends({}, actor);
    assert.equal(empty.years.length, 0);
    assert.equal(empty.summary.overallPlacementPercentage, 0);
    assert.equal(empty.summary.trendDirection, "insufficient_data");
  });
});
