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
import { getInstitutionalDashboardAnalytics } from "../src/modules/analytics/institutionalDashboard.service.js";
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

describe("S9-10 Institutional Dashboard Analytics", () => {
  test("1. Computes executiveSummary (best dept, top company), placementPerformance, recruitmentFunnel, dreamCompanies, and enforces College role scoping", async () => {
    const collegeId = oid();
    const deptA = oid();
    const deptB = oid();
    const comp1 = oid();
    const s1 = oid();
    const s2 = oid();
    const s3 = oid();

    // College role actor scoped to collegeId
    const collegeActor = { userId: String(collegeId), role: "College", collegeId: String(collegeId) };

    tbl_branch.find = async () => [
      { _id: deptA, branch_name: "Computer Engineering" },
      { _id: deptB, branch_name: "Mechanical Engineering" },
    ];
    tbl_company.find = async () => [{ _id: comp1, company_name: "Alpha Global" }];
    tbl_jobpost.find = async () => [];
    PlacementDrive.find = async () => [];
    tbl_application.find = async () => [];
    tbl_eligibility_result.find = async () => [];
    tbl_student.find = async () => [
      { _id: s1, institute_id: collegeId, branch_id: deptA, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s2, institute_id: collegeId, branch_id: deptB, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
      { _id: s3, institute_id: collegeId, branch_id: deptB, academic_year: "2025-26", academic_status: ACADEMIC_STATUS.ACTIVE, student_status: STATUS.ACTIVE },
    ];
    tbl_offer.find = async () => [
      { _id: oid(), institute_id: collegeId, company_id: comp1, student_id: s1, status: OFFER_STATUS.ACCEPTED },
    ];
    tbl_joining_status.find = async () => [
      { _id: oid(), institute_id: collegeId, company_id: comp1, student_id: s1, status: JOINING_STATUS.JOINED },
    ];
    tbl_placement_record.find = async () => [
      {
        _id: oid(),
        institute_id: collegeId,
        company_id: comp1,
        student_id: s1,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        dream_company_type: DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM,
        package_snapshot: { total_ctc: 2500000 },
      },
    ];

    const res = await getInstitutionalDashboardAnalytics({}, collegeActor);
    assert.equal(res.summary.eligibleStudents, 3);
    assert.equal(res.summary.uniqueStudentsPlaced, 1);
    assert.equal(res.summary.placementPercentage, 33.33);
    assert.equal(res.executiveSummary.bestPerformingDepartment.department_name, "Computer Engineering");
    assert.equal(res.executiveSummary.bestPerformingDepartment.placement_percentage, 100);
    assert.equal(res.executiveSummary.topRecruitingCompany.company_name, "Alpha Global");
    assert.equal(res.executiveSummary.superDreamPlacements, 1);
    assert.equal(res.placementPerformance.eligibleButNotPlaced, 2);
    assert.equal(res.recruitmentFunnel.placed, 1);
    assert.equal(res.dreamCompanies.superDreamPlacements, 1);
  });

  test("2. Rejects unauthorized Student role and cross-institute College access", async () => {
    const collegeA = oid();
    const collegeB = oid();

    await assert.rejects(
      () => getInstitutionalDashboardAnalytics({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        getInstitutionalDashboardAnalytics(
          { institute_id: String(collegeB) },
          { userId: String(collegeA), role: "College", collegeId: String(collegeA) },
        ),
      (err) => err.statusCode === 403,
    );
  });
});
