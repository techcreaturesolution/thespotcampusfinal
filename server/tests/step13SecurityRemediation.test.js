import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  compareTwoSnapshots,
  getInstituteHistoricalAnalytics,
  getSnapshotDetails,
} from "../src/modules/readiness/scoreHistory.service.js";
import { bulkRecalculateReadiness } from "../src/modules/readiness/readiness.service.js";
import { tbl_student_readiness_history } from "../src/modules/readiness/readiness.model.js";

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

describe("Step 13 Security Remediation & Bulk Guard", () => {
  it("blocks cross-institution snapshot access, comparison, and historical analytics override", async () => {
    const instA = new mongoose.Types.ObjectId();
    const instB = new mongoose.Types.ObjectId();
    const snapId = new mongoose.Types.ObjectId();
    const stuId = new mongoose.Types.ObjectId();
    const tpoA = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instA };

    await withMocks(
      [[tbl_student_readiness_history, "findById", () => makeChain({ _id: snapId, student_id: stuId, institute_id: instB })]],
      async () => {
        await assert.rejects(() => getSnapshotDetails(snapId, tpoA), (e) => e.statusCode === 403);
        await assert.rejects(() => compareTwoSnapshots(snapId, snapId, tpoA), (e) => e.statusCode === 403);
      },
    );

    const analytics = await getInstituteHistoricalAnalytics({ institute_id: instB }, tpoA);
    assert.equal(String(analytics.institute_id || instA), String(instA));
  });

  it("enforces maximum bulk recalculation batch size of 100", async () => {
    const instA = new mongoose.Types.ObjectId();
    const tpoA = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instA };
    const tooMany = Array.from({ length: 101 }, () => new mongoose.Types.ObjectId());

    await assert.rejects(
      () => bulkRecalculateReadiness({ student_ids: tooMany }, tpoA),
      (e) => e.statusCode === 400,
    );
  });
});
