import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { tbl_student_readiness_history } from "../src/modules/readiness/readiness.model.js";
import {
  compareTwoSnapshots,
  getComponentWiseHistory,
  getInstituteHistoricalAnalytics,
  getScoreTimeline,
} from "../src/modules/readiness/scoreHistory.service.js";

function makeChain(result) {
  const c = {
    select() { return c; },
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

describe("S13-11 Score History and Tracking", () => {
  it("retrieves paginated score timeline excluding FAILED snapshots and enforces student IDOR", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getScoreTimeline(stuB, {}, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    const rows = [
      { _id: new mongoose.Types.ObjectId(), student_id: stuA, overall_score: 74, snapshot_status: "PUBLISHED", calculation_status: "CALCULATED", calculated_at: new Date("2026-12-05") },
      { _id: new mongoose.Types.ObjectId(), student_id: stuA, overall_score: null, snapshot_status: "FAILED", calculation_status: "FAILED", calculated_at: new Date("2026-12-04") },
      { _id: new mongoose.Types.ObjectId(), student_id: stuA, overall_score: 62, snapshot_status: "PUBLISHED", calculation_status: "CALCULATED", calculated_at: new Date("2026-12-01") },
    ];

    await withMocks(
      [[tbl_student_readiness_history, "find", () => makeChain(rows)]],
      async () => {
        const res = await getScoreTimeline(stuA, { from_date: "2026-12-02" }, { userId: stuA, role: "Student" });
        assert.equal(res.timeline.length, 1);
        assert.equal(res.timeline[0].overall_score, 74);
      },
    );
  });

  it("tracks component-wise score history and compares two snapshots including config compatibility", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const idA = new mongoose.Types.ObjectId();
    const idB = new mongoose.Types.ObjectId();

    const snapA = {
      _id: idA,
      student_id: stuA,
      overall_score: 62,
      readiness_level: "Developing",
      config_version: 1,
      evidence_coverage_percentage: 75,
      snapshot_status: "PUBLISHED",
      calculation_status: "CALCULATED",
      category_breakdown: [
        { key: "ACADEMIC", name: "Academic", score: 70, weight: 20, status: "CALCULATED" },
        { key: "CODING", name: "Coding", score: 60, weight: 30, status: "CALCULATED" },
      ],
      calculated_at: new Date("2026-12-01"),
    };
    const snapB = {
      _id: idB,
      student_id: stuA,
      overall_score: 74,
      readiness_level: "Ready",
      config_version: 2,
      evidence_coverage_percentage: 100,
      snapshot_status: "PUBLISHED",
      calculation_status: "CALCULATED",
      category_breakdown: [
        { key: "ACADEMIC", name: "Academic", score: 75, weight: 20, status: "CALCULATED" },
        { key: "CODING", name: "Coding", score: 78, weight: 30, status: "CALCULATED" },
      ],
      calculated_at: new Date("2026-12-05"),
    };

    await withMocks(
      [
        [tbl_student_readiness_history, "find", () => makeChain([snapA, snapB])],
        [tbl_student_readiness_history, "findById", async (id) => (String(id) === String(idA) ? snapA : snapB)],
      ],
      async () => {
        const compHist = await getComponentWiseHistory(stuA, null, { userId: stuA, role: "Student" });
        const coding = compHist.components.find((c) => c.key === "CODING");
        assert.equal(coding.previous_score, 60);
        assert.equal(coding.current_score, 78);
        assert.equal(coding.score_difference, 18);
        assert.equal(coding.percentage_change, 30);

        const cmp = await compareTwoSnapshots(idA, idB, { userId: stuA, role: "Student" });
        assert.equal(cmp.overall_difference, 12);
        assert.equal(cmp.incompatible_config, true);
        assert.equal(cmp.coverage_difference, 25);
        const codingDiff = cmp.component_differences.find((d) => d.key === "CODING");
        assert.equal(codingDiff.difference, 18);
      },
    );
  });

  it("computes institute historical analytics from published snapshots and rejects unauthorized roles", async () => {
    const instId = new mongoose.Types.ObjectId();
    await assert.rejects(
      () => getInstituteHistoricalAnalytics({}, { userId: new mongoose.Types.ObjectId(), role: "Student" }),
      (err) => err.statusCode === 403,
    );

    const s1 = new mongoose.Types.ObjectId();
    const s2 = new mongoose.Types.ObjectId();
    await withMocks(
      [
        [tbl_student_readiness_history, "find", () => makeChain([
          { student_id: s1, overall_score: 80, change_status: "IMPROVED", snapshot_status: "PUBLISHED" },
          { student_id: s2, overall_score: 60, change_status: "DECLINED", snapshot_status: "PUBLISHED" },
        ])],
      ],
      async () => {
        const an = await getInstituteHistoricalAnalytics({}, { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId });
        assert.equal(an.students_tracked, 2);
        assert.equal(an.average_readiness_score, 70);
        assert.equal(an.improved_students, 1);
        assert.equal(an.declined_students, 1);
      },
    );
  });
});
