import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  generateCareerRoadmap,
  getCareerRecommendations,
  getTpoCareerRecommendationAnalytics,
} from "../src/modules/careerAssistant/careerRecommendations.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import { tbl_career_preference, tbl_career_prep_plan } from "../src/modules/careerAssistant/careerAssistant.model.js";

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

describe("S14-08 Career Recommendations", () => {
  it("enforces student and TPO role boundaries", async () => {
    const stuId = new mongoose.Types.ObjectId();
    await assert.rejects(
      () => getCareerRecommendations({ userId: stuId, role: "TPO" }),
      (e) => e.statusCode === 403,
    );
    await assert.rejects(
      () => getTpoCareerRecommendationAnalytics({ userId: stuId, role: "Student" }),
      (e) => e.statusCode === 403,
    );
  });

  it("evaluates career paths with insufficient-evidence handling, generates roadmap, and aggregates TPO preferences", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const planId = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student" };

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuId, student_name: "Neha" })],
        [tbl_career_preference, "findOne", () => makeChain({ preferred_roles: ["Backend Development"] })],
        [tbl_career_prep_plan, "create", async (doc) => ({ _id: planId, ...doc })],
        [tbl_career_preference, "find", () => makeChain([{ preferred_roles: ["Backend Development", "Data Analytics"] }])],
      ],
      async () => {
        const res = await getCareerRecommendations(actor);
        assert.ok(res.career_paths.length >= 4);
        assert.ok(res.official_readiness_note.includes("never modifies official Step 13"));

        const roadmap = await generateCareerRoadmap(actor, { target_role: "Backend Development", duration_days: 90 });
        assert.equal(roadmap.plan.duration_days, 90);
        assert.equal(roadmap.plan.student_approved, false);

        const tpo = await getTpoCareerRecommendationAnalytics({ userId: new mongoose.Types.ObjectId(), role: "TPO" });
        assert.equal(tpo.total_profiles_with_preferences, 1);
      },
    );
  });
});
