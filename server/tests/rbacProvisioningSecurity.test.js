import { describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  CANONICAL_ROLES,
  PERMISSIONS,
} from "../src/rbac/roleRegistry.js";
import {
  extractUserScope,
} from "../src/rbac/rbac.service.js";
import {
  acceptRbacInvitationHandler,
  createRbacUserHandler,
  resendRbacInvitationHandler,
  updateUserPermissionsHandler,
  updateUserScopeHandler,
  updateUserStatusHandler,
} from "../src/rbac/rbac.controller.js";

const oid = () => new mongoose.Types.ObjectId().toString();

function makeMockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (data) => {
    res.body = data;
    return res;
  };
  return res;
}

function makeModels({
  universities = [],
  colleges = [],
  branches = [],
  exams = [],
  interviews = [],
  students = [],
  existingEmails = [],
  initialUsers = [],
} = {}) {
  const users = [...initialUsers];
  const auditLogs = [];

  const makeQuery = (result) => ({
    select() { return this; },
    lean: async () => result,
  });

  const wrapDoc = (u) => ({
    ...u,
    toObject() { return { ...this }; },
    async save() {
      const idx = users.findIndex((x) => String(x._id) === String(this._id));
      if (idx >= 0) users[idx] = { ...this };
      return this;
    },
  });

  return {
    _users: users,
    _auditLogs: auditLogs,
    User: {
      findOne(filter) {
        const found = users.find((u) => {
          if (filter.normalized_email) return u.normalized_email === filter.normalized_email;
          if (filter.invite_token_hash) return u.invite_token_hash === filter.invite_token_hash;
          return false;
        });
        const wrapped = found ? wrapDoc(found) : null;
        return {
          select() {
            return {
              lean: async () => found || null,
              then: (resolve, reject) => Promise.resolve(wrapped).then(resolve, reject),
            };
          },
          lean: async () => found || null,
        };
      },
      async findById(id) {
        const found = users.find((u) => String(u._id) === String(id));
        return found ? wrapDoc(found) : null;
      },
      async create(doc) {
        const created = {
          _id: oid(),
          ...doc,
          normalized_email: String(doc.email || "").trim().toLowerCase(),
        };
        users.push(created);
        return wrapDoc(created);
      },
    },
    Admin: { findOne: () => makeQuery(null) },
    Student: {
      findOne: ({ student_email }) =>
        makeQuery(existingEmails.includes(student_email) ? { _id: oid() } : null),
      find: ({ _id }) =>
        makeQuery(students.filter((s) => _id.$in.map(String).includes(String(s._id)))),
    },
    Company: { findOne: () => makeQuery(null) },
    College: {
      findOne: () => makeQuery(null),
      findById: (id) => makeQuery(colleges.find((c) => String(c._id) === String(id)) || null),
    },
    University: {
      findOne: () => makeQuery(null),
      findById: (id) => makeQuery(universities.find((u) => String(u._id) === String(id)) || null),
    },
    TPO: { findOne: () => makeQuery(null) },
    Branch: {
      find: ({ _id }) =>
        makeQuery(branches.filter((b) => _id.$in.map(String).includes(String(b._id)))),
    },
    Exam: {
      find: ({ _id }) =>
        makeQuery(exams.filter((e) => _id.$in.map(String).includes(String(e._id)))),
    },
    Interview: {
      find: ({ _id }) =>
        makeQuery(interviews.filter((i) => _id.$in.map(String).includes(String(i._id)))),
    },
    AuditLog: {
      async create(entry) {
        const rec = { _id: oid(), ...entry, createdAt: new Date() };
        auditLogs.push(rec);
        return rec;
      },
    },
  };
}

describe("RBAC Role Provisioning & Security Controls", () => {
  const uniA = oid();
  const uniB = oid();
  const colA1 = oid();
  const colB1 = oid();
  const deptA1 = oid();
  const deptB1 = oid();
  const examA1 = oid();
  const examB1 = oid();
  const ivA1 = oid();
  const ivB1 = oid();
  const stuA1 = oid();
  const stuB1 = oid();

  const fixtureOpts = () => ({
    universities: [{ _id: uniA }, { _id: uniB }],
    colleges: [
      { _id: colA1, college_university_id: uniA },
      { _id: colB1, college_university_id: uniB },
    ],
    branches: [
      { _id: deptA1, college_id: colA1 },
      { _id: deptB1, college_id: colB1 },
    ],
    exams: [
      { _id: examA1, institute_id: colA1 },
      { _id: examB1, institute_id: colB1 },
    ],
    interviews: [
      { _id: ivA1, institute_id: colA1 },
      { _id: ivB1, institute_id: colB1 },
    ],
    students: [
      { _id: stuA1, college_id: colA1, branch_id: deptA1 },
      { _id: stuB1, college_id: colB1, branch_id: deptB1 },
    ],
    existingEmails: ["existing.student@test.com"],
  });

  const superAdmin = { userId: oid(), role: "Admin", canonicalRole: CANONICAL_ROLES.SUPER_ADMIN, permissions: [], scope: {} };
  const uniAdminA = { userId: oid(), role: "University", canonicalRole: CANONICAL_ROLES.UNIVERSITY_ADMIN, permissions: [PERMISSIONS.RBAC_MANAGE], scope: { universityId: uniA } };
  const collegeAdminA = { userId: oid(), role: "College", canonicalRole: CANONICAL_ROLES.COLLEGE_ADMIN, permissions: [PERMISSIONS.RBAC_MANAGE], scope: { universityId: uniA, collegeId: colA1 } };
  const tpoA = { userId: oid(), role: "TPO", canonicalRole: CANONICAL_ROLES.TPO_PLACEMENT_OFFICER, permissions: [PERMISSIONS.RBAC_MANAGE], scope: { universityId: uniA, collegeId: colA1 } };

  it("extracts collegeId and universityId for legacy College and University accounts", () => {
    const colScope = extractUserScope({ _id: colA1, college_university_id: uniA, role: "College" }, "College");
    assert.equal(colScope.collegeId, colA1);
    assert.equal(colScope.universityId, uniA);

    const uniScope = extractUserScope({ _id: uniA, role: "University" }, "University");
    assert.equal(uniScope.universityId, uniA);
  });

  it("allows authorized provisioning with DB-validated scope and records audit log", async () => {
    const models = makeModels(fixtureOpts());
    const res = makeMockRes();
    await createRbacUserHandler(
      {
        user: collegeAdminA,
        ip: "127.0.0.1",
        headers: {},
        body: {
          full_name: "Dept Coord",
          email: "coord@collegea.edu",
          role: CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR,
          provisioning_mode: "DIRECT_PASSWORD",
          password: "StrongPass!2026",
          college_id: colA1,
          department_ids: [deptA1],
          assigned_batches: ["2022-2026"],
          permissions: [PERMISSIONS.DEPARTMENT_STUDENT_VIEW],
        },
      },
      res,
      models,
    );

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.user.canonical_role, CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR);
    assert.equal(res.body.user.password, undefined);
    assert.equal(models._auditLogs.length, 1);
    assert.equal(models._auditLogs[0].action, "RBAC_USER_CREATED");
  });

  it("blocks unauthorized target-role escalation by College Admin and TPO", async () => {
    const models = makeModels(fixtureOpts());
    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: collegeAdminA,
            headers: {},
            body: {
              full_name: "Rogue Admin",
              email: "rogue@test.com",
              role: CANONICAL_ROLES.SUPER_ADMIN,
              password: "StrongPass!2026",
            },
          },
          makeMockRes(),
          models,
        ),
      /not authorized to provision Super Admin/,
    );

    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: tpoA,
            headers: {},
            body: {
              full_name: "Rogue Uni",
              email: "rogue2@test.com",
              role: CANONICAL_ROLES.UNIVERSITY_ADMIN,
              password: "StrongPass!2026",
            },
          },
          makeMockRes(),
          models,
        ),
      /not authorized to provision University Admin/,
    );
  });

  it("blocks Student and Recruiter creation through generic RBAC provisioning", async () => {
    const models = makeModels(fixtureOpts());
    for (const role of [CANONICAL_ROLES.STUDENT, CANONICAL_ROLES.RECRUITER_COMPANY_HR]) {
      await assert.rejects(
        () =>
          createRbacUserHandler(
            {
              user: superAdmin,
              headers: {},
              body: {
                full_name: "Dedicated Flow User",
                email: "dedicated@test.com",
                role,
                password: "StrongPass!2026",
              },
            },
            makeMockRes(),
            models,
          ),
        /dedicated workflow/,
      );
    }
  });

  it("blocks permission escalation (RBAC_MANAGE by non-SuperAdmin and invalid role permissions)", async () => {
    const models = makeModels(fixtureOpts());
    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: tpoA,
            headers: {},
            body: {
              full_name: "Coord",
              email: "coord2@test.com",
              role: CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR,
              password: "StrongPass!2026",
              permissions: [PERMISSIONS.RBAC_MANAGE],
            },
          },
          makeMockRes(),
          models,
        ),
      /not valid for role|RBAC_MANAGE/,
    );

    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: collegeAdminA,
            headers: {},
            body: {
              full_name: "TPO Escalation",
              email: "tpo2@test.com",
              role: CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
              password: "StrongPass!2026",
              permissions: [PERMISSIONS.RBAC_MANAGE],
            },
          },
          makeMockRes(),
          models,
        ),
      /Only Super Admin may grant RBAC_MANAGE/,
    );
  });

  it("validates university->college->department and exam/interview/student ownership", async () => {
    const models = makeModels(fixtureOpts());

    // College does not belong to university
    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: superAdmin,
            headers: {},
            body: {
              full_name: "Bad Link",
              email: "badlink@test.com",
              role: CANONICAL_ROLES.COLLEGE_ADMIN,
              password: "StrongPass!2026",
              university_id: uniA,
              college_id: colB1,
            },
          },
          makeMockRes(),
          models,
        ),
      /does not belong to the specified university/,
    );

    // Department from another college
    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: collegeAdminA,
            headers: {},
            body: {
              full_name: "Bad Dept",
              email: "baddept@test.com",
              role: CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR,
              password: "StrongPass!2026",
              college_id: colA1,
              department_ids: [deptB1],
            },
          },
          makeMockRes(),
          models,
        ),
      /department does not belong to the specified college/,
    );

    // Foreign exam
    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: collegeAdminA,
            headers: {},
            body: {
              full_name: "Bad Exam",
              email: "badexam@test.com",
              role: CANONICAL_ROLES.EVALUATOR_MENTOR,
              password: "StrongPass!2026",
              college_id: colA1,
              assigned_exam_ids: [examB1],
            },
          },
          makeMockRes(),
          models,
        ),
      /exam does not belong to the specified college/,
    );

    // Foreign interview & student
    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: collegeAdminA,
            headers: {},
            body: {
              full_name: "Bad IV",
              email: "badiv@test.com",
              role: CANONICAL_ROLES.EVALUATOR_MENTOR,
              password: "StrongPass!2026",
              college_id: colA1,
              assigned_interview_ids: [ivB1],
            },
          },
          makeMockRes(),
          models,
        ),
      /interview does not belong to the specified college/,
    );

    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: collegeAdminA,
            headers: {},
            body: {
              full_name: "Bad Stu",
              email: "badstu@test.com",
              role: CANONICAL_ROLES.EVALUATOR_MENTOR,
              password: "StrongPass!2026",
              college_id: colA1,
              assigned_student_ids: [stuB1],
            },
          },
          makeMockRes(),
          models,
        ),
      /student does not belong to the specified college/,
    );
  });

  it("blocks cross-college and cross-university scope updates", async () => {
    const models = makeModels(fixtureOpts());
    const createRes = makeMockRes();
    await createRbacUserHandler(
      {
        user: collegeAdminA,
        headers: {},
        body: {
          full_name: "TPO A",
          email: "tpoa_scope@test.com",
          role: CANONICAL_ROLES.TPO_PLACEMENT_OFFICER,
          password: "StrongPass!2026",
          college_id: colA1,
        },
      },
      createRes,
      models,
    );
    const userId = createRes.body.user._id;

    // College Admin A attempts to move user to College B1
    await assert.rejects(
      () =>
        updateUserScopeHandler(
          {
            user: collegeAdminA,
            params: { userId },
            headers: {},
            body: { college_id: colB1 },
          },
          makeMockRes(),
          models,
        ),
      /Cross-college provisioning denied/,
    );

    // University Admin A attempts to move user to University B
    await assert.rejects(
      () =>
        updateUserScopeHandler(
          {
            user: uniAdminA,
            params: { userId },
            headers: {},
            body: { university_id: uniB },
          },
          makeMockRes(),
          models,
        ),
      /Cross-university provisioning denied/,
    );
  });

  it("rejects duplicate emails across collections and weak passwords", async () => {
    const models = makeModels(fixtureOpts());

    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: collegeAdminA,
            headers: {},
            body: {
              full_name: "Dup Student Email",
              email: "existing.student@test.com",
              role: CANONICAL_ROLES.EVALUATOR_MENTOR,
              password: "StrongPass!2026",
              college_id: colA1,
            },
          },
          makeMockRes(),
          models,
        ),
      /already exists/,
    );

    await assert.rejects(
      () =>
        createRbacUserHandler(
          {
            user: collegeAdminA,
            headers: {},
            body: {
              full_name: "Weak Pass",
              email: "weak@test.com",
              role: CANONICAL_ROLES.EVALUATOR_MENTOR,
              password: "password123",
              college_id: colA1,
            },
          },
          makeMockRes(),
          models,
        ),
      /too weak|uppercase/,
    );
  });

  it("enforces single-use invitation acceptance, blocks reuse/expiry, and manages status lifecycle", async () => {
    const models = makeModels(fixtureOpts());
    const createRes = makeMockRes();
    await createRbacUserHandler(
      {
        user: tpoA,
        headers: {},
        body: {
          full_name: "Invited Mentor",
          email: "mentor@collegea.edu",
          role: CANONICAL_ROLES.EVALUATOR_MENTOR,
          provisioning_mode: "INVITATION",
          college_id: colA1,
          assigned_student_ids: [stuA1],
          permissions: [PERMISSIONS.ASSIGNED_STUDENT_MENTOR],
        },
      },
      createRes,
      models,
    );

    const userId = createRes.body.user._id;
    const rawToken = createRes.body.invitation.rawToken;
    assert.equal(createRes.body.user.status, "Inactive");
    assert.ok(rawToken);

    // Cannot activate via status endpoint before invitation acceptance
    await assert.rejects(
      () =>
        updateUserStatusHandler(
          { user: tpoA, params: { userId }, headers: {}, body: { status: "Active" } },
          makeMockRes(),
          models,
        ),
      /complete password setup/,
    );

    // Accept invitation
    const acceptRes = makeMockRes();
    await acceptRbacInvitationHandler(
      {
        params: { token: rawToken },
        headers: {},
        body: { password: "MentorPass!2026", confirm_password: "MentorPass!2026" },
      },
      acceptRes,
      models,
    );
    assert.equal(acceptRes.statusCode, 200);
    assert.equal(acceptRes.body.user.status, "Active");

    // Reuse of same token must fail
    await assert.rejects(
      () =>
        acceptRbacInvitationHandler(
          {
            params: { token: rawToken },
            headers: {},
            body: { password: "AnotherPass!2026", confirm_password: "AnotherPass!2026" },
          },
          makeMockRes(),
          models,
        ),
      /Invalid or already used/,
    );

    // Resend on already accepted user fails
    await assert.rejects(
      () => resendRbacInvitationHandler({ user: tpoA, params: { userId }, headers: {} }, makeMockRes(), models),
      /already accepted/,
    );

    // Suspend and reactivate
    const suspendRes = makeMockRes();
    await updateUserStatusHandler(
      { user: tpoA, params: { userId }, headers: {}, body: { status: "Suspended", reason: "Audit review" } },
      suspendRes,
      models,
    );
    assert.equal(suspendRes.body.user.status, "Suspended");
    assert.equal(suspendRes.body.user.is_active, false);

    // Permission update + audit log check
    const permRes = makeMockRes();
    await updateUserPermissionsHandler(
      { user: tpoA, params: { userId }, headers: {}, body: { grant: [PERMISSIONS.CAREER_GUIDANCE_WRITE] } },
      permRes,
      models,
    );
    assert.ok(permRes.body.permissions.includes(PERMISSIONS.CAREER_GUIDANCE_WRITE));
    assert.ok(models._auditLogs.some((l) => l.action === "RBAC_USER_STATUS_UPDATED"));
    assert.ok(models._auditLogs.some((l) => l.action === "RBAC_USER_PERMISSIONS_UPDATED"));
  });
});
