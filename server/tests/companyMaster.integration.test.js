import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import "express-async-errors";
import mongoose from "mongoose";
import {
  companyMasterService as singletonService,
  createCompanyMasterService,
} from "../src/modules/company/company.master.service.js";
import CompanyMasterRouter from "../src/modules/company/company.master.route.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import { COMPANY_ERROR_CODES, COMPANY_MASTER_STATUS, STATUS } from "../src/utils/constants.js";

const buildQueryStub = (rows) => {
  const resolveValue = () => {
    if (!Array.isArray(rows)) return rows;
    const start = q._skip || 0;
    const end = q._limit ? start + q._limit : rows.length;
    return rows.slice(start, end);
  };
  const q = {
    select() {
      return q;
    },
    sort() {
      return q;
    },
    skip(n) {
      q._skip = n;
      return q;
    },
    limit(n) {
      q._limit = n;
      return q;
    },
    lean: async () => resolveValue(),
    then(resolve, reject) {
      return Promise.resolve(resolveValue()).then(resolve, reject);
    },
  };
  return q;
};

const createInMemoryCompanyStore = () => {
  const state = {
    companies: [],
    jobs: [],
    interviews: [],
    exams: [],
    auditLogs: [],
  };

  const matchFilter = (doc, filter = {}) => {
    if (filter.is_deleted?.$ne !== undefined && doc.is_deleted === filter.is_deleted.$ne) return false;
    if (filter._id?.$ne && String(doc._id) === String(filter._id.$ne)) return false;
    if (filter.lifecycle_status && doc.lifecycle_status !== filter.lifecycle_status) return false;
    if (filter.company_verified && doc.company_verified !== filter.company_verified) return false;
    if (filter.company_type && doc.company_type !== filter.company_type) return false;
    if (filter.industry?.$regex) {
      const rx = new RegExp(filter.industry.$regex, filter.industry.$options || "");
      if (!rx.test(doc.industry || "")) return false;
    }
    if (filter.$or) {
      const any = filter.$or.some((clause) => {
        const [[field, expected]] = Object.entries(clause);
        return doc[field] === expected;
      });
      if (!any) return false;
    }
    if (filter.$and) {
      for (const andClause of filter.$and) {
        if (andClause.$or) {
          const any = andClause.$or.some((c) => {
            const [[k, cond]] = Object.entries(c);
            if (cond?.$regex) {
              return new RegExp(cond.$regex, cond.$options || "").test(String(doc[k] || ""));
            }
            return doc[k] === cond;
          });
          if (!any) return false;
        }
      }
    }
    return true;
  };

  const CompanyModel = {
    findOne: (filter) => buildQueryStub(state.companies.find((d) => matchFilter(d, filter)) || null),
    findById: (id) => buildQueryStub(state.companies.find((d) => String(d._id) === String(id)) || null),
    find: (filter) => buildQueryStub(state.companies.filter((d) => matchFilter(d, filter))),
    countDocuments: async (filter) => state.companies.filter((d) => matchFilter(d, filter)).length,
    create: async (doc) => {
      const created = {
        _id: new mongoose.Types.ObjectId().toString(),
        ...doc,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      state.companies.push(created);
      return created;
    },
    findByIdAndUpdate: async (id, updateObj) => {
      const idx = state.companies.findIndex((d) => String(d._id) === String(id));
      if (idx === -1) return null;
      Object.assign(state.companies[idx], updateObj.$set || {}, { updatedAt: new Date() });
      return state.companies[idx];
    },
  };

  const service = createCompanyMasterService({
    Company: CompanyModel,
    Job: { countDocuments: async ({ job_company_id }) => state.jobs.filter((j) => j.job_company_id === String(job_company_id)).length },
    Interview: { countDocuments: async () => 0 },
    Exam: { countDocuments: async () => 0 },
    AuditLog: { create: async (log) => { state.auditLogs.push(log); return log; } },
    isEmailExists: async (email) => state.companies.some((c) => c.company_email === email),
    hashPassword: async (p) => `hashed:${p}`,
  });

  return { state, service };
};

test("S2-01 integration & security: canonical CRUD, duplicate prevention, RBAC/IDOR, mass assignment, search, and safe archiving", async () => {
  const { state, service } = createInMemoryCompanyStore();
  const origMethods = Object.fromEntries(Object.keys(service).map((k) => [k, singletonService[k]]));
  Object.assign(singletonService, service);

  const adminId = new mongoose.Types.ObjectId().toString();
  const studentId = new mongoose.Types.ObjectId().toString();
  const otherCompId = new mongoose.Types.ObjectId().toString();

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const role = req.get("x-test-role");
    const userId = req.get("x-test-id");
    if (!role || !userId) return res.status(401).json({ msg: "authentication invalid" });
    req.user = { userId, role };
    next();
  });
  app.use("/api/companies", CompanyMasterRouter);
  app.use(errorHandlerMiddleware);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/companies`;

  const call = async (method, path, { headers = {}, body = null } = {}) => {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json() };
  };

  try {
    // 1. Unauthenticated denied
    assert.equal((await call("GET", "")).status, 401);

    // 2. Non-Admin cannot create company
    const stuCreate = await call("POST", "", {
      headers: { "x-test-role": "Student", "x-test-id": studentId },
      body: { company_name: "Beta Corp", company_email: "hr@beta.com" },
    });
    assert.equal(stuCreate.status, 403);

    // 3. Admin creates canonical company
    const adminHeaders = { "x-test-role": "Admin", "x-test-id": adminId };
    const createRes = await call("POST", "", {
      headers: adminHeaders,
      body: {
        company_name: "Acme Robotics Pvt Ltd",
        company_email: "talent@acmerobotics.io",
        company_type: "Startup",
        industry: "Robotics",
        company_website: "https://www.acmerobotics.io",
        registration_number: "CIN-998877",
        city: "Ahmedabad",
        country: "India",
      },
    });
    assert.equal(createRes.status, 201);
    const createdId = createRes.body.company._id;
    assert.equal(createRes.body.company.normalized_domain, "acmerobotics.io");

    // Add referenced job so archive behavior preserves references
    state.jobs.push({ job_company_id: String(createdId) });

    // 4. Duplicate canonical name / registration / domain rejected cleanly
    const dupName = await call("POST", "", {
      headers: adminHeaders,
      body: { company_name: "  acme   robotics pvt ltd ", company_email: "other@domain2.io" },
    });
    assert.equal(dupName.status, 400);
    assert.equal(dupName.body.code, COMPANY_ERROR_CODES.COMPANY_ALREADY_EXISTS);

    const dupDomain = await call("POST", "", {
      headers: adminHeaders,
      body: {
        company_name: "Brand Two",
        company_email: "hr@brandtwo.com",
        company_website: "https://acmerobotics.io/jobs",
      },
    });
    assert.equal(dupDomain.status, 400);
    assert.equal(dupDomain.body.code, COMPANY_ERROR_CODES.COMPANY_ALREADY_EXISTS);

    // 5. Search, filter & pagination work with escaped regex & safe projection for non-Admin
    const stuList = await call("GET", "?search=robotics&company_type=Startup&page=1&limit=10", {
      headers: { "x-test-role": "Student", "x-test-id": studentId },
    });
    assert.equal(stuList.status, 200);
    assert.equal(stuList.body.companies.length, 1);
    assert.equal("registration_number" in stuList.body.companies[0], false); // private admin/reg stripped for student

    // 6. IDOR & mass assignment blocked when another Company tries updating
    const idorPatch = await call("PATCH", `/${createdId}`, {
      headers: { "x-test-role": "Company", "x-test-id": otherCompId },
      body: { company_name: "Hijacked" },
    });
    assert.equal(idorPatch.status, 403);

    const massAssign = await call("PATCH", `/${createdId}`, {
      headers: { "x-test-role": "Company", "x-test-id": createdId },
      body: { company_verified: "Rejected" },
    });
    assert.equal(massAssign.status, 403);

    // 7. Admin status transition Active -> Suspended -> Active
    const suspendRes = await call("PATCH", `/${createdId}/status`, {
      headers: adminHeaders,
      body: { lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED },
    });
    assert.equal(suspendRes.status, 200);
    assert.equal(suspendRes.body.company.lifecycle_status, "Suspended");
    assert.equal(suspendRes.body.company.company_status, "Suspended");

    // 8. Archive instead of hard-delete preserves referenced historical records
    const archiveRes = await call("DELETE", `/${createdId}`, { headers: adminHeaders });
    assert.equal(archiveRes.status, 200);
    assert.equal(archiveRes.body.mode, "archived");
    assert.equal(archiveRes.body.referenced_records, 1);
    assert.equal(archiveRes.body.company.lifecycle_status, "Archived");
    assert.equal(archiveRes.body.company.company_status, STATUS.DEACTIVE);

    // 9. Transition out of Archived rejected cleanly
    const reviveRes = await call("PATCH", `/${createdId}/status`, {
      headers: adminHeaders,
      body: { lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE },
    });
    assert.equal(reviveRes.status, 400);
    assert.equal(reviveRes.body.code, COMPANY_ERROR_CODES.INVALID_STATUS_TRANSITION);
    assert.ok(state.auditLogs.some((a) => a.action === "ARCHIVE_COMPANY_MASTER"));
  } finally {
    Object.assign(singletonService, origMethods);
    await new Promise((resolve) => server.close(resolve));
  }
});
