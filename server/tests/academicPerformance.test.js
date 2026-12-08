import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_academic_semester_record, {
  tbl_academic_grading_rule,
} from "../src/modules/readiness/academicPerformance.model.js";
import {
  calculateAcademicConsistency,
  calculateBacklogPerformance,
  calculateSemesterPerformance,
  calculateSubjectPerformance,
  evaluateAcademicPerformance,
  getAcademicReadinessProfile,
  normalizeAcademicScore,
  upsertAcademicGradingRule,
  upsertAcademicSemesterRecord,
} from "../src/modules/readiness/academicPerformance.service.js";
import tbl_student_readiness_score, {
  tbl_readiness_config,
  tbl_score_component,
  tbl_student_readiness_history,
} from "../src/modules/readiness/readiness.model.js";
import { recalculateStudentReadiness } from "../src/modules/readiness/readiness.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_academic_history from "../src/modules/academicProfile/academicHistory.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    sort() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return c;
}

async function withMocks(mocks, fn) {
  const saved = [];
  for (const [obj, key, impl] of mocks) {
    saved.push([obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
    obj[key] = impl;
  }
  try {
    return await fn();
  } finally {
    for (const [obj, key, desc] of saved.reverse()) {
      if (desc) Object.defineProperty(obj, key, desc);
      else delete obj[key];
    }
  }
}

describe("S13-03 Academic Performance Component", () => {
  it("normalizes 10-point CGPA, 4-point GPA, percentage, and custom multiplier-offset formulas, rejecting invalid values", () => {
    assert.equal(normalizeAcademicScore(8.5, { scale_type: "CGPA_10", max_scale: 10, conversion_formula: "LINEAR" }), 85);
    assert.equal(normalizeAcademicScore(3.6, { scale_type: "GPA_4", max_scale: 4, conversion_formula: "LINEAR" }), 90);
    assert.equal(normalizeAcademicScore(78.5, { scale_type: "PERCENTAGE", max_scale: 100, conversion_formula: "DIRECT_PERCENTAGE" }), 78.5);
    // Custom formula: (8.0 * 9.5) - 0 = 76
    assert.equal(normalizeAcademicScore(8.0, { scale_type: "CUSTOM", max_scale: 10, conversion_formula: "MULTIPLIER_MINUS_OFFSET", multiplier: 9.5, offset: 0 }), 76);
    // Out-of-scale / negative rejected
    assert.equal(normalizeAcademicScore(11, { scale_type: "CGPA_10", max_scale: 10 }), null);
    assert.equal(normalizeAcademicScore(-1, { scale_type: "CGPA_10", max_scale: 10 }), null);
    assert.equal(normalizeAcademicScore(null, { scale_type: "CGPA_10", max_scale: 10 }), null);
  });

  it("calculates semester performance excluding incomplete/pending & duplicate semesters, and computes consistency trend", () => {
    const rule = { scale_type: "CGPA_10", max_scale: 10, conversion_formula: "LINEAR", min_semesters_for_consistency: 2 };
    const semRecords = [
      { semester_number: 1, sgpa: 7.0, earned_credits: 20, result_status: "PUBLISHED" },
      { semester_number: 1, sgpa: 9.9, earned_credits: 20, result_status: "PUBLISHED" }, // duplicate sem 1 ignored
      { semester_number: 2, sgpa: 8.0, earned_credits: 24, result_status: "FINALIZED" },
      { semester_number: 3, sgpa: 9.0, earned_credits: 24, result_status: "PUBLISHED" },
      { semester_number: 4, sgpa: 0, earned_credits: 20, result_status: "PENDING" }, // pending excluded, not treated as 0
    ];

    const avgPerf = calculateSemesterPerformance(semRecords, [], rule, "AVERAGE");
    assert.equal(avgPerf.completed_count, 3);
    assert.equal(avgPerf.score, 80); // (70 + 80 + 90) / 3

    const latestPerf = calculateSemesterPerformance(semRecords, [], rule, "LATEST");
    assert.equal(latestPerf.score, 90);

    const improving = calculateAcademicConsistency(avgPerf, rule);
    assert.equal(improving.trend, "IMPROVING");
    assert.equal(improving.delta, 20);
    assert.equal(improving.missing_data, false);

    // Insufficient history does not penalize
    const singleSem = calculateAcademicConsistency({ semesters: [{ semester_number: 1, percentage: 75 }] }, rule);
    assert.equal(singleSem.trend, "INSUFFICIENT_HISTORY");
    assert.equal(singleSem.missing_data, true);
    assert.equal(singleSem.score, null);
  });

  it("calculates credit-weighted subject performance and distinguishes active vs cleared vs pending backlogs", () => {
    const semRecords = [
      {
        semester_number: 1,
        result_status: "PUBLISHED",
        active_backlogs: 1,
        cleared_backlogs: 1,
        subjects: [
          { subject_code: "CS101", subject_name: "DSA", marks_obtained: 90, max_marks: 100, credits: 4, result_status: "PASS", is_backlog: false },
          { subject_code: "CS102", subject_name: "Math", marks_obtained: 60, max_marks: 100, credits: 2, result_status: "PASS", is_backlog: true, backlog_cleared: true },
          { subject_code: "CS103", subject_name: "OS", marks_obtained: 30, max_marks: 100, credits: 2, result_status: "FAIL", is_backlog: true, backlog_cleared: false },
          { subject_code: "CS104", subject_name: "Lab", marks_obtained: null, max_marks: 100, credits: 1, result_status: "PENDING" },
        ],
      },
    ];

    const subPerf = calculateSubjectPerformance(semRecords);
    // Credit-weighted: (90*4 + 60*2 + 30*2) / (4+2+2) = 540 / 8 = 67.5
    assert.equal(subPerf.credit_weighted, true);
    assert.equal(subPerf.score, 67.5);
    assert.equal(subPerf.passed_subjects, 2);
    assert.equal(subPerf.failed_subjects, 1);
    assert.equal(subPerf.pending_subjects, 1);

    const backlogPerf = calculateBacklogPerformance(
      { student_total_backlog: "1" },
      semRecords,
      { backlog_penalty_per_active: 15, cleared_backlog_penalty: 3 },
    );
    // 100 - 1*15 - 1*3 = 82
    assert.equal(backlogPerf.active_backlogs, 1);
    assert.equal(backlogPerf.cleared_backlogs, 1);
    assert.equal(backlogPerf.score, 82);
  });

  it("enforces student self-isolation, coordinator-only grading rule/semester updates, and integrates with S13-01", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const tpo = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };
    const college = { userId: new mongoose.Types.ObjectId(), role: "College", instituteId: instId };

    await assert.rejects(
      () => getAcademicReadinessProfile(stuB, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => upsertAcademicGradingRule({ scale_type: "GPA_4", max_scale: 4 }, tpo),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => upsertAcademicSemesterRecord(stuA, { semester_number: 1, sgpa: 12 }, college),
      (err) => err.statusCode === 400,
    );

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuA, institute_id: instId, cgpa: 8.5, student_total_backlog: "0" })],
        [tbl_academic_grading_rule, "findOne", () => makeChain(null)],
        [tbl_academic_semester_record, "find", () => makeChain([
          { semester_number: 1, sgpa: 8.0, result_status: "PUBLISHED", subjects: [{ subject_code: "CS1", subject_name: "C", marks_obtained: 80, max_marks: 100, credits: 4, result_status: "PASS" }] },
          { semester_number: 2, sgpa: 9.0, result_status: "PUBLISHED", subjects: [{ subject_code: "CS2", subject_name: "DS", marks_obtained: 90, max_marks: 100, credits: 4, result_status: "PASS" }] },
        ])],
        [tbl_academic_history, "find", () => makeChain([])],
        [tbl_paper, "find", () => makeChain([{ exam_id: "e1", evaluation_status: "evaluated", percentage: 82 }])],
        [tbl_readiness_config, "findOne", () => makeChain(null)],
        [tbl_score_component, "find", () => makeChain([])],
        [tbl_student_readiness_score, "findOneAndUpdate", async (_f, u) => u],
        [tbl_student_readiness_history, "create", async (d) => d],
      ],
      async () => {
        const acad = await evaluateAcademicPerformance(stuA, { instituteId: instId });
        assert.ok(acad.overall_academic_score >= 80);
        assert.equal(acad.evidence_coverage_percentage, 100);
        assert.equal(acad.consistency.trend, "IMPROVING");

        const readiness = await recalculateStudentReadiness(stuA, { instituteId: instId, triggerSource: "MANUAL" });
        assert.equal(readiness.calculation_status, "CALCULATED");
        const acadCat = readiness.category_breakdown.find((c) => c.key === "ACADEMIC");
        assert.equal(acadCat.score, acad.overall_academic_score);
      },
    );
  });
});
