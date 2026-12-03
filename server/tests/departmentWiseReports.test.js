import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_branch from "../src/modules/branch/branch.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  getDepartmentWiseReport,
  exportDepartmentWiseReportCsv,
} from "../src/modules/analytics/placementAnalytics.service.js";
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
  placementFind: tbl_placement_record.find,
  offerFind: tbl_offer.find,
  joiningFind: tbl_joining_status.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_student.find = originals.studentFind;
  tbl_branch.find = originals.branchFind;
  tbl_placement_record.find = originals.placementFind;
  tbl_offer.find = originals.offerFind;
  tbl_joining_status.find = originals.joiningFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

function makeStudent(branchId, instId, overrides = {}) {
  return {
    _id: oid(),
    institute_id: instId,
    branch_id: branchId,
    academic_status: ACADEMIC_STATUS.ACTIVE,
    student_status: STATUS.ACTIVE,
    academic_year: "2025-26",
    academic_batch: "2026",
    ...overrides,
  };
}

describe("S9-02 Department-wise Placement & Institutional Reports", () => {
  test("1. Department grouping by branch_id, distinct student counting, and overall raw-count totals (110/150 = 73.33%)", async () => {
    const instId = oid();
    const tpoId = oid();
    const cseId = oid();
    const itId = oid();
    const mechId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_branch.find = async () => [
      { _id: cseId, branch_name: "Computer Engineering" },
      { _id: itId, branch_name: "Information Technology" },
      { _id: mechId, branch_name: "Mechanical Engineering" },
    ];

    // CSE: 100 eligible, 80 placed (80.00%) + 5 ineligible
    // IT: 50 eligible, 30 placed (60.00%)
    // Mech: 0 eligible, 2 ineligible -> 0.00%
    // Totals: 150 eligible, 110 placed -> 73.33% (NOT average of percentages (80+60+0)/3)
    const cseEligible = Array.from({ length: 100 }, () => makeStudent(cseId, instId));
    const cseIneligible = Array.from({ length: 5 }, () =>
      makeStudent(cseId, instId, { academic_status: ACADEMIC_STATUS.GRADUATED }),
    );
    const itEligible = Array.from({ length: 50 }, () => makeStudent(itId, instId));
    const mechIneligible = Array.from({ length: 2 }, () =>
      makeStudent(mechId, instId, { student_status: STATUS.INACTIVE }),
    );

    tbl_student.find = async () => [
      ...cseEligible,
      ...cseIneligible,
      ...itEligible,
      ...mechIneligible,
    ];

    // Give first CSE student duplicate confirmed placement records to verify distinct student counting
    const csePlacements = cseEligible.slice(0, 80).map((s, idx) => ({
      _id: oid(),
      student_id: s._id,
      institute_id: instId,
      placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
      verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
      verified: true,
      package_snapshot: { total_ctc: idx === 0 ? 1200000 : 600000 },
      dream_company_type:
        idx < 2
          ? DREAM_COMPANY_CLASSIFICATION.SUPER_DREAM
          : idx < 7
            ? DREAM_COMPANY_CLASSIFICATION.DREAM_COMPANY
            : DREAM_COMPANY_CLASSIFICATION.NORMAL,
    }));
    csePlacements.push({
      _id: oid(),
      student_id: cseEligible[0]._id,
      institute_id: instId,
      placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
      verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
      verified: true,
      package_snapshot: { total_ctc: 1400000 },
      dream_company_type: DREAM_COMPANY_CLASSIFICATION.NORMAL,
    });
    // Also add excluded records (cancelled, revoked, pending) that must NOT count toward placed_students
    csePlacements.push({
      _id: oid(),
      student_id: cseEligible[90]._id,
      institute_id: instId,
      placement_status: PLACEMENT_RECORD_STATUS.CANCELLED,
      verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
      package_snapshot: { total_ctc: 9900000 },
    });
    csePlacements.push({
      _id: oid(),
      student_id: cseEligible[91]._id,
      institute_id: instId,
      placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
      verification_status: PLACEMENT_VERIFICATION_STATUS.REVOKED,
    });
    csePlacements.push({
      _id: oid(),
      student_id: cseEligible[92]._id,
      institute_id: instId,
      placement_status: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION,
      verification_status: PLACEMENT_VERIFICATION_STATUS.PENDING,
    });

    const itPlacements = itEligible.slice(0, 30).map((s) => ({
      _id: oid(),
      student_id: s._id,
      institute_id: instId,
      placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
      verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
      verified: true,
      package_snapshot: { total_ctc: 500000 },
    }));

    tbl_placement_record.find = async () => [...csePlacements, ...itPlacements];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];

    const report = await getDepartmentWiseReport({}, actor);
    assert.equal(report.departments.length, 3);

    const cse = report.departments.find((d) => d.department_id === String(cseId));
    const it = report.departments.find((d) => d.department_id === String(itId));
    const mech = report.departments.find((d) => d.department_id === String(mechId));

    assert.equal(cse.department_name, "Computer Engineering");
    assert.equal(cse.total_students, 105);
    assert.equal(cse.eligible_students, 100);
    assert.equal(cse.not_eligible_students, 5);
    assert.equal(cse.placed_students, 80);
    assert.equal(cse.not_placed_students, 20);
    assert.equal(cse.placement_percentage, 80);
    assert.equal(cse.dream_placements, 5);
    assert.equal(cse.super_dream_placements, 2);
    assert.equal(cse.highest_package, 1400000);
    assert.equal(cse.lowest_package, 600000);

    assert.equal(it.eligible_students, 50);
    assert.equal(it.placed_students, 30);
    assert.equal(it.placement_percentage, 60);

    assert.equal(mech.eligible_students, 0);
    assert.equal(mech.placed_students, 0);
    assert.equal(mech.placement_percentage, 0);
    assert.equal(mech.average_package, null);
    assert.equal(mech.highest_package, null);
    assert.equal(mech.lowest_package, null);

    // Overall totals: 110 / 150 = 73.33%
    assert.equal(report.totals.eligible_students, 150);
    assert.equal(report.totals.placed_students, 110);
    assert.equal(report.totals.not_placed_students, 40);
    assert.equal(report.totals.placement_percentage, 73.33);
    assert.equal(report.totals.formatted_percentage, "73.33%");
  });

  test("2. Separate offer, joining, and placement metrics + average_package null when no package data", async () => {
    const instId = oid();
    const tpoId = oid();
    const eceId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_branch.find = async () => [{ _id: eceId, branch_name: "Electronics & Comm" }];
    const s1 = makeStudent(eceId, instId);
    const s2 = makeStudent(eceId, instId);
    tbl_student.find = async () => [s1, s2];
    tbl_placement_record.find = async () => [];
    tbl_offer.find = async () => [
      { _id: oid(), student_id: s1._id, institute_id: instId, status: OFFER_STATUS.ACCEPTED },
      { _id: oid(), student_id: s1._id, institute_id: instId, status: OFFER_STATUS.DECLINED },
      { _id: oid(), student_id: s2._id, institute_id: instId, status: OFFER_STATUS.SENT },
    ];
    tbl_joining_status.find = async () => [
      { _id: oid(), student_id: s1._id, institute_id: instId, status: JOINING_STATUS.JOINED },
    ];

    const report = await getDepartmentWiseReport({}, actor);
    const ece = report.departments[0];
    assert.equal(ece.placed_students, 0);
    assert.equal(ece.students_with_offers, 2);
    assert.equal(ece.total_offers, 3);
    assert.equal(ece.accepted_offers, 1);
    assert.equal(ece.declined_offers, 1);
    assert.equal(ece.pending_offers, 1);
    assert.equal(ece.joined_students, 1);
    assert.equal(ece.average_package, null);
  });

  test("3. Filters validation & forwarding (academic_year, batch, department_id, course_id, placement_type, start_date/end_date)", async () => {
    const instId = oid();
    const tpoId = oid();
    const deptId = oid();
    const courseId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    let capturedStudentFilter = null;
    let capturedPlacementFilter = null;
    tbl_student.find = async (q) => {
      capturedStudentFilter = q;
      return [];
    };
    tbl_placement_record.find = async (q) => {
      capturedPlacementFilter = q;
      return [];
    };
    tbl_branch.find = async () => [];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];

    await getDepartmentWiseReport(
      {
        academic_year: "2025-26",
        batch: "2026",
        department_id: String(deptId),
        course_id: String(courseId),
        placement_type: PLACEMENT_TYPE.FULL_TIME,
        start_date: "2026-01-01",
        end_date: "2026-06-30",
      },
      actor,
    );

    assert.equal(capturedStudentFilter.academic_year, "2025-26");
    assert.equal(capturedStudentFilter.academic_batch, "2026");
    assert.equal(String(capturedStudentFilter.branch_id), String(deptId));
    assert.equal(String(capturedStudentFilter.degree_id), String(courseId));
    assert.equal(capturedPlacementFilter.placement_type, PLACEMENT_TYPE.FULL_TIME);
    assert.ok(capturedPlacementFilter.placement_date.$gte instanceof Date);
    assert.ok(capturedPlacementFilter.placement_date.$lte instanceof Date);

    await assert.rejects(
      () =>
        getDepartmentWiseReport(
          { start_date: "2026-06-30", end_date: "2026-01-01" },
          actor,
        ),
      (err) => err.statusCode === 400,
    );
  });

  test("4. CSV export consistency with JSON report", async () => {
    const instId = oid();
    const tpoId = oid();
    const deptId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    tbl_branch.find = async () => [{ _id: deptId, branch_name: "Civil, Structural & Env" }];
    const s1 = makeStudent(deptId, instId);
    const s2 = makeStudent(deptId, instId);
    tbl_student.find = async () => [s1, s2];
    tbl_placement_record.find = async () => [
      {
        _id: oid(),
        student_id: s1._id,
        institute_id: instId,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        verified: true,
        ctc_annual: 750000,
      },
    ];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];

    const csv = await exportDepartmentWiseReportCsv({}, actor);
    assert.equal(typeof csv, "string");
    const lines = csv.trim().split("\n");
    assert.equal(lines.length, 3); // header + 1 dept + OVERALL TOTAL
    assert.ok(lines[1].startsWith('"Civil, Structural & Env",2,2,1,1,50.00%'));
    assert.ok(lines[2].startsWith("OVERALL TOTAL,2,2,1,1,50.00%"));
  });

  test("5. Security: Student rejected (403) & Cross-institute TPO rejected (403)", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });

    await assert.rejects(
      () => getDepartmentWiseReport({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await assert.rejects(
      () =>
        getDepartmentWiseReport(
          { institute_id: String(instB) },
          { userId: String(tpoA), role: "TPO" },
        ),
      (err) => err.statusCode === 403,
    );
  });
});
