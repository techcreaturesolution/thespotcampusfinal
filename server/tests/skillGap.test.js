import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_skill_gap_snapshot, {
  tbl_skill_target_profile,
} from "../src/modules/readiness/skillGap.model.js";
import {
  analyzeStudentSkillGaps,
  classifySkillGap,
  createTargetProfile,
  getInstituteSkillGapAnalytics,
  getStudentSkillGapProfile,
  mapScoreToProficiencyLevel,
  updateTargetProfile,
} from "../src/modules/readiness/skillGap.service.js";
import tbl_student_skill from "../src/modules/skills/studentSkill.model.js";
import tbl_coding_problem, {
  tbl_coding_practice_submission,
} from "../src/modules/codingProblem/codingProblem.model.js";
import { tbl_training_program } from "../src/modules/training/training.model.js";
import tbl_paper from "../src/modules/exam/paper.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_prep_testattempt from "../src/modules/preparation/mocktest/testattempt.model.js";
import tbl_interview from "../src/modules/interview/interview.model.js";
import tbl_interview_feedback from "../src/modules/interview/interviewFeedback.model.js";
import tbl_scorecard from "../src/modules/interview/scorecard.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import { tbl_assignment_submission } from "../src/modules/assignment/assignment.model.js";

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

describe("S13-08 Skill Gap Analysis", () => {
  it("maps scores to 0-5 proficiency levels and classifies skill gaps accurately", () => {
    assert.equal(mapScoreToProficiencyLevel(null), 0);
    assert.equal(mapScoreToProficiencyLevel(30), 1);
    assert.equal(mapScoreToProficiencyLevel(45), 2);
    assert.equal(mapScoreToProficiencyLevel(65), 3);
    assert.equal(mapScoreToProficiencyLevel(78), 4);
    assert.equal(mapScoreToProficiencyLevel(92), 5);

    assert.equal(classifySkillGap({ currentLevel: 0, requiredLevel: 4 }).classification, "INSUFFICIENT_EVIDENCE");
    assert.equal(classifySkillGap({ currentLevel: 4, requiredLevel: 4 }).classification, "NO_GAP");
    assert.equal(classifySkillGap({ currentLevel: 3, requiredLevel: 4 }).classification, "LOW_GAP");
    assert.equal(classifySkillGap({ currentLevel: 1, requiredLevel: 4, isMandatory: true }).classification, "CRITICAL_GAP");
  });

  it("creates and versions target skill profiles while enforcing coordinator/TPO/Admin RBAC", async () => {
    const instId = new mongoose.Types.ObjectId();
    const studentActor = { userId: new mongoose.Types.ObjectId(), role: "Student" };
    const tpoActor = { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId };

    await assert.rejects(
      () => createTargetProfile({ name: "Role", required_skills: [{ skill_name: "DSA", required_level: 4 }] }, studentActor),
      (err) => err.statusCode === 403,
    );

    const existingDoc = {
      _id: new mongoose.Types.ObjectId(),
      institute_id: instId,
      code: "BACKEND_DEV",
      name: "Backend Dev",
      profile_version: 1,
      required_skills: [{ skill_code: "DSA", skill_name: "DSA", required_level: 4 }],
      is_deleted: false,
      save: async () => {},
    };

    await withMocks(
      [
        [tbl_skill_target_profile, "findOne", () => makeChain(null)],
        [tbl_skill_target_profile, "create", async (d) => ({ _id: existingDoc._id, ...d })],
        [tbl_skill_target_profile, "findById", async () => existingDoc],
      ],
      async () => {
        const created = await createTargetProfile(
          { name: "Backend Dev", code: "BACKEND_DEV", required_skills: [{ skill_name: "DSA", required_level: 4 }] },
          tpoActor,
        );
        assert.equal(created.profile_version, 1);

        const updated = await updateTargetProfile(existingDoc._id, { name: "Backend Dev v2" }, tpoActor);
        assert.equal(updated.profile_version, 2);
      },
    );
  });

  it("analyzes skill gaps from verified evidence, distinguishes self-declared skills, recommends real resources, and enforces IDOR", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const instId = new mongoose.Types.ObjectId();
    const p1 = new mongoose.Types.ObjectId();

    await assert.rejects(
      () => getStudentSkillGapProfile(stuB, {}, { userId: stuA, role: "Student" }),
      (err) => err.statusCode === 403,
    );

    await withMocks(
      [
        [tbl_skill_target_profile, "find", () => makeChain([])],
        [tbl_student, "findById", () => makeChain({ _id: stuA, institute_id: instId, cgpa: 8.0 })],
        [tbl_coding_practice_submission, "find", () => makeChain([
          { problem_id: p1, mode: "SUBMIT", evaluation_status: "EVALUATED", submission_status: "ACCEPTED", passed_test_cases: 5, total_test_cases: 5, score: 100, max_score: 100, language: "javascript" },
        ])],
        [tbl_coding_problem, "find", () => makeChain([
          { _id: p1, title: "Array Two Sum DSA", difficulty: "MEDIUM", tags: ["dsa", "arrays"], status: "PUBLISHED" },
        ])],
        [tbl_training_program, "find", () => makeChain([
          { _id: new mongoose.Types.ObjectId(), title: "DSA & Coding Bootcamp", category: "CS Fundamentals", status: "ACTIVE" },
          { _id: new mongoose.Types.ObjectId(), title: "Quantitative Aptitude Workshop", category: "Aptitude", status: "ACTIVE" },
        ])],
        [tbl_paper, "find", () => makeChain([])],
        [tbl_exam, "find", () => makeChain([])],
        [tbl_prep_testattempt, "find", () => makeChain([])],
        [tbl_interview, "find", () => makeChain([])],
        [tbl_interview_feedback, "find", () => makeChain([])],
        [tbl_scorecard, "find", () => makeChain([])],
        [tbl_assignment_submission, "find", () => makeChain([])],
        [tbl_student_skill, "find", () => makeChain([
          { skill_id: { name: "Aptitude", normalized_name: "aptitude" }, is_deleted: false },
        ])],
        [tbl_skill_gap_snapshot, "findOne", () => makeChain({ readiness_match_percentage: 20, overall_gap_score: 50 })],
        [tbl_skill_gap_snapshot, "create", async (d) => d],
      ],
      async () => {
        const res = await analyzeStudentSkillGaps(stuA, { targetProfileCode: "FULL_STACK_DEV", instituteId: instId });
        const snap = res.snapshot;
        assert.equal(snap.target_profile_code, "FULL_STACK_DEV");

        const jsGap = snap.skill_gaps.find((g) => g.skill_code === "JAVASCRIPT");
        assert.equal(jsGap.classification, "NO_GAP");
        assert.equal(jsGap.current_level, 5);

        const aptGap = snap.skill_gaps.find((g) => g.skill_code === "APTITUDE");
        assert.equal(aptGap.classification, "INSUFFICIENT_EVIDENCE");
        assert.equal(aptGap.self_declared_only, true);

        assert.ok(snap.recommendations.length > 0);
      },
    );

    await withMocks(
      [
        [tbl_skill_gap_snapshot, "find", () => makeChain([
          { student_id: stuA, critical_gaps_count: 1, skill_gaps: [{ skill_name: "DSA", classification: "CRITICAL_GAP" }] },
        ])],
      ],
      async () => {
        const analytics = await getInstituteSkillGapAnalytics({}, { userId: new mongoose.Types.ObjectId(), role: "TPO", instituteId: instId });
        assert.equal(analytics.students_analyzed, 1);
        assert.equal(analytics.students_with_critical_gaps, 1);
        assert.equal(analytics.common_deficiencies[0].skill_name, "DSA");
      },
    );
  });
});
