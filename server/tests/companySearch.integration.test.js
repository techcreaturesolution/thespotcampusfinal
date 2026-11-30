import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import express from "express";
import "express-async-errors";
import mongoose from "mongoose";
import { createCompanyMasterService } from "../src/modules/company/company.master.service.js";
import { authorizePermissions } from "../src/middleware/authMiddleware.js";
import { validateCompanyListQuery } from "../src/modules/company/company.master.validator.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_STATUS,
  REMINDER_STATUS,
  STATUS,
} from "../src/utils/constants.js";

const buildQueryStub = (rows) => {
  let sortSpec = null;
  let skipN = 0;
  let limitN = 0;
  const apply = () => {
    let data = [...rows];
    if (sortSpec) {
      data.sort((a, b) => {
        for (const [k, dir] of Object.entries(sortSpec)) {
          const av = a[k] instanceof Date ? a[k].getTime() : String(a[k] ?? "");
          const bv = b[k] instanceof Date ? b[k].getTime() : String(b[k] ?? "");
          if (av !== bv) return dir >= 0 ? (av > bv ? 1 : -1) : av < bv ? 1 : -1;
        }
        return 0;
      });
    }
    if (skipN > 0) data = data.slice(skipN);
    if (limitN > 0) data = data.slice(0, limitN);
    return data;
  };
  const q = {
    select() { return q; },
    sort(s) { sortSpec = s; return q; },
    skip(n) { skipN = n; return q; },
    limit(n) { limitN = n; return q; },
    lean: async () => apply(),
    then: (res, rej) => Promise.resolve(apply()).then(res, rej),
  };
  return q;
};

const matchesFilter = (doc, filter = {}) => {
  if (!filter || typeof filter !== "object") return true;
  for (const [k, v] of Object.entries(filter)) {
    if (k === "$and") {
      if (!v.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (k === "$or") {
      if (!v.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const dv = doc[k];
    if (v && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v) && !(v instanceof mongoose.Types.ObjectId)) {
      if (Object.prototype.hasOwnProperty.call(v, "$regex")) {
        const rx = new RegExp(v.$regex, v.$options || "");
        if (!rx.test(String(dv || ""))) return false;
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$exists")) {
        if ((dv !== undefined) !== v.$exists) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$size")) {
        if (!Array.isArray(dv) || dv.length !== v.$size) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$ne")) {
        if (String(dv) === String(v.$ne) || dv === v.$ne) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$in")) {
        const list = v.$in.map(String);
        if (Array.isArray(dv)) {
          if (!dv.some((el) => list.includes(String(el)))) return false;
        } else if (!list.includes(String(dv))) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$nin")) {
        if (v.$nin.map(String).includes(String(dv))) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$lt")) {
        if (dv === null || dv === undefined || new Date(dv).getTime() >= new Date(v.$lt).getTime()) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$gte")) {
        if (dv === null || dv === undefined || new Date(dv).getTime() < new Date(v.$gte).getTime()) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$lte")) {
        if (dv === null || dv === undefined || new Date(dv).getTime() > new Date(v.$lte).getTime()) return false;
      }
      continue;
    }
    if (v === null) {
      if (dv !== null && dv !== undefined) return false;
      continue;
    }
    if (Array.isArray(dv)) {
      if (!dv.some((el) => String(el) === String(v))) return false;
      continue;
    }
    if (String(dv) !== String(v)) return false;
  }
  return true;
};

const createCollectionStub = (initialRows = []) => {
  const store = [...initialRows];
  return {
    store,
    find(filter = {}) {
      return buildQueryStub(store.filter((d) => matchesFilter(d, filter)));
    },
    distinct: async (field, filter = {}) => {
      const matching = store.filter((d) => matchesFilter(d, filter));
      return [...new Set(matching.map((d) => d[field]).filter(Boolean))];
    },
    countDocuments: async (filter = {}) => store.filter((d) => matchesFilter(d, filter)).length,
  };
};

const setupHarness = () => {
  const instAId = new mongoose.Types.ObjectId();
  const instBId = new mongoose.Types.ObjectId();
  const cAcmeId = new mongoose.Types.ObjectId();
  const cAcmeTechId = new mongoose.Types.ObjectId();
  const cFinEdgeId = new mongoose.Types.ObjectId();
  const cArchivedId = new mongoose.Types.ObjectId();
  const cInstBId = new mongoose.Types.ObjectId();

  const Company = createCollectionStub([
    {
      _id: cAcmeId,
      company_name: "ACME",
      normalized_name: "acme",
      display_name: "ACME Labs",
      company_type: "Startup",
      industry: "IT",
      city: "Ahmedabad",
      country: "India",
      official_domain: "acme.io",
      normalized_domain: "acme.io",
      company_email: "secret-acme@acme.io",
      company_password: "hashed_password_secret",
      lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      institute_id: instAId,
      is_deleted: false,
      createdAt: new Date("2026-05-10T10:00:00.000Z"),
      updatedAt: new Date("2026-05-11T10:00:00.000Z"),
    },
    {
      _id: cAcmeTechId,
      company_name: "Acme (Cloud) Systems",
      normalized_name: "acme (cloud) systems",
      company_type: "Private",
      industry: "Cloud",
      city: "Bengaluru",
      country: "India",
      official_domain: "acmecloud.io",
      normalized_domain: "acmecloud.io",
      lifecycle_status: COMPANY_MASTER_STATUS.INACTIVE,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      institute_id: instAId,
      is_deleted: false,
      createdAt: new Date("2026-04-01T10:00:00.000Z"),
      updatedAt: new Date("2026-04-02T10:00:00.000Z"),
    },
    {
      _id: cFinEdgeId,
      company_name: "FinEdge Corp",
      normalized_name: "finedge corp",
      company_type: "Private",
      industry: "FinTech",
      city: "Mumbai",
      country: "India",
      lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      institute_id: instAId,
      is_deleted: false,
      createdAt: new Date("2026-03-15T10:00:00.000Z"),
      updatedAt: new Date("2026-03-20T10:00:00.000Z"),
    },
    {
      _id: cArchivedId,
      company_name: "Legacy Archived Co",
      normalized_name: "legacy archived co",
      company_type: "Other",
      industry: "Manufacturing",
      city: "Pune",
      lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      institute_id: instAId,
      is_deleted: true,
      createdAt: new Date("2025-01-10T10:00:00.000Z"),
      updatedAt: new Date("2025-02-10T10:00:00.000Z"),
    },
    {
      _id: cInstBId,
      company_name: "Institute B Secret Co",
      normalized_name: "institute b secret co",
      company_type: "Startup",
      industry: "IT",
      city: "Delhi",
      lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      institute_id: instBId,
      is_deleted: false,
      createdAt: new Date("2026-05-10T10:00:00.000Z"),
      updatedAt: new Date("2026-05-10T10:00:00.000Z"),
    },
  ]);

  const CompanyRecruiter = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_id: cAcmeId, institute_id: instAId, status: RECRUITER_STATUS.ACTIVE, is_primary: true, is_deleted: false },
  ]);
  const CompanyContact = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_id: cAcmeId, institute_id: instAId, status: "Active", is_deleted: false },
  ]);
  const CompanyHiringHistory = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_id: cFinEdgeId, institute_id: instAId, hiring_year: 2025, is_archived: false },
  ]);
  const CompanyReminder = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_id: cAcmeId, institute_id: instAId, status: REMINDER_STATUS.PENDING, due_at: new Date("2020-01-01T00:00:00.000Z"), is_deleted: false },
  ]);

  const service = createCompanyMasterService({
    Company,
    CompanyRecruiter,
    CompanyContact,
    CompanyHiringHistory,
    CompanyReminder,
  });

  const app = express();
  app.use((req, _res, next) => {
    const hdr = req.headers["x-test-user"];
    if (hdr) req.user = JSON.parse(String(hdr));
    next();
  });
  app.get(
    "/api/companies",
    authorizePermissions("Admin", "College", "TPO", "University", "Student"),
    validateCompanyListQuery,
    async (req, res) => {
      res.json(await service.listCompanies(req.user, req.query));
    },
  );
  app.use(errorHandlerMiddleware);

  const request = (urlPath, user) =>
    new Promise((resolve, reject) => {
      const server = http.createServer(app);
      server.listen(0, () => {
        const { port } = server.address();
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port,
            path: urlPath,
            method: "GET",
            headers: user ? { "x-test-user": JSON.stringify(user) } : {},
          },
          (res) => {
            let raw = "";
            res.on("data", (c) => { raw += c; });
            res.on("end", () => {
              server.close();
              resolve({ status: res.statusCode, data: raw ? JSON.parse(raw) : {} });
            });
          },
        );
        req.on("error", (e) => {
          server.close();
          reject(e);
        });
        req.end();
      });
    });

  return {
    ids: { instAId: String(instAId), instBId: String(instBId), cAcmeId: String(cAcmeId) },
    stores: { Company },
    request,
  };
};

test("S2-09 E2E Company search semantics, multi-value/date/relationship filters, RBAC, institute isolation, and security", async () => {
  const h = setupHarness();
  const admin = { userId: String(new mongoose.Types.ObjectId()), role: "Admin" };
  const collegeA = { userId: h.ids.instAId, role: "College" };
  const student = { userId: String(new mongoose.Types.ObjectId()), role: "Student" };

  // 1. Case-insensitive, whitespace normalized, special characters & relevance prioritization (ACME exact > Acme (Cloud) Systems)
  const relRes = await h.request("/api/companies?search=%20acme%20&include_facets=true", admin);
  assert.equal(relRes.status, 200);
  assert.equal(relRes.data.companies.length, 2);
  assert.equal(relRes.data.companies[0].company_name, "ACME");
  assert.equal(relRes.data.facets.lifecycle_counts.Archived, 1);

  const specCharRes = await h.request("/api/companies?search=(Cloud)", admin);
  assert.equal(specCharRes.status, 200);
  assert.equal(specCharRes.data.companies.length, 1);
  assert.equal(specCharRes.data.companies[0].company_name, "Acme (Cloud) Systems");

  // 2. Multi-value filters (AND across categories, OR within category) + UTC date filter
  const multiRes = await h.request(
    "/api/companies?company_type=Startup,Private&industry=IT,FinTech&lifecycle_status=Active,Inactive&created_from=2026-05-10&created_to=2026-05-10",
    admin,
  );
  assert.equal(multiRes.status, 200);
  // Expect ACME and Institute B Secret Co (both match Startup + IT + Active + May 10)
  assert.equal(multiRes.data.companies.length, 2);

  // 3. Institute Isolation: College A sees ONLY Institute A's companies (never Institute B Secret Co), even via cross-institute param attempt
  const instGet = await h.request("/api/companies?search=acme", collegeA);
  assert.equal(instGet.status, 200);
  assert.equal(instGet.data.companies.length, 1);
  assert.equal(instGet.data.companies[0].company_name, "ACME");

  const crossInstAttempt = await h.request(`/api/companies?institute_id=${h.ids.instBId}`, collegeA);
  assert.equal(crossInstAttempt.status, 403);

  // 4. Cross-module relationship filters (Recruiter, Primary Recruiter, Contact, Hiring History, Overdue Follow-up)
  const recFilter = await h.request("/api/companies?has_recruiter=true&has_primary_recruiter=true&has_contact=true&followup_status=OVERDUE", collegeA);
  assert.equal(recFilter.status, 200);
  assert.equal(recFilter.data.companies.length, 1);
  assert.equal(recFilter.data.companies[0].company_name, "ACME");

  const historyFilter = await h.request("/api/companies?has_hiring_history=true", collegeA);
  assert.equal(historyFilter.status, 200);
  assert.equal(historyFilter.data.companies.length, 1);
  assert.equal(historyFilter.data.companies[0].company_name, "FinEdge Corp");

  // 5. Security guards: Student cannot use internal relationship filters, password/sensitive emails omitted for Student, invalid sort & limit > 50 & operator injection blocked
  const stuRel = await h.request("/api/companies?has_recruiter=true", student);
  assert.equal(stuRel.status, 403);

  const stuList = await h.request("/api/companies?search=ACME", student);
  assert.equal(stuList.status, 200);
  assert.equal(stuList.data.companies[0].company_email, undefined);
  assert.equal(stuList.data.companies[0].company_password, undefined);

  const badSort = await h.request("/api/companies?sort=company_password", admin);
  assert.equal(badSort.status, 400);

  const badLimit = await h.request("/api/companies?limit=500", admin);
  assert.equal(badLimit.status, 400);

  const opInject = await h.request("/api/companies?$where=1", admin);
  assert.equal(opInject.status, 400);

  // 6. Include archived for Admin returns Archived company cleanly
  const archRes = await h.request("/api/companies?lifecycle_status=Archived&include_archived=true", admin);
  assert.equal(archRes.status, 200);
  assert.equal(archRes.data.companies.length, 1);
  assert.equal(archRes.data.companies[0].company_name, "Legacy Archived Co");

  // 7. Data integrity: search queries remain read-only (updatedAt untouched)
  assert.equal(h.stores.Company.store[0].updatedAt.toISOString(), "2026-05-11T10:00:00.000Z");
});

test("S2-09 security scan confirms zero deprecated college_id keys across search files", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const files = [
    "src/modules/company/company.model.js",
    "src/modules/company/company.master.service.js",
    "src/modules/company/company.master.validator.js",
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(/\bcollege_?id\b/i.test(src), false, `Found deprecated key in ${rel}`);
  }
});
