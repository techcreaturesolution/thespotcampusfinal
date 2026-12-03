import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_branch from "../src/modules/branch/branch.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  exportUniqueStudentsPlacedCsv,
  getUniqueStudentsPlaced,
} from "../src/modules/analytics/uniqueStudentsPlaced.service.js";
import { getPlacementPercentage } from "../src/modules/analytics/placementAnalytics.service.js";
import {
  ACADEMIC_STATUS,
  DREAM_COMPANY_CLASSIFICATION,
  JOINING_STATUS,
  OFFER_STATUS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_TYPE,
  PLACEMENT_VERIFICATION_STATUS,
  STATUS,
} from "../src/utils/constants.js";

const originals = {
  studentFind: tbl_student.find,
  branchFind: tbl_branch.find,
  companyFind: tbl_company.find,
  offerFind: tbl_offer.find,
  joiningFind: tbl_joining_status.find,
  placementFind: tbl_placement_record.find,
  placementAggregate: tbl_placement_record.aggregate,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_student.find = originals.studentFind;
  tbl_branch.find = originals.branchFind;
  tbl_company.find = originals.companyFind;
  tbl_offer.find = originals.offerFind;
  tbl_joining_status.find = originals.joiningFind;
  tbl_placement_record.find = originals.placementFind;
  tbl_placement_record.aggregate = originals.placementAggregate;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S9-05 Unique Students Placed", () => {
  test("1. Counts distinct students across duplicate placement records, multiple offers/drives, excludes revoked/cancelled, and matches S9-01 numerator", async () => {
    const instId = oid();
    const tpoId = oid();
    const deptA = oid();
    const deptB = oid();
    const compX = oid();
    const compY = oid();
    const s1 = oid();
    const s2 = oid();
    const s3 = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_branch.find = async () => [
      { _id: deptA, branch_name: "Computer Engineering" },
      { _id: deptB, branch_name: "Mechanical Engineering" },
    ];
    tbl_company.find = async () => [
      { _id: compX, company_name: "Company X" },
      { _id: compY, company_name: "Company Y" },
    ];
    tbl_student.find = async () => [
      { _id: s1, institute_id: instId, branch_id: deptA, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s2, institute_id: instId, branch_id: deptB, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s3, institute_id: instId, branch_id: deptA, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
    ];
    // s1 has 2 offers (Company X & Company Y), s3 has accepted offer but no confirmed placement
    tbl_offer.find = async () => [
      { _id: oid(), institute_id: instId, company_id: compX, student_id: s1, status: OFFER_STATUS.DECLINED },
      { _id: oid(), institute_id: instId, company_id: compY, student_id: s1, status: OFFER_STATUS.ACCEPTED },
      { _id: oid(), institute_id: instId, company_id: compX, student_id: s3, status: OFFER_STATUS.ACCEPTED },
    ];
    tbl_joining_status.find = async () => [
      { _id: oid(), institute_id: instId, company_id: compY, student_id: s1, status: JOINING_STATUS.JOINED },
    ];
    // s1 has 2 CONFIRMED placement records at compY (must count as 1!)
    // s2 has 1 CONFIRMED placement at compX
    // s3 only has a REVOKED placement (must NOT count!)
    tbl_placement_record.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        company_id: compY,
        student_id: s1,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        placement_type: PLACEMENT_TYPE.FULL_TIME,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: compY,
        student_id: s1,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        placement_type: PLACEMENT_TYPE.FULL_TIME,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: compX,
        student_id: s2,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        placement_type: PLACEMENT_TYPE.INTERNSHIP,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.NORMAL,
      },
      {
        _id: oid(),
        institute_id: instId,
        company_id: compX,
        student_id: s3,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.REVOKED,
      },
    ];

    const res = await getUniqueStudentsPlaced({}, actor);
    assert.equal(res.uniqueStudentsPlaced, 2);
    assert.equal(res.eligibleStudents, 3);
    assert.equal(res.placementPercentage, 66.67);
    assert.equal(res.supportingMetrics.totalPlacementRecords, 3);
    assert.equal(res.supportingMetrics.totalOffers, 3);
    assert.equal(res.supportingMetrics.studentsWithAcceptedOffers, 2);
    assert.equal(res.supportingMetrics.studentsJoined, 1);

    // Must match S9-01 numerator identically
    const s901 = await getPlacementPercentage({}, actor);
    assert.equal(res.uniqueStudentsPlaced, s901.placed_students);
    assert.equal(res.eligibleStudents, s901.eligible_students);
    assert.equal(res.placementPercentage, s901.placement_percentage);

    // Company attribution: s1 had offer from compX, placed at compY
    const compXRow = res.breakdown.byCompany.find((c) => c.company_id === String(compX));
    const compYRow = res.breakdown.byCompany.find((c) => c.company_id === String(compY));
    assert.equal(compXRow.unique_students_placed, 1); // only s2
    assert.equal(compYRow.unique_students_placed, 1); // s1 counted once

    const csv = await exportUniqueStudentsPlacedCsv({}, actor);
    assert.ok(csv.includes("OVERALL,Unique Students Placed,2"));
    assert.ok(csv.includes("DEPARTMENT,Computer Engineering,1"));
  });

  test("2. Database aggregation path, security, validation, and zero state", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    const s1 = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });
    const actor = { userId: String(tpoA), role: "TPO" };

    let aggCalled = false;
    tbl_student.find = async () => [
      { _id: s1, institute_id: instA, academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
    ];
    tbl_placement_record.aggregate = async (pipeline) => {
      aggCalled = true;
      assert.ok(pipeline.some((st) => st.$group && st.$group._id === "$student_id"));
      return [{ _id: s1 }];
    };
    tbl_placement_record.find = async () => [];
    tbl_branch.find = async () => [];
    tbl_company.find = async () => [];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];

    const res = await getUniqueStudentsPlaced({}, actor);
    assert.equal(aggCalled, true);
    assert.equal(res.uniqueStudentsPlaced, 1);

    await assert.rejects(
      () => getUniqueStudentsPlaced({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getUniqueStudentsPlaced({ institute_id: String(instB) }, actor),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getUniqueStudentsPlaced({ start_date: "2026-09-01", end_date: "2026-01-01" }, actor),
      (err) => err.statusCode === 400,
    );

    tbl_student.find = async () => [];
    const zeroRes = await getUniqueStudentsPlaced({}, actor);
    assert.equal(zeroRes.uniqueStudentsPlaced, 0);
    assert.equal(zeroRes.placementPercentage, 0);
  });
});
