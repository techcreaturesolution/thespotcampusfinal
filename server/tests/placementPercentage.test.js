import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  getPlacementPercentage,
  getPlacementPercentageDrilldown,
} from "../src/modules/analytics/placementAnalytics.service.js";
import {
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_VERIFICATION_STATUS,
} from "../src/utils/constants.js";

const originals = {
  studentFind: tbl_student.find,
  studentAggregate: tbl_student.aggregate,
  placementFind: tbl_placement_record.find,
  placementAggregate: tbl_placement_record.aggregate,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_student.find = originals.studentFind;
  tbl_student.aggregate = originals.studentAggregate;
  tbl_placement_record.find = originals.placementFind;
  tbl_placement_record.aggregate = originals.placementAggregate;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S9-01 Placement Percentage Analytics", () => {
  test("1. Calculation rules: 425/500 = 85%, 0/500 = 0%, 500/500 = 100%, 0/0 safe zero, decimal rounding", async () => {
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    // 425 / 500 = 85%
    const students500 = Array.from({ length: 500 }, () => ({ _id: oid() }));
    tbl_student.find = async () => students500;
    tbl_placement_record.find = async () =>
      students500.slice(0, 425).map((s) => ({
        student_id: s._id,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
      }));
    const res85 = await getPlacementPercentage({}, actor);
    assert.equal(res85.eligible_students, 500);
    assert.equal(res85.placed_students, 425);
    assert.equal(res85.not_placed_students, 75);
    assert.equal(res85.placement_percentage, 85);
    assert.equal(res85.formatted_percentage, "85.00%");
    assert.equal(res85.has_data, true);

    // 0 / 500 = 0%
    tbl_placement_record.find = async () => [];
    const res0 = await getPlacementPercentage({}, actor);
    assert.equal(res0.placement_percentage, 0);
    assert.equal(res0.has_data, true);

    // 500 / 500 = 100%
    tbl_placement_record.find = async () =>
      students500.map((s) => ({
        student_id: s._id,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
      }));
    const res100 = await getPlacementPercentage({}, actor);
    assert.equal(res100.placement_percentage, 100);

    // 0 / 0 = safe zero
    tbl_student.find = async () => [];
    const resEmpty = await getPlacementPercentage({}, actor);
    assert.equal(resEmpty.eligible_students, 0);
    assert.equal(resEmpty.placed_students, 0);
    assert.equal(resEmpty.placement_percentage, 0);
    assert.equal(resEmpty.has_data, false);

    // Decimal rounding: 1 / 3 = 33.33%
    const s3 = [{ _id: oid() }, { _id: oid() }, { _id: oid() }];
    tbl_student.find = async () => s3;
    tbl_placement_record.find = async () => [
      { student_id: s3[0]._id, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED },
    ];
    const resThird = await getPlacementPercentage({}, actor);
    assert.equal(resThird.placement_percentage, 33.33);
  });

  test("2. Duplicate student prevention & status filtering (CONFIRMED counted; PENDING/CANCELLED/REVOKED excluded)", async () => {
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const s1 = oid();
    const s2 = oid();
    const s3 = oid();
    const s4 = oid();

    tbl_student.find = async () => [{ _id: s1 }, { _id: s2 }, { _id: s3 }, { _id: s4 }];
    tbl_placement_record.find = async () => [
      // s1 has 2 confirmed records -> counted once
      { student_id: s1, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED },
      { student_id: s1, placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED },
      // s2 is pending verification -> excluded
      { student_id: s2, placement_status: PLACEMENT_RECORD_STATUS.PENDING_VERIFICATION },
      // s3 is cancelled -> excluded
      { student_id: s3, placement_status: PLACEMENT_RECORD_STATUS.CANCELLED },
      // s4 has revoked verification -> excluded
      {
        student_id: s4,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.REVOKED,
      },
    ];

    const res = await getPlacementPercentage({}, { userId: String(tpoId), role: "TPO" });
    assert.equal(res.eligible_students, 4);
    assert.equal(res.placed_students, 1);
    assert.equal(res.placement_percentage, 25);

    const drilldown = await getPlacementPercentageDrilldown(
      {},
      { userId: String(tpoId), role: "TPO" },
    );
    assert.deepEqual(drilldown.placed_student_ids, [String(s1)]);
    assert.equal(drilldown.not_placed_student_ids.length, 3);
  });

  test("3. Dimension filters & Mongo aggregation path are passed cleanly", async () => {
    const instId = oid();
    const tpoId = oid();
    const deptId = oid();
    const courseId = oid();
    const driveId = oid();
    const companyId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });

    let capturedStudentMatch = null;
    let capturedPlacementMatch = null;
    const s1 = oid();

    tbl_student.aggregate = async (pipeline) => {
      capturedStudentMatch = pipeline[0].$match;
      return [{ _id: s1 }];
    };
    tbl_placement_record.aggregate = async (pipeline) => {
      capturedPlacementMatch = pipeline[0].$match;
      return [{ _id: s1 }];
    };

    const res = await getPlacementPercentage(
      {
        academic_year: "2026-27",
        batch: "2027",
        department_id: String(deptId),
        course_id: String(courseId),
        placement_drive_id: String(driveId),
        company_id: String(companyId),
        placement_type: "FULL_TIME",
        start_date: "2026-01-01",
        end_date: "2026-12-31",
      },
      { userId: String(tpoId), role: "TPO" },
    );

    assert.equal(capturedStudentMatch.academic_year, "2026-27");
    assert.equal(capturedStudentMatch.academic_batch, "2027");
    assert.equal(String(capturedStudentMatch.branch_id), String(deptId));
    assert.equal(String(capturedStudentMatch.degree_id), String(courseId));
    assert.equal(String(capturedPlacementMatch.placement_drive_id), String(driveId));
    assert.equal(String(capturedPlacementMatch.company_id), String(companyId));
    assert.equal(capturedPlacementMatch.placement_type, "FULL_TIME");
    assert.equal(res.placement_percentage, 100);
  });

  test("4. Security: blocks Student, unauthorized roles, and cross-institute TPO override", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });

    await assert.rejects(
      () => getPlacementPercentage({}, { userId: String(oid()), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getPlacementPercentage({}, { userId: String(oid()), role: "Company" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        getPlacementPercentage(
          { institute_id: String(instB) },
          { userId: String(tpoA), role: "TPO" },
        ),
      (err) => err.statusCode === 403,
    );
  });
});
