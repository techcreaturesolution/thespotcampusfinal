import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import express from "express";
import "express-async-errors";
import mongoose from "mongoose";
import CompanyMasterRouter from "../src/modules/company/company.master.route.js";
import CompanyRecruiterRouter from "../src/modules/companyRecruiters/companyRecruiter.route.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_user from "../src/modules/auth/user.model.js";
import tbl_company_recruiter from "../src/modules/companyRecruiters/companyRecruiter.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_PERMISSIONS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_STATUS,
} from "../src/utils/constants.js";

const buildQueryStub = (rows) => {
  const q = {
    select() {
      return q;
    },
    populate() {
      return q;
    },
    sort() {
      return q;
    },
    skip() {
      return q;
    },
    limit() {
      return q;
    },
    lean: async () => rows,
    then(resolve, reject) {
      return Promise.resolve(rows).then(resolve, reject);
    },
  };
  return q;
};

const matchFilter = (doc, filter = {}) => {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === "$or") {
      if (!cond.some((c) => matchFilter(doc, c))) return false;
      continue;
    }
    if (key === "$and") {
      if (!cond.every((c) => matchFilter(doc, c))) return false;
      continue;
    }
    if (cond === null) {
      if ((doc[key] ?? null) !== null) return false;
      continue;
    }
    if (cond && typeof cond === "object" && !(cond instanceof mongoose.Types.ObjectId)) {
      if ("$ne" in cond && String(doc[key]) === String(cond.$ne)) return false;
      if ("$in" in cond && !cond.$in.map(String).includes(String(doc[key]))) return false;
      continue;
    }
    if (String(doc[key]) !== String(cond)) return false;
  }
  return true;
};

test("S2-04 HTTP Integration: primary assignment, idempotency, unassign, eligibility, concurrency, RBAC & IDOR", async (t) => {
  const companyAId = new mongoose.Types.ObjectId().toString();
  const companyBId = new mongoose.Types.ObjectId().toString();
  const collegeId = new mongoose.Types.ObjectId().toString();
  const studentId = new mongoose.Types.ObjectId().toString();

  const uAdminId = new mongoose.Types.ObjectId().toString();
  const uRecAId = new mongoose.Types.ObjectId().toString();
  const uRecBId = new mongoose.Types.ObjectId().toString();
  const uViewerId = new mongoose.Types.ObjectId().toString();
  const uInactiveUserId = new mongoose.Types.ObjectId().toString();
  const uDisabledUserId = new mongoose.Types.ObjectId().toString();
  const uCompanyBRecId = new mongoose.Types.ObjectId().toString();

  const rAdminId = new mongoose.Types.ObjectId().toString();
  const rRecAId = new mongoose.Types.ObjectId().toString();
  const rRecBId = new mongoose.Types.ObjectId().toString();
  const rViewerId = new mongoose.Types.ObjectId().toString();
  const rInactiveStatusId = new mongoose.Types.ObjectId().toString();
  const rRemovedStatusId = new mongoose.Types.ObjectId().toString();
  const rDisabledUserAssocId = new mongoose.Types.ObjectId().toString();
  const rCompanyBAssocId = new mongoose.Types.ObjectId().toString();

  const state = {
    companies: [
      {
        _id: companyAId,
        company_name: "Alpha Primary Corp",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
      {
        _id: companyBId,
        company_name: "Beta Corp",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
    ],
    users: [
      { _id: uAdminId, full_name: "Admin Recruiter", email: "admin@alpha.com", is_active: true, status: "Active" },
      { _id: uRecAId, full_name: "Recruiter A", email: "a@alpha.com", is_active: true, status: "Active" },
      { _id: uRecBId, full_name: "Recruiter B", email: "b@alpha.com", is_active: true, status: "Active" },
      { _id: uViewerId, full_name: "Viewer User", email: "viewer@alpha.com", is_active: true, status: "Active" },
      { _id: uInactiveUserId, full_name: "Inactive User", email: "inactive@alpha.com", is_active: true, status: "Active" },
      { _id: uDisabledUserId, full_name: "Disabled Account", email: "disabled@alpha.com", is_active: false, status: "Suspended" },
      { _id: uCompanyBRecId, full_name: "Beta Recruiter", email: "b@beta.com", is_active: true, status: "Active" },
    ],
    recruiters: [
      {
        _id: rAdminId,
        company_id: companyAId,
        user_id: uAdminId,
        recruiter_role: "COMPANY_ADMIN",
        permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.COMPANY_ADMIN],
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: false,
        is_deleted: false,
      },
      {
        _id: rRecAId,
        company_id: companyAId,
        user_id: uRecAId,
        recruiter_role: "SENIOR_RECRUITER",
        permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.SENIOR_RECRUITER],
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: false,
        is_deleted: false,
      },
      {
        _id: rRecBId,
        company_id: companyAId,
        user_id: uRecBId,
        recruiter_role: "RECRUITER",
        permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER],
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: false,
        is_deleted: false,
      },
      {
        _id: rViewerId,
        company_id: companyAId,
        user_id: uViewerId,
        recruiter_role: "VIEWER",
        permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.VIEWER],
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: false,
        is_deleted: false,
      },
      {
        _id: rInactiveStatusId,
        company_id: companyAId,
        user_id: uInactiveUserId,
        recruiter_role: "RECRUITER",
        permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER],
        status: RECRUITER_STATUS.INACTIVE,
        is_primary: false,
        is_deleted: false,
      },
      {
        _id: rRemovedStatusId,
        company_id: companyAId,
        user_id: new mongoose.Types.ObjectId().toString(),
        recruiter_role: "RECRUITER",
        permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER],
        status: RECRUITER_STATUS.REMOVED,
        is_primary: false,
        is_deleted: true,
      },
      {
        _id: rDisabledUserAssocId,
        company_id: companyAId,
        user_id: uDisabledUserId,
        recruiter_role: "RECRUITER",
        permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER],
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: false,
        is_deleted: false,
      },
      {
        _id: rCompanyBAssocId,
        company_id: companyBId,
        user_id: uCompanyBRecId,
        recruiter_role: "COMPANY_ADMIN",
        permissions: [...RECRUITER_ROLE_DEFAULT_PERMISSIONS.COMPANY_ADMIN],
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: true,
        is_deleted: false,
      },
    ],
    jobs: [
      { _id: "job1", job_company_id: companyAId, created_by_user_id: uRecAId },
    ],
    auditLogs: [],
  };

  const backups = [
    [tbl_company, "findById", tbl_company.findById],
    [tbl_user, "findById", tbl_user.findById],
    [tbl_user, "find", tbl_user.find],
    [tbl_company_recruiter, "findOne", tbl_company_recruiter.findOne],
    [tbl_company_recruiter, "findById", tbl_company_recruiter.findById],
    [tbl_company_recruiter, "find", tbl_company_recruiter.find],
    [tbl_company_recruiter, "countDocuments", tbl_company_recruiter.countDocuments],
    [tbl_company_recruiter, "updateMany", tbl_company_recruiter.updateMany],
    [tbl_company_recruiter, "findByIdAndUpdate", tbl_company_recruiter.findByIdAndUpdate],
    [tbl_tpo, "findById", tbl_tpo.findById],
    [tbl_audit_log, "create", tbl_audit_log.create],
  ];

  tbl_company.findById = (id) =>
    buildQueryStub(state.companies.find((c) => String(c._id) === String(id)) || null);
  tbl_user.findById = (id) =>
    buildQueryStub(state.users.find((u) => String(u._id) === String(id)) || null);
  tbl_user.find = (filter) =>
    buildQueryStub(state.users.filter((u) => matchFilter(u, filter)));
  tbl_company_recruiter.findOne = (filter) =>
    buildQueryStub(state.recruiters.find((r) => matchFilter(r, filter)) || null);
  tbl_company_recruiter.findById = (id) =>
    buildQueryStub(state.recruiters.find((r) => String(r._id) === String(id)) || null);
  tbl_company_recruiter.find = (filter) =>
    buildQueryStub(state.recruiters.filter((r) => matchFilter(r, filter)));
  tbl_company_recruiter.countDocuments = async (filter) =>
    state.recruiters.filter((r) => matchFilter(r, filter)).length;
  tbl_company_recruiter.updateMany = async (filter, update) => {
    for (const r of state.recruiters) {
      if (matchFilter(r, filter)) Object.assign(r, update.$set || {});
    }
    return { modifiedCount: 1 };
  };
  tbl_company_recruiter.findByIdAndUpdate = async (id, update) => {
    const target = state.recruiters.find((r) => String(r._id) === String(id));
    if (!target) return null;
    if (update?.$set?.is_primary === true && target.status === RECRUITER_STATUS.ACTIVE && !target.is_deleted) {
      const conflict = state.recruiters.find(
        (r) =>
          String(r._id) !== String(id) &&
          String(r.company_id) === String(target.company_id) &&
          r.is_primary &&
          r.status === RECRUITER_STATUS.ACTIVE &&
          !r.is_deleted,
      );
      if (conflict) {
        const err = new Error("E11000 concurrent primary duplicate key");
        err.code = 11000;
        throw err;
      }
    }
    Object.assign(target, update.$set || {}, { updatedAt: new Date() });
    return target;
  };
  tbl_tpo.findById = () => buildQueryStub(null);
  tbl_audit_log.create = async (entry) => {
    state.auditLogs.push(entry);
    return entry;
  };

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const role = req.headers["x-test-role"];
    const userId = req.headers["x-test-user-id"];
    if (!role) return res.status(401).json({ msg: "Authentication required" });
    req.user = { role, userId, companyId: req.headers["x-company-id"] || null };
    return next();
  });
  app.use("/api/companies", CompanyMasterRouter);
  app.use("/api/company-recruiters", CompanyRecruiterRouter);
  app.use(errorHandlerMiddleware);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [obj, key, orig] of backups) obj[key] = orig;
  });

  const api = async (method, urlPath, { role, userId, companyId, body } = {}) => {
    const headers = { "content-type": "application/json" };
    if (role) headers["x-test-role"] = role;
    if (userId) headers["x-test-user-id"] = userId;
    if (companyId) headers["x-company-id"] = companyId;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  // 1. Auth & initial no-primary read state
  assert.equal((await api("GET", `/api/companies/${companyAId}/recruiters/primary`)).status, 401);
  assert.equal(
    (await api("GET", `/api/companies/${companyAId}/recruiters/primary`, { role: "Student", userId: studentId })).status,
    403,
  );
  const initialPrimary = await api("GET", `/api/companies/${companyAId}/recruiters/primary`, {
    role: "Company",
    userId: companyAId,
  });
  assert.equal(initialPrimary.status, 200);
  assert.equal(initialPrimary.json.has_primary, false);
  assert.equal(initialPrimary.json.recruiter, null);

  // 2. First primary assignment (Company Admin recruiter sets Recruiter A) -> PRIMARY_RECRUITER_ASSIGNED
  const firstAssign = await api("PATCH", `/api/companies/${companyAId}/recruiters/${rRecAId}/primary`, {
    role: "Recruiter",
    userId: uAdminId,
    companyId: companyAId,
    body: { reason: "Initial campus lead" },
  });
  assert.equal(firstAssign.status, 200);
  assert.equal(firstAssign.json.changed, true);
  assert.equal(firstAssign.json.recruiter.is_primary, true);
  assert.equal(state.auditLogs.filter((l) => l.action === "PRIMARY_RECRUITER_ASSIGNED").length, 1);

  // 3. Idempotent re-assignment of same primary -> 200, changed: false, NO extra audit log!
  const beforeLogs = state.auditLogs.length;
  const repeatAssign = await api("PATCH", `/api/companies/${companyAId}/recruiters/${rRecAId}/primary`, {
    role: "Company",
    userId: companyAId,
  });
  assert.equal(repeatAssign.status, 200);
  assert.equal(repeatAssign.json.changed, false);
  assert.equal(state.auditLogs.length, beforeLogs);

  // 4. Reassign via canonical body endpoint PATCH /companies/:companyId/recruiters/primary -> PRIMARY_RECRUITER_CHANGED
  const reassign = await api("PATCH", `/api/companies/${companyAId}/recruiters/primary`, {
    role: "Company",
    userId: companyAId,
    body: { recruiter_id: rRecBId, reason: "Handover for fall placements" },
  });
  assert.equal(reassign.status, 200);
  assert.equal(reassign.json.changed, true);
  assert.equal(state.recruiters.find((r) => r._id === rRecAId).is_primary, false);
  assert.equal(state.recruiters.find((r) => r._id === rRecBId).is_primary, true);
  assert.equal(state.auditLogs.filter((l) => l.action === "PRIMARY_RECRUITER_CHANGED").length, 1);

  // Historical job ownership preserved unchanged!
  assert.equal(state.jobs[0].created_by_user_id, uRecAId);

  // 5. Institutional read allowed; write blocked
  const instRead = await api("GET", `/api/companies/${companyAId}/recruiters/primary`, {
    role: "College",
    userId: collegeId,
  });
  assert.equal(instRead.status, 200);
  assert.equal(instRead.json.has_primary, true);
  assert.equal(instRead.json.recruiter._id, rRecBId);
  assert.equal(
    (
      await api("PATCH", `/api/companies/${companyAId}/recruiters/${rRecAId}/primary`, {
        role: "College",
        userId: collegeId,
      })
    ).status,
    403,
  );

  // 6. Negative cases: privilege escalation, cross-company IDOR/tampering, ineligible roles & statuses, mass assignment
  // Ordinary RECRUITER without MANAGE_PRIMARY_RECRUITER cannot self-promote or promote others
  assert.equal(
    (
      await api("PATCH", `/api/companies/${companyAId}/recruiters/${rRecAId}/primary`, {
        role: "Recruiter",
        userId: uRecAId,
        companyId: companyAId,
      })
    ).status,
    403,
  );
  // Cross-company access (Company B trying to set Company A recruiter)
  assert.equal(
    (
      await api("PATCH", `/api/companies/${companyAId}/recruiters/${rRecAId}/primary`, {
        role: "Company",
        userId: companyBId,
      })
    ).status,
    403,
  );
  // Recruiter tampering (supplying Company B's recruiter ID under Company A route)
  assert.equal(
    (
      await api("PATCH", `/api/companies/${companyAId}/recruiters/${rCompanyBAssocId}/primary`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    403,
  );
  // VIEWER role not eligible
  assert.equal(
    (
      await api("PATCH", `/api/companies/${companyAId}/recruiters/${rViewerId}/primary`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    400,
  );
  // Inactive / Removed / Disabled-user recruiters not eligible
  assert.equal(
    (
      await api("PATCH", `/api/companies/${companyAId}/recruiters/${rInactiveStatusId}/primary`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await api("PATCH", `/api/companies/${companyAId}/recruiters/${rRemovedStatusId}/primary`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await api("PATCH", `/api/companies/${companyAId}/recruiters/${rDisabledUserAssocId}/primary`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    400,
  );
  // Mass assignment blocked
  assert.equal(
    (
      await api("PATCH", `/api/company-recruiters/${rRecAId}`, {
        role: "Company",
        userId: companyAId,
        body: { is_primary: true },
      })
    ).status,
    403,
  );

  // 7. Simultaneous concurrent primary assignments -> single active primary invariant holds!
  const [conc1, conc2] = await Promise.all([
    api("PATCH", `/api/companies/${companyAId}/recruiters/${rRecAId}/primary`, {
      role: "Company",
      userId: companyAId,
    }),
    api("PATCH", `/api/companies/${companyAId}/recruiters/${rAdminId}/primary`, {
      role: "Company",
      userId: companyAId,
    }),
  ]);
  assert.ok([conc1.status, conc2.status].includes(200));
  const activePrimariesAfterRace = state.recruiters.filter(
    (r) => String(r.company_id) === String(companyAId) && r.is_primary && !r.is_deleted,
  );
  assert.equal(activePrimariesAfterRace.length, 1);

  // 8. Unassign primary explicitly -> PRIMARY_RECRUITER_UNASSIGNED
  const unassignRes = await api("DELETE", `/api/companies/${companyAId}/recruiters/primary`, {
    role: "Company",
    userId: companyAId,
    body: { reason: "Temporary restructuring" },
  });
  assert.equal(unassignRes.status, 200);
  assert.equal(unassignRes.json.recruiter.is_primary, false);
  assert.equal(
    state.auditLogs.filter((l) => l.action === "PRIMARY_RECRUITER_UNASSIGNED").length,
    1,
  );
  assert.equal(
    (
      await api("DELETE", `/api/companies/${companyAId}/recruiters/primary`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    404,
  );

  // 9. Zero college_id in S2-04 migration/files
  const root = path.resolve(import.meta.dirname, "..");
  const migSrc = fs.readFileSync(
    path.join(root, "src/migrations/007_primary_recruiter_consistency.js"),
    "utf8",
  );
  assert.equal(/\bcollege_id\b|\bcollegeId\b/.test(migSrc), false);
});
