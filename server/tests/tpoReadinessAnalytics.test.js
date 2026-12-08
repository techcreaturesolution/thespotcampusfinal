import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  exportTpoReadinessReportCsv,
  getTpoReadinessAnalytics,
  getTpoStudentReadinessDrilldown,
} from "../src/modules/readiness/tpoReadinessAnalytics.service.js";
import tbl_student_readiness_score, {
  tbl_readiness_config,
  tbl_student_readiness_history,
} from "../src/modules/readiness/readiness.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_skill_gap_snapshot from "../src/modules/readiness/skillGap.model.js";
import tbl_improvement_recommendation from "../src/modules/readiness/recommendation.model.js";
import tbl_branch from "../src/modules/branch/branch.model.js";
import tbl_degree from "../src/modules/degree/degree.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    populate() { return c; },
    sort() { return c; },
    limit() { return c; },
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

describe("S13-13 TPO Readiness Analytics", () => {
  it("enforces TPO/Admin/Coordinator RBAC and cross-institute isolation", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getTpoReadinessAnalytics({}, { userId: new mongoose.Types.ObjectId(), role: "Student" }),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () => getTpoReadinessAnalytics({ institute_id: instB }, { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instA }),
      (err) => err.statusCode === 403,
    );

    await withMocks(
      [[tbl_student, "findById", () => makeChain({ _id: new mongoose.Types.ObjectId(), institute_id: instB })]],
      async () => {
        await assert.rejects(
          () => getTpoStudentReadinessDrilldown(new mongoose.Types.ObjectId(), { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instA }),
          (err) => err.statusCode === 403,
        );
      },
    );
  });

  it("computes institutional overview, classification distribution, batch/component analytics, and formula-safe CSV export", async () => {
    const instId = new mongoose.Types.ObjectId();
    const tpo = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };
    const s1 = new mongoose.Types.ObjectId();
    const s2 = new mongoose.Types.ObjectId();
    const s3 = new mongoose.Types.ObjectId();

    const students = [
      { _id: s1, student_name: "=Alice", student_email: "alice@test.edu", academic_batch: "2026", academic_year: "2025-26", institute_id: instId },
      { _id: s2, student_name: "Bob", student_email: "bob@test.edu", academic_batch: "2026", academic_year: "2025-26", institute_id: instId },
      { _id: s3, student_name: "Charlie", student_email: "charlie@test.edu", academic_batch: "2027", academic_year: "2025-26", institute_id: instId },
    ];
    const scores = [
      {
        student_id: s1,
        overall_score: 88,
        readiness_level: "Highly Ready",
        calculation_status: "CALCULATED",
        evidence_coverage_percentage: 100,
        config_version: 1,
        category_breakdown: [{ key: "CODING", score: 90, missing_data: false }],
      },
      {
        student_id: s2,
        overall_score: 42,
        readiness_level: "Needs Improvement",
        calculation_status: "CALCULATED",
        evidence_coverage_percentage: 75,
        config_version: 1,
        category_breakdown: [{ key: "CODING", score: 40, missing_data: false }],
      },
      {
        student_id: s3,
        overall_score: null,
        readiness_level: "Insufficient Data",
        calculation_status: "INSUFFICIENT_DATA",
        evidence_coverage_percentage: 25,
        config_version: 1,
        category_breakdown: [{ key: "CODING", score: null, missing_data: true }],
      },
    ];

    await withMocks(
      [
        [tbl_readiness_config, "findOne", () => makeChain(null)],
        [tbl_student, "find", () => makeChain(students)],
        [tbl_student_readiness_score, "find", () => makeChain(scores)],
        [tbl_student_readiness_history, "find", () => makeChain([{ student_id: s1, change_status: "IMPROVED", overall_score: 88 }])],
        [tbl_skill_gap_snapshot, "find", () => makeChain([])],
        [tbl_improvement_recommendation, "find", () => makeChain([])],
        [tbl_branch, "find", () => makeChain([])],
        [tbl_degree, "find", () => makeChain([])],
      ],
      async () => {
        const res = await getTpoReadinessAnalytics({}, tpo);
        assert.equal(res.overview.total_registered_students, 3);
        assert.equal(res.overview.students_with_valid_score, 2);
        assert.equal(res.overview.students_insufficient_evidence, 1);
        assert.equal(res.overview.average_institutional_score, 65); // (88+42)/2, missing not treated as 0
        assert.equal(res.overview.students_needing_intervention, 1);
        assert.equal(res.overview.students_improving, 1);

        const codingComp = res.component_analytics.find((c) => c.key === "CODING");
        assert.equal(codingComp.average_score, 65);
        assert.equal(codingComp.highest_score, 90);
        assert.equal(codingComp.lowest_score, 40);
        assert.equal(codingComp.insufficient_count, 1);

        const csv = await exportTpoReadinessReportCsv({}, tpo);
        assert.ok(csv.includes("'=Alice")); // Formula-injection neutralized
        assert.ok(csv.includes("Config Version: 1"));
      },
    );
  });

  it("selects latest non-FAILED snapshot by last_calculated_at, maps branch/department names, keeps >300 history trends, exports >100 CSV rows, filters by target profile, and denies drill-down when student institute missing", async () => {
    const instId = new mongoose.Types.ObjectId();
    const tpo = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };
    const branchId = new mongoose.Types.ObjectId();
    const degreeId = new mongoose.Types.ObjectId();

    // Cross-institution denial when student lacks institute_id/college_id
    await withMocks(
      [[tbl_student, "findById", () => makeChain({ _id: new mongoose.Types.ObjectId() })]],
      async () => {
        await assert.rejects(
          () => getTpoStudentReadinessDrilldown(new mongoose.Types.ObjectId(), tpo),
          (err) => err.statusCode === 403,
        );
      },
    );

    const students = Array.from({ length: 120 }, (_, idx) => ({
      _id: new mongoose.Types.ObjectId(),
      student_name: `Student ${idx + 1}`,
      student_email: `s${idx + 1}@test.edu`,
      academic_batch: "2026",
      academic_year: "2025-26",
      branch_id: branchId,
      degree_id: degreeId,
      institute_id: instId,
    }));

    const firstStudent = students[0]._id;
    // Older higher score (95), newer lower score (62), and a newer FAILED snapshot (should be ignored)
    const scores = [
      {
        student_id: firstStudent,
        overall_score: 95,
        readiness_level: "Highly Ready",
        calculation_status: "CALCULATED",
        evidence_coverage_percentage: 100,
        last_calculated_at: new Date("2026-01-01T10:00:00Z"),
        category_breakdown: [],
      },
      {
        student_id: firstStudent,
        overall_score: 62,
        readiness_level: "Developing",
        calculation_status: "CALCULATED",
        evidence_coverage_percentage: 80,
        last_calculated_at: new Date("2026-02-01T10:00:00Z"),
        category_breakdown: [],
      },
      {
        student_id: firstStudent,
        overall_score: 10,
        readiness_level: "Insufficient Data",
        calculation_status: "FAILED",
        evidence_coverage_percentage: 0,
        last_calculated_at: new Date("2026-03-01T10:00:00Z"),
        category_breakdown: [],
      },
      ...students.slice(1).map((st) => ({
        student_id: st._id,
        overall_score: 70,
        readiness_level: "Ready",
        calculation_status: "CALCULATED",
        evidence_coverage_percentage: 90,
        last_calculated_at: new Date("2026-02-01T10:00:00Z"),
        category_breakdown: [],
      })),
    ];

    // 305 history records (>300) to confirm no truncation
    const histories = Array.from({ length: 305 }, (_, i) => ({
      student_id: students[i % students.length]._id,
      change_status: i % 2 === 0 ? "IMPROVED" : "DECLINED",
      calculation_status: "CALCULATED",
      overall_score: 70,
      calculated_at: new Date(`2026-02-${String((i % 20) + 1).padStart(2, "0")}T12:00:00Z`),
    }));

    const gaps = [
      {
        student_id: firstStudent,
        target_profile_code: "SDE_INTERN",
        target_profile_name: "Software Engineer Intern",
        readiness_match_percentage: 82,
        critical_gaps_count: 0,
        missing_skills: [],
      },
      {
        student_id: students[1]._id,
        target_profile_code: "SDE_INTERN",
        target_profile_name: "Software Engineer Intern",
        readiness_match_percentage: 45,
        critical_gaps_count: 2,
        missing_skills: [{ skill_name: "System Design" }],
      },
    ];

    await withMocks(
      [
        [tbl_readiness_config, "findOne", () => makeChain({ config_version: 2 })],
        [tbl_student, "find", () => makeChain(students)],
        [tbl_student_readiness_score, "find", () => makeChain(scores)],
        [tbl_student_readiness_history, "find", () => makeChain(histories)],
        [tbl_skill_gap_snapshot, "find", () => makeChain(gaps)],
        [tbl_improvement_recommendation, "find", () => makeChain([])],
        [tbl_branch, "find", () => makeChain([{ _id: branchId, branch_name: "Computer Engineering", branch_code: "CE" }])],
        [tbl_degree, "find", () => makeChain([{ _id: degreeId, degree_name: "B.Tech", degree_code: "BTECH" }])],
      ],
      async () => {
        const res = await getTpoReadinessAnalytics({ target_profile_code: "SDE_INTERN" }, tpo);
        assert.equal(res.overview.total_registered_students, 120);
        assert.equal(res.students[0].overall_score, 62); // Latest non-FAILED snapshot chosen over older 95
        assert.equal(res.students[0].branch_name, "Computer Engineering");
        assert.equal(res.students[0].department_name, "B.Tech");
        assert.equal(res.by_branch[0].group, "Computer Engineering");
        assert.equal(res.by_branch[0].student_count, 120);
        assert.equal(res.by_department[0].group, "B.Tech");
        assert.equal(res.by_department[0].student_count, 120);

        const totalHistorySnapshots = res.historical_trends.reduce((acc, h) => acc + h.snapshots, 0);
        assert.equal(totalHistorySnapshots, 305);

        assert.equal(res.placement_target_analytics.target_profile_code, "SDE_INTERN");
        assert.equal(res.placement_target_analytics.placement_eligibility_authoritative, false);
        assert.equal(res.placement_target_analytics.students_evaluated, 2);
        assert.equal(res.placement_target_analytics.students_meeting_target, 1);

        const csv = await exportTpoReadinessReportCsv({}, tpo);
        const studentRows = csv.split("\n").filter((line) => /^"Student \d+"/.test(line));
        assert.equal(studentRows.length, 120); // Not capped at 100
      },
    );
  });
});
