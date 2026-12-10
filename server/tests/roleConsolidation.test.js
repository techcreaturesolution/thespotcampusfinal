import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CANONICAL_ROLES,
  PERMISSIONS,
  getDefaultPermissionsForRole,
  isRoleAllowed,
  normalizeRole,
} from "../src/rbac/roleRegistry.js";
import {
  enforceResourceScope,
  extractUserPermissions,
  hasAllPermissions,
} from "../src/rbac/rbac.service.js";
import {
  authenticateUser,
  authorizePermissions,
  requireModulePermissions,
} from "../src/middleware/authMiddleware.js";
import { createJWT } from "../src/utils/tokenUtils.js";
import { up, down } from "../src/migrations/20261208_001_canonical_role_consolidation.js";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-rbac-secret-key";

describe("Canonical Role Registry & Legacy Mapping", () => {
  it("maps all legacy roles to the 9 canonical roles accurately", () => {
    assert.equal(normalizeRole("Admin"), CANONICAL_ROLES.SUPER_ADMIN);
    assert.equal(normalizeRole("University"), CANONICAL_ROLES.UNIVERSITY_ADMIN);
    assert.equal(normalizeRole("College"), CANONICAL_ROLES.COLLEGE_ADMIN);
    assert.equal(normalizeRole("TPO"), CANONICAL_ROLES.TPO_PLACEMENT_OFFICER);
    assert.equal(normalizeRole("Placement Officer"), CANONICAL_ROLES.TPO_PLACEMENT_OFFICER);
    assert.equal(normalizeRole("Placement Coordinator"), CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR);
    assert.equal(normalizeRole("Department Placement Coordinator"), CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR);
    assert.equal(normalizeRole("Exam Coordinator"), CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR);
    assert.equal(normalizeRole("Faculty"), CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR);
    assert.equal(normalizeRole("Trainer"), CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR);
    assert.equal(normalizeRole("Student"), CANONICAL_ROLES.STUDENT);
    assert.equal(normalizeRole("Company"), CANONICAL_ROLES.RECRUITER_COMPANY_HR);
    assert.equal(normalizeRole("Recruiter"), CANONICAL_ROLES.RECRUITER_COMPANY_HR);
    assert.equal(normalizeRole("Evaluator"), CANONICAL_ROLES.EVALUATOR_MENTOR);
    assert.equal(normalizeRole("Interviewer"), CANONICAL_ROLES.EVALUATOR_MENTOR);
    assert.equal(normalizeRole("Mentor"), CANONICAL_ROLES.EVALUATOR_MENTOR);
    assert.equal(normalizeRole("Alumni"), CANONICAL_ROLES.EVALUATOR_MENTOR);
  });

  it("does NOT automatically grant all merged permissions", () => {
    assert.deepEqual(getDefaultPermissionsForRole(CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR), []);
    assert.deepEqual(getDefaultPermissionsForRole(CANONICAL_ROLES.EVALUATOR_MENTOR), []);

    const legacyEvalPerms = getDefaultPermissionsForRole("Evaluator");
    assert.ok(legacyEvalPerms.includes(PERMISSIONS.ASSIGNED_EXAM_EVALUATE));
    assert.ok(!legacyEvalPerms.includes(PERMISSIONS.ASSIGNED_STUDENT_MENTOR));

    const legacyMentorPerms = getDefaultPermissionsForRole("Mentor");
    assert.ok(legacyMentorPerms.includes(PERMISSIONS.ASSIGNED_STUDENT_MENTOR));
    assert.ok(!legacyMentorPerms.includes(PERMISSIONS.ASSIGNED_EXAM_EVALUATE));

    const legacyTrainerPerms = getDefaultPermissionsForRole("Trainer");
    assert.ok(legacyTrainerPerms.includes(PERMISSIONS.TRAINING_PROGRAM_MANAGE));
    assert.ok(!legacyTrainerPerms.includes(PERMISSIONS.EXAM_MANAGE));
  });

  it("respects explicit empty permissions array on merged accounts", () => {
    const perms = extractUserPermissions(
      { canonical_role: CANONICAL_ROLES.EVALUATOR_MENTOR, legacy_role: "Evaluator", permissions: [] },
      CANONICAL_ROLES.EVALUATOR_MENTOR,
    );
    assert.deepEqual(perms, []);
  });
});

describe("JWT Authentication, Role Authorization & Permission Enforcement", () => {
  for (const legacyRole of ["Evaluator", "Mentor", "Faculty", "Trainer", "Exam Coordinator", "Academic & Training Coordinator", "Evaluator & Mentor"]) {
    it(`authenticates and normalizes ${legacyRole} JWT token`, () => {
      const token = createJWT({
        userId: "user-123",
        role: legacyRole,
        canonicalRole: normalizeRole(legacyRole),
        permissions: [PERMISSIONS.ASSIGNED_EXAM_EVALUATE],
        scope: { collegeId: "col-1" },
      });
      const req = { headers: { authorization: `Bearer ${token}` }, cookies: {} };
      const res = {};
      let nextCalled = false;
      authenticateUser(req, res, () => {
        nextCalled = true;
      });
      assert.equal(nextCalled, true);
      assert.equal(req.user.canonicalRole, normalizeRole(legacyRole));
      assert.equal(isRoleAllowed(req.user.canonicalRole, [normalizeRole(legacyRole)]), true);
    });
  }

  it("grants and denies module permissions independently", () => {
    const reqAllowed = {
      user: {
        userId: "u1",
        role: "Evaluator & Mentor",
        canonicalRole: CANONICAL_ROLES.EVALUATOR_MENTOR,
        permissions: [PERMISSIONS.ASSIGNED_EXAM_EVALUATE],
      },
    };
    let passed = false;
    requireModulePermissions(PERMISSIONS.ASSIGNED_EXAM_EVALUATE)(reqAllowed, {}, () => {
      passed = true;
    });
    assert.equal(passed, true);

    assert.throws(
      () => requireModulePermissions(PERMISSIONS.ASSIGNED_STUDENT_MENTOR)(reqAllowed, {}, () => {}),
      /Missing required permission/,
    );
  });

  it("preserves authorizePermissions backward compatibility with legacy role lists", () => {
    const req = { user: { userId: "u2", role: "Evaluator & Mentor", canonicalRole: CANONICAL_ROLES.EVALUATOR_MENTOR } };
    let passed = false;
    authorizePermissions("Evaluator", "Admin")(req, {}, () => {
      passed = true;
    });
    assert.equal(passed, true);
  });
});

describe("Scope & Assignment Enforcement", () => {
  const coordinator = {
    role: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
    canonicalRole: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
    scope: {
      collegeId: "col-A",
      departmentIds: ["dept-CS"],
    },
  };

  const evaluatorMentor = {
    role: CANONICAL_ROLES.EVALUATOR_MENTOR,
    canonicalRole: CANONICAL_ROLES.EVALUATOR_MENTOR,
    scope: {
      collegeId: "col-A",
      assignedExamIds: ["exam-1"],
      assignedInterviewIds: ["int-1"],
      assignedStudentIds: ["stu-1"],
    },
  };

  it("blocks cross-college and cross-department access", () => {
    assert.equal(enforceResourceScope(coordinator, { collegeId: "col-A", departmentId: "dept-CS" }), true);
    assert.throws(() => enforceResourceScope(coordinator, { collegeId: "col-B" }), /Cross-college access denied/);
    assert.throws(() => enforceResourceScope(coordinator, { collegeId: "col-A", departmentId: "dept-ME" }), /Cross-department access denied/);
  });

  it("blocks unassigned exam, interview, and student access for Evaluator & Mentor", () => {
    assert.equal(enforceResourceScope(evaluatorMentor, { examId: "exam-1" }), true);
    assert.equal(enforceResourceScope(evaluatorMentor, { interviewId: "int-1" }), true);
    assert.equal(enforceResourceScope(evaluatorMentor, { studentId: "stu-1" }), true);

    assert.throws(() => enforceResourceScope(evaluatorMentor, { examId: "exam-999" }), /Unassigned exam access denied/);
    assert.throws(() => enforceResourceScope(evaluatorMentor, { interviewId: "int-999" }), /Unassigned interview access denied/);
    assert.throws(() => enforceResourceScope(evaluatorMentor, { studentId: "stu-999" }), /Unassigned student access denied/);
  });
});

describe("Canonical Role Consolidation Migration & Rollback", () => {
  it("migrates legacy users idempotently while preserving IDs and supports rollback", async () => {
    const docs = [
      { _id: "id-eval", role: "Evaluator", email: "eval@test.com", permissions: [] },
      { _id: "id-mentor", role: "Mentor", email: "mentor@test.com", permissions: [] },
      { _id: "id-faculty", role: "Faculty", email: "faculty@test.com", permissions: [] },
      { _id: "id-trainer", role: "Trainer", email: "trainer@test.com", permissions: [] },
      { _id: "id-rec", role: "Recruiter", email: "rec@test.com", permissions: [] },
    ];

    const fakeDb = {
      collection() {
        return {
          find(query = {}) {
            const matched = docs.filter((d) =>
              Object.entries(query).every(([k, v]) => {
                if (k === "migration_meta.migration_id") return d.migration_meta?.migration_id === v;
                return d[k] === v;
              }),
            );
            return { toArray: async () => matched.map((d) => ({ ...d })) };
          },
          async updateOne(filter, update) {
            const target = docs.find((d) => d._id === filter._id);
            if (!target) return;
            if (update.$set) Object.assign(target, update.$set);
            if (update.$unset) {
              for (const key of Object.keys(update.$unset)) delete target[key];
            }
          },
        };
      },
    };

    const firstUp = await up({ db: fakeDb });
    assert.equal(firstUp.updatedCount, 5);
    assert.equal(docs[0]._id, "id-eval");
    assert.equal(docs[0].canonical_role, CANONICAL_ROLES.EVALUATOR_MENTOR);
    assert.equal(docs[0].legacy_role, "Evaluator");
    assert.ok(hasAllPermissions(docs[0].permissions, [PERMISSIONS.ASSIGNED_EXAM_EVALUATE]));
    assert.equal(docs[2].canonical_role, CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR);
    assert.equal(docs[4].canonical_role, CANONICAL_ROLES.RECRUITER_COMPANY_HR);

    // Second run must be idempotent
    const secondUp = await up({ db: fakeDb });
    assert.equal(secondUp.updatedCount, 0);
    assert.equal(secondUp.skippedCount, 5);

    // Rollback must restore legacy state cleanly
    const rollback = await down({ db: fakeDb });
    assert.equal(rollback.rolledBackCount, 5);
    assert.equal(docs[0].role, "Evaluator");
    assert.equal(docs[0].canonical_role, undefined);
    assert.equal(docs[0].migration_meta, undefined);
  });
});
