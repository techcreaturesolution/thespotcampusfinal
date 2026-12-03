import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_branch from "../src/modules/branch/branch.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import PlacementDrive from "../src/modules/placementDrive/placementDrive.model.js";
import tbl_application from "../src/modules/application/application.model.js";
import tbl_eligibility_result from "../src/modules/eligibility/eligibilityResult.model.js";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import { getTpoDashboardAnalytics } from "../src/modules/analytics/tpoDashboard.service.js";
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
  branchFind: tbl_branch.find,
  companyFind: tbl_company.find,
  jobFind: tbl_jobpost.find,
  driveFind: PlacementDrive.find,
  appFind: tbl_application.find,
  eligFind: tbl_eligibility_result.find,
  offerFind: tbl_offer.find,
  joiningFind: tbl_joining_status.find,
  placementFind: tbl_placement_record.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_student.find = originals.studentFind;
  tbl_branch.find = originals.branchFind;
  tbl_company.find = originals.companyFind;
  tbl_jobpost.find = originals.jobFind;
  PlacementDrive.find = originals.driveFind;
  tbl_application.find = originals.appFind;
  tbl_eligibility_result.find = originals.eligFind;
  tbl_offer.find = originals.offerFind;
  tbl_joining_status.find = originals.joiningFind;
  tbl_placement_record.find = originals.placementFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S9-09 TPO Dashboard Analytics", () => {
  test("1. Composes S9-01..S9-07 consistently with Offers, Joining, Verification, Packages, and Multiple-Offer deduplication", async () => {
    const instId = oid();
    const tpoId = oid();
    const deptId = oid();
    const compId = oid();
    const s1 = oid();
    const s2 = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_branch.find = async () => [{ _id: deptId, branch_name: "Computer Engineering" }];
    tbl_company.find = async () => [{ _id: compId, company_name: "Acme Tech" }];
    tbl_jobpost.find = async () => [];
    PlacementDrive.find = async () => [];
    tbl_application.find = async () => [];
    tbl_eligibility_result.find = async () => [];
    tbl_student.find = async () => [
      { _id: s1, institute_id: instId, branch_id: deptId, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s2, institute_id: instId, branch_id: deptId, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
    ];
    // s1 received 2 offers (1 accepted, 1 declined)
    tbl_offer.find = async () => [
      { _id: oid(), institute_id: instId, company_id: compId, student_id: s1, status: OFFER_STATUS.ACCEPTED },
      { _id: oid(), institute_id: instId, company_id: compId, student_id: s1, status: OFFER_STATUS.DECLINED },
    ];
    tbl_joining_status.find = async () => [
      { _id: oid(), institute_id: instId, company_id: compId, student_id: s1, status: JOINING_STATUS.JOINED },
    ];
    tbl_placement_record.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        company_id: compId,
        student_id: s1,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY,
        package_snapshot: { total_ctc: 1200000 },
      },
    ];

    const res = await getTpoDashboardAnalytics({}, actor);
    assert.equal(res.summary.eligibleStudents, 2);
    assert.equal(res.summary.uniqueStudentsPlaced, 1);
    assert.equal(res.summary.placementPercentage, 50);
    assert.equal(res.summary.studentsWithOffers, 1);
    assert.equal(res.summary.acceptedOffers, 1);
    assert.equal(res.summary.joinedStudents, 1);
    assert.equal(res.summary.verifiedPlacements, 1);
    assert.equal(res.summary.averagePackage, 1200000);
    assert.equal(res.summary.dreamPlacements, 1);

    assert.equal(res.offers.totalOffers, 2);
    assert.equal(res.offers.declinedOffers, 1);
    assert.equal(res.departments.length, 1);
    assert.equal(res.companies.length, 1);
    assert.equal(res.trends.length, 1);
    assert.ok(res.lastUpdatedAt);
  });

  test("2. Security isolation & empty dataset handling", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });
    const actor = { userId: String(tpoA), role: "TPO" };

    await assert.rejects(
      () => getTpoDashboardAnalytics({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getTpoDashboardAnalytics({ institute_id: String(instB) }, actor),
      (err) => err.statusCode === 403,
    );

    tbl_student.find = async () => [];
    tbl_branch.find = async () => [];
    tbl_company.find = async () => [];
    tbl_jobpost.find = async () => [];
    PlacementDrive.find = async () => [];
    tbl_application.find = async () => [];
    tbl_eligibility_result.find = async () => [];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];
    tbl_placement_record.find = async () => [];

    const empty = await getTpoDashboardAnalytics({}, actor);
    assert.equal(empty.summary.eligibleStudents, 0);
    assert.equal(empty.summary.uniqueStudentsPlaced, 0);
    assert.equal(empty.summary.placementPercentage, 0);
    assert.equal(empty.summary.averagePackage, null);
  });
});
