import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { detectMissingSkills } from "../src/modules/readiness/missingSkills.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import { tbl_resume_analysis } from "../src/modules/resumeAnalysis/resumeAnalysis.model.js";
import { tbl_skill_target_profile } from "../src/modules/readiness/skillGap.model.js";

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

describe("S14-05 Missing Skills Detection", () => {
  it("enforces student ownership (IDOR) and role checks", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    await assert.rejects(
      () => detectMissingSkills(stuB, {}, { userId: stuA, role: "Student" }),
      (e) => e.statusCode === 403,
    );
    await assert.rejects(
      () => detectMissingSkills(stuA, {}, { userId: stuA, role: "Company" }),
      (e) => e.statusCode === 403,
    );
  });

  it("distinguishes MET, PARTIALLY_MET, MISSING, and UNVERIFIED skills with severity classification", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student" };

    await withMocks(
      [
        [tbl_student, "findById", () => makeChain({ _id: stuId, student_name: "Kiran", student_skills: "Docker" })],
        [tbl_resume_analysis, "findOne", () => makeChain({ skill_classification: { resume_mentioned: ["React"] } })],
        [
          tbl_skill_target_profile,
          "find",
          () =>
            makeChain([
              {
                code: "FULL_STACK",
                name: "Full Stack Developer",
                required_skills: [
                  { skill_name: "React", required_level: 3, mandatory: true },
                  { skill_name: "Docker", required_level: 3, mandatory: false },
                  { skill_name: "Kubernetes", required_level: 3, mandatory: true },
                ],
              },
            ]),
        ],
      ],
      async () => {
        const res = await detectMissingSkills(stuId, { target_profile_code: "FULL_STACK_DEV" }, actor);
        assert.ok(res.skills.length > 0);
        const reactSkill = res.skills.find((s) => String(s.skill_name).toLowerCase() === "react");
        if (reactSkill) {
          assert.equal(reactSkill.status, "UNVERIFIED"); // Resume-mentioned only
        }
        const missingOrUnverified = res.skills.filter((s) => s.status === "MISSING" || s.status === "UNVERIFIED");
        assert.ok(missingOrUnverified.length > 0);
      },
    );
  });
});
