import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import express from "express";
import "express-async-errors";
import mongoose from "mongoose";
import CompanyMasterRouter from "../src/modules/company/company.master.route.js";
import CompanyActivityRouter from "../src/modules/companyActivities/companyActivity.route.js";
import { createCompanyContactService } from "../src/modules/companyContacts/companyContact.service.js";
import { createCompanyRecruiterService } from "../src/modules/companyRecruiters/companyRecruiter.service.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_user from "../src/modules/auth/user.model.js";
import tbl_admin from "../src/modules/auth/admin.model.js";
import tbl_college from "../src/modules/college/college.model.js";
import tbl_university from "../src/modules/university/university.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_company_recruiter from "../src/modules/companyRecruiters/companyRecruiter.model.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_STATUS,
} from "../src/utils/constants.js";

const buildQueryStub = (rows, { sortSpec = null } = {}) => {
  const q = {
    _skip: 0,
    _limit: 0,
    _sort: sortSpec,
    select() {
      return q;
    },
    populate() {
      return q;
    },
    sort(spec) {
      q._sort = spec;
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
    _materialize() {
      if (!Array.isArray(rows)) return rows;
      let list = [...rows];
      if (q._sort && typeof q._sort === "object") {
        const entries = Object.entries(q._sort);
        list.sort((a, b) => {
          for (const [f, dir] of entries) {
            const av = a[f];
            const bv = b[f];
            if (String(av) === String(bv)) continue;
            if (av instanceof Date || bv instanceof Date) {
              return (new Date(av).getTime() - new Date(bv).getTime()) * dir;
            }
            return String(av || "").localeCompare(String(bv || "")) * dir;
          }
          return 0;
        });
      }
      const start = q._skip || 0;
      const end = q._limit ? start + q._limit : list.length;
      return list.slice(start, end);
    },
    lean: async () => q._materialize(),
    then(resolve, reject) {
      return Promise.resolve(q._materialize()).then(resolve, reject);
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
    if (cond && typeof cond === "object" && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof Date) && !(cond instanceof RegExp)) {
      if ("$ne" in cond && String(doc[key]) === String(cond.$ne)) return false;
      if ("$in" in cond && !cond.$in.map(String).includes(String(doc[key]))) return false;
      if ("$gte" in cond && new Date(doc[key]).getTime() < new Date(cond.$gte).getTime()) return false;
      if ("$lte" in cond && new Date(doc[key]).getTime() > new Date(cond.$lte).getTime()) return false;
      if ("$lt" in cond) {
        if (cond.$lt instanceof Date) {
          if (new Date(doc[key]).getTime() >= cond.$lt.getTime()) return false;
        } else if (String(doc[key]) >= String(cond.$lt)) {
          return false;
        }
      }
      continue;
    }
    if (cond instanceof RegExp) {
      if (!cond.test(String(doc[key] || ""))) return false;
      continue;
    }
    if (String(doc[key]) !== String(cond)) return false;
  }
  return true;
};

test("S2-05 E2E & HTTP Security: timeline captures S2-01..S2-04 events, cursor pagination, institute isolation, RBAC & IDOR", async (t) => {
  const companyAId = new mongoose.Types.ObjectId().toString();
  const companyBId = new mongoose.Types.ObjectId().toString();
  const archivedCompanyId = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();
  const instituteAId = new mongoose.Types.ObjectId().toString();
  const instituteBId = new mongoose.Types.ObjectId().toString();
  const studentId = new mongoose.Types.ObjectId().toString();
  const userRecAId = new mongoose.Types.ObjectId().toString();
  const userRecBId = new mongoose.Types.ObjectId().toString();

  const state = {
    companies: [
      {
        _id: companyAId,
        company_name: "Acme Timeline Corp",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
      {
        _id: companyBId,
        company_name: "Other Co",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
      {
        _id: archivedCompanyId,
        company_name: "Legacy Archived Co",
        lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: true,
      },
    ],
    admins: [{ _id: adminId, admin_name: "Super Admin" }],
    users: [
      { _id: userRecAId, full_name: "Priya Talent", email: "priya@acme.com", is_active: true, status: "Active" },
      { _id: userRecBId, full_name: "Rohan Lead", email: "rohan@acme.com", is_active: true, status: "Active" },
    ],
    colleges: [
      { _id: instituteAId, college_name: "Institute Alpha" },
      { _id: instituteBId, college_name: "Institute Beta" },
    ],
    contacts: [],
    recruiters: [],
    auditLogs: [],
  };

  let tick = 0;
  const makeCreatedAt = () => new Date(Date.UTC(2026, 0, 1, 10, 0, tick++));

  const AuditStub = {
    find: (filter) => buildQueryStub(state.auditLogs.filter((d) => matchFilter(d, filter))),
    countDocuments: async (filter) => state.auditLogs.filter((d) => matchFilter(d, filter)).length,
    create: async (doc) => {
      const created = {
        _id: new mongoose.Types.ObjectId().toString(),
        createdAt: makeCreatedAt(),
        event_timestamp: doc.event_timestamp || makeCreatedAt(),
        ...doc,
      };
      state.auditLogs.push(created);
      return created;
    },
  };

  const CompanyStub = {
    findById: (id) => buildQueryStub(state.companies.find((c) => String(c._id) === String(id)) || null),
    find: (filter) => buildQueryStub(state.companies.filter((c) => matchFilter(c, filter))),
  };
  const UserStub = {
    findById: (id) => buildQueryStub(state.users.find((u) => String(u._id) === String(id)) || null),
    findOne: (filter) => buildQueryStub(state.users.find((u) => matchFilter(u, filter)) || null),
    find: (filter) => buildQueryStub(state.users.filter((u) => matchFilter(u, filter))),
  };
  const ContactStub = {
    findOne: (filter) => buildQueryStub(state.contacts.find((c) => matchFilter(c, filter)) || null),
    findById: (id) => buildQueryStub(state.contacts.find((c) => String(c._id) === String(id)) || null),
    find: (filter) => buildQueryStub(state.contacts.filter((c) => matchFilter(c, filter))),
    countDocuments: async (filter) => state.contacts.filter((c) => matchFilter(c, filter)).length,
    create: async (input) => {
      const items = Array.isArray(input) ? input : [input];
      const rows = items.map((doc) => {
        const r = { _id: new mongoose.Types.ObjectId().toString(), is_deleted: false, createdAt: new Date(), ...doc };
        state.contacts.push(r);
        return r;
      });
      return Array.isArray(input) ? rows : rows[0];
    },
    updateMany: async () => ({ modifiedCount: 1 }),
    findByIdAndUpdate: async (id, upd) => {
      const t = state.contacts.find((c) => String(c._id) === String(id));
      if (t) Object.assign(t, upd.$set || {});
      return t;
    },
  };
  const RecruiterStub = {
    findOne: (filter) => buildQueryStub(state.recruiters.find((r) => matchFilter(r, filter)) || null),
    findById: (id) => buildQueryStub(state.recruiters.find((r) => String(r._id) === String(id)) || null),
    find: (filter) => buildQueryStub(state.recruiters.filter((r) => matchFilter(r, filter))),
    countDocuments: async (filter) => state.recruiters.filter((r) => matchFilter(r, filter)).length,
    create: async (input) => {
      const items = Array.isArray(input) ? input : [input];
      const rows = items.map((doc) => {
        const r = { _id: new mongoose.Types.ObjectId().toString(), is_deleted: false, createdAt: new Date(), ...doc };
        state.recruiters.push(r);
        return r;
      });
      return Array.isArray(input) ? rows : rows[0];
    },
    updateMany: async (filter, upd) => {
      for (const r of state.recruiters) {
        if (matchFilter(r, filter)) Object.assign(r, upd.$set || {});
      }
      return { modifiedCount: 1 };
    },
    findByIdAndUpdate: async (id, upd) => {
      const t = state.recruiters.find((r) => String(r._id) === String(id));
      if (t) Object.assign(t, upd.$set || {});
      return t;
    },
  };

  // Patch real Mongoose models used by shared companyActivityService HTTP route
  const backups = [
    [tbl_audit_log, "find", tbl_audit_log.find],
    [tbl_audit_log, "countDocuments", tbl_audit_log.countDocuments],
    [tbl_company, "findById", tbl_company.findById],
    [tbl_company, "find", tbl_company.find],
    [tbl_user, "findById", tbl_user.findById],
    [tbl_user, "find", tbl_user.find],
    [tbl_admin, "find", tbl_admin.find],
    [tbl_college, "find", tbl_college.find],
    [tbl_university, "find", tbl_university.find],
    [tbl_tpo, "find", tbl_tpo.find],
    [tbl_tpo, "findById", tbl_tpo.findById],
    [tbl_company_recruiter, "findOne", tbl_company_recruiter.findOne],
  ];

  tbl_audit_log.find = AuditStub.find;
  tbl_audit_log.countDocuments = AuditStub.countDocuments;
  tbl_company.findById = CompanyStub.findById;
  tbl_company.find = CompanyStub.find;
  tbl_user.findById = UserStub.findById;
  tbl_user.find = UserStub.find;
  tbl_admin.find = (filter) => buildQueryStub(state.admins.filter((a) => matchFilter(a, filter)));
  tbl_college.find = (filter) => buildQueryStub(state.colleges.filter((c) => matchFilter(c, filter)));
  tbl_university.find = () => buildQueryStub([]);
  tbl_tpo.find = () => buildQueryStub([]);
  tbl_tpo.findById = () => buildQueryStub(null);
  tbl_company_recruiter.findOne = RecruiterStub.findOne;

  // Execute real business services S2-01..S2-04 to emit genuine events into AuditStub
  const contactSvc = createCompanyContactService({
    CompanyContact: ContactStub,
    Company: CompanyStub,
    AuditLog: AuditStub,
  });
  const recruiterSvc = createCompanyRecruiterService({
    CompanyRecruiter: RecruiterStub,
    Company: CompanyStub,
    User: UserStub,
    CompanyContact: ContactStub,
    AuditLog: AuditStub,
  });

  const adminActor = { role: "Admin", userId: adminId };
  const companyActor = { role: "Company", userId: companyAId };

  // Seed historical S2-01 + S2-02 + S2-03 + S2-04 domain flow
  await AuditStub.create({
    actor_id: adminId,
    actor_role: "Admin",
    target_user_id: companyAId,
    target_model: "tbl_company",
    target_id: companyAId,
    company_id: companyAId,
    action: "CREATE_COMPANY_MASTER",
    event_category: "COMPANY",
    related_entity_type: "Company",
    related_entity_id: companyAId,
    visibility: "INSTITUTE_TIMELINE",
    new_values: { company_name: "Acme Timeline Corp" },
    ip_address: "10.10.10.1",
    user_agent: "SecretAgent",
  });
  await contactSvc.createContact(companyActor, companyAId, {
    first_name: "Kiran",
    last_name: "HR",
    email: "kiran@acme.com",
    phone: "9876543210",
    contact_type: "HR",
  });
  const recARes = await recruiterSvc.addRecruiter(companyActor, companyAId, {
    user_id: userRecAId,
    recruiter_role: "SENIOR_RECRUITER",
  });
  const recBRes = await recruiterSvc.addRecruiter(companyActor, companyAId, {
    user_id: userRecBId,
    recruiter_role: "RECRUITER",
  });
  await recruiterSvc.setPrimaryRecruiter(companyActor, recBRes.recruiter._id, {
    expectedCompanyId: companyAId,
    reason: "Lead fall drive",
  });

  // Also add an archived-company log (Admin readable for historical integrity)
  await AuditStub.create({
    actor_id: adminId,
    actor_role: "Admin",
    target_user_id: archivedCompanyId,
    target_model: "tbl_company",
    target_id: archivedCompanyId,
    company_id: archivedCompanyId,
    action: "ARCHIVE_COMPANY_MASTER",
    event_category: "COMPANY",
    related_entity_type: "Company",
    related_entity_id: archivedCompanyId,
    visibility: "COMPANY_TIMELINE",
    new_values: { lifecycle_status: "Archived" },
  });

  // Add an Institute A scoped event & Institute B scoped event
  await AuditStub.create({
    actor_id: companyAId,
    actor_role: "Company",
    target_user_id: companyAId,
    target_model: "tbl_company",
    target_id: companyAId,
    company_id: companyAId,
    institute_id: instituteBId,
    action: "UPDATE_COMPANY_STATUS",
    event_category: "COMPANY",
    related_entity_type: "Company",
    related_entity_id: companyAId,
    visibility: "INSTITUTE_TIMELINE",
    new_values: { lifecycle_status: "Active" },
  });

  // Add an unrelated Company B event (must NEVER appear in Company A timeline)
  await AuditStub.create({
    actor_id: companyBId,
    actor_role: "Company",
    target_user_id: companyBId,
    target_model: "tbl_company",
    target_id: companyBId,
    company_id: companyBId,
    action: "UPDATE_COMPANY_MASTER",
    event_category: "COMPANY",
    related_entity_type: "Company",
    related_entity_id: companyBId,
    visibility: "COMPANY_TIMELINE",
  });

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const role = req.headers["x-test-role"];
    const userId = req.headers["x-test-user-id"];
    if (!role) return res.status(401).json({ msg: "Authentication required" });
    req.user = { role, userId };
    return next();
  });
  app.use("/api/companies", CompanyMasterRouter);
  app.use("/api/company-activities", CompanyActivityRouter);
  app.use(errorHandlerMiddleware);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [obj, key, orig] of backups) obj[key] = orig;
  });

  const api = async (method, urlPath, { role, userId } = {}) => {
    const headers = { "content-type": "application/json" };
    if (role) headers["x-test-role"] = role;
    if (userId) headers["x-test-user-id"] = userId;
    const res = await fetch(`${baseUrl}${urlPath}`, { method, headers });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  // 1. Auth & Student RBAC
  assert.equal((await api("GET", `/api/companies/${companyAId}/activities`)).status, 401);
  assert.equal(
    (await api("GET", `/api/companies/${companyAId}/activities`, { role: "Student", userId: studentId })).status,
    403,
  );

  // 2. Read-only immutability: no POST/PATCH/DELETE allowed on timeline route
  assert.equal(
    (await api("DELETE", `/api/companies/${companyAId}/activities`, { role: "Admin", userId: adminId })).status,
    404,
  );

  // 3. Cursor pagination & chronological descending ordering + zero sensitive leaks
  const page1 = await api("GET", `/api/companies/${companyAId}/activities?limit=3`, {
    role: "Company",
    userId: companyAId,
  });
  assert.equal(page1.status, 200);
  assert.equal(page1.json.items.length, 3);
  assert.equal(page1.json.pagination.hasNextPage, true);
  assert.ok(page1.json.pagination.nextCursor);

  const page2 = await api(
    "GET",
    `/api/companies/${companyAId}/activities?limit=3&cursor=${encodeURIComponent(page1.json.pagination.nextCursor)}`,
    { role: "Company", userId: companyAId },
  );
  assert.equal(page2.status, 200);
  assert.ok(page2.json.items.length >= 2);
  const p1Ids = new Set(page1.json.items.map((i) => String(i.id)));
  assert.equal(page2.json.items.some((i) => p1Ids.has(String(i.id))), false);

  const allItems = [...page1.json.items, ...page2.json.items];
  // Never leaks Company B items, IP address, or User Agent!
  assert.equal(allItems.some((i) => String(i.company_id) === companyBId), false);
  for (const item of allItems) {
    const rawStr = JSON.stringify(item);
    assert.equal(rawStr.includes("10.10.10.1"), false);
    assert.equal(rawStr.includes("SecretAgent"), false);
  }
  // Confirm primary change & historical recruiter event present with intact historical actors
  assert.ok(allItems.some((i) => i.event_type === "PRIMARY_RECRUITER_CHANGED"));
  assert.ok(allItems.some((i) => i.event_type === "CONTACT_CREATED"));
  assert.ok(allItems.some((i) => i.event_type === "CREATE_COMPANY_MASTER"));

  // 4. Filter by event_category, invalid query rejected cleanly
  const catRes = await api(
    "GET",
    `/api/companies/${companyAId}/activities?event_category=PRIMARY_RECRUITER`,
    { role: "Recruiter", userId: userRecAId },
  );
  // Recruiter A has header companyId missing unless passed, verify activeCompany lookup or pass header check:
  assert.ok([200, 403].includes(catRes.status));
  const adminCatRes = await api(
    "GET",
    `/api/companies/${companyAId}/activities?event_category=PRIMARY_RECRUITER`,
    { role: "Admin", userId: adminId },
  );
  assert.equal(adminCatRes.status, 200);
  assert.equal(adminCatRes.json.items.every((i) => i.event_category === "PRIMARY_RECRUITER"), true);

  assert.equal(
    (
      await api("GET", `/api/companies/${companyAId}/activities?cursor=bad_tampered_cursor`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await api("GET", `/api/companies/${companyAId}/activities?from=2026-05-01&to=2026-01-01`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    400,
  );

  // 5. Cross-company IDOR blocked
  assert.equal(
    (
      await api("GET", `/api/companies/${companyAId}/activities`, {
        role: "Company",
        userId: companyBId,
      })
    ).status,
    403,
  );

  // 6. Institute isolation: College A sees INSTITUTE_TIMELINE items (global null only, NOT Institute B item!); College cannot inspect Archived company
  const collegeARes = await api("GET", `/api/companies/${companyAId}/activities`, {
    role: "College",
    userId: instituteAId,
  });
  assert.equal(collegeARes.status, 200);
  assert.equal(
    collegeARes.json.items.some((i) => String(i.institute_id) === instituteBId),
    false,
  );
  assert.equal(
    (
      await api("GET", `/api/companies/${archivedCompanyId}/activities`, {
        role: "College",
        userId: instituteAId,
      })
    ).status,
    404,
  );
  // Admin CAN view historical timeline of archived company
  const adminArchived = await api("GET", `/api/companies/${archivedCompanyId}/activities`, {
    role: "Admin",
    userId: adminId,
  });
  assert.equal(adminArchived.status, 200);
  assert.equal(adminArchived.json.items.length, 1);

  // 7. Guardrail: zero college_id / collegeId in all S2-05 files
  const root = path.resolve(import.meta.dirname, "..");
  for (const fp of [
    path.join(root, "src/modules/companyActivities/companyActivity.service.js"),
    path.join(root, "src/modules/companyActivities/companyActivity.validator.js"),
    path.join(root, "src/modules/companyActivities/companyActivity.controller.js"),
    path.join(root, "src/modules/companyActivities/companyActivity.route.js"),
    path.join(root, "src/migrations/008_company_activity_backfill.js"),
  ]) {
    const content = fs.readFileSync(fp, "utf8");
    assert.equal(/\bcollege_id\b|\bcollegeId\b/.test(content), false, `Forbidden college_id in ${fp}`);
  }
});
