import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

const tbl_student = (await import("../src/modules/student/student.model.js")).default;
const {
  getStudentCareerPreferences,
  updateStudentCareerPreferences,
  getStudentDashboardSummary,
} = await import("../src/modules/student/studentDashboard.service.js");

test("updateStudentCareerPreferences validates expected_salary and persists preferences", async () => {
  const sid = new mongoose.Types.ObjectId().toString();
  let capturedUpdate = null;

  const origFindByIdAndUpdate = tbl_student.findByIdAndUpdate;
  tbl_student.findByIdAndUpdate = (id, updateObj) => {
    capturedUpdate = { id, updateObj };
    return {
      select: () => ({
        lean: async () => ({
          _id: id,
          career_objective: updateObj.$set.career_objective,
          preferred_roles: updateObj.$set.preferred_roles,
          preferred_locations: updateObj.$set.preferred_locations,
          expected_salary: updateObj.$set.expected_salary,
          linkedin_url: updateObj.$set.linkedin_url,
          github_url: updateObj.$set.github_url,
        }),
      }),
    };
  };

  try {
    await assert.rejects(
      () =>
        updateStudentCareerPreferences(sid, {
          expected_salary: -500,
        }),
      /expected_salary must be a non-negative number/,
    );

    const result = await updateStudentCareerPreferences(sid, {
      career_objective: "Build scalable backend systems",
      preferred_roles: "Backend Developer, Node.js Engineer",
      preferred_locations: ["Ahmedabad", "Remote"],
      expected_salary: "800000",
      linkedin_url: "https://linkedin.com/in/test",
      github_url: "https://github.com/test",
    });

    assert.equal(capturedUpdate.id, sid);
    assert.equal(result.career_objective, "Build scalable backend systems");
    assert.deepEqual(result.preferred_roles, ["Backend Developer", "Node.js Engineer"]);
    assert.deepEqual(result.preferred_locations, ["Ahmedabad", "Remote"]);
    assert.equal(result.expected_salary, 800000);
    assert.equal(capturedUpdate.updateObj.$set.profile_setup_completed, true);
  } finally {
    tbl_student.findByIdAndUpdate = origFindByIdAndUpdate;
  }
});

test("getStudentCareerPreferences returns defaults and throws 404 when missing", async () => {
  const sid = new mongoose.Types.ObjectId().toString();
  const origFindById = tbl_student.findById;

  tbl_student.findById = () => ({
    select: () => ({
      lean: async () => null,
    }),
  });

  try {
    await assert.rejects(
      () => getStudentCareerPreferences(sid),
      /Student profile not found/,
    );

    tbl_student.findById = () => ({
      select: () => ({
        lean: async () => ({
          career_objective: "Target SDE",
          preferred_roles: ["SDE"],
          preferred_locations: ["Pune"],
          expected_salary: 700000,
        }),
      }),
    });

    const prefs = await getStudentCareerPreferences(sid);
    assert.equal(prefs.career_objective, "Target SDE");
    assert.deepEqual(prefs.preferred_roles, ["SDE"]);
    assert.equal(prefs.expected_salary, 700000);
  } finally {
    tbl_student.findById = origFindById;
  }
});

test("getStudentDashboardSummary degrades gracefully when sub-queries are unavailable", async () => {
  const sid = new mongoose.Types.ObjectId().toString();
  const origFindById = tbl_student.findById;

  tbl_student.findById = () => ({
    select: () => ({
      lean: async () => ({
        _id: sid,
        career_objective: "Backend",
        preferred_roles: ["Backend Developer"],
      }),
    }),
  });

  try {
    const summary = await getStudentDashboardSummary({ userId: sid, role: "Student" });
    assert.equal(summary.preferences_configured, true);
    assert.ok(Array.isArray(summary.upcoming_tests));
    assert.ok(Array.isArray(summary.job_deadlines));
    assert.ok(Array.isArray(summary.drive_registrations));
    assert.ok(Array.isArray(summary.interviews));
    assert.ok(typeof summary.offers === "object");
    assert.ok(Array.isArray(summary.recommendations));
  } finally {
    tbl_student.findById = origFindById;
  }
});
