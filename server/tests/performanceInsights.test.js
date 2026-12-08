import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { getStudentPerformanceInsights } from "../src/modules/readiness/performanceInsights.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_student_readiness_score, { tbl_student_readiness_history } from "../src/modules/readiness/readiness.model.js";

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

describe("S14-09 AI Student Performance Insights", () => {
  it("enforces student ownership (IDOR) and role checks", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    await assert.rejects(
      () => getStudentPerformanceInsights(stuB, {}, { userId: stuA, role: "Student" }),
      (e) => e.statusCode === 403,
    );
    await assert.rejects(
      () => getStudentPerformanceInsights(stuA, {}, { userId: stuA, role: "Company" }),
      (e) => e.statusCode === 403,
    );
  });

  it("generates category-wise insights, handles missing evidence without treating as zero, and detects trend direction", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student" };

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuId, student_name: "Rohan" })],
        [tbl_student_readiness_score, "findOne", () => makeChain({ overall_score: 72, readiness_level: "Ready", evidence_coverage_percentage: 60 })],
        [
          tbl_student_readiness_history,
          "find",
          () =>
            makeChain([
              { overall_score: 72, change_status: "IMPROVED" },
              { overall_score: 65, change_status: "INITIAL" },
            ]),
        ],
      ],
      async () => {
        const res = await getStudentPerformanceInsights(stuId, {}, actor);
        assert.equal(res.categories.length, 6);
        assert.equal(res.overview.trend_direction, "IMPROVING");
        assert.ok(res.categories.some((c) => c.classification === "Insufficient Evidence"));
        assert.ok(res.note.includes("never modify official employability scores"));
      },
    );
  });
});
