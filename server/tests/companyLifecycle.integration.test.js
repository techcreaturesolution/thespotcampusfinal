import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import express from "express";
import "express-async-errors";
import mongoose from "mongoose";
import { createCompanyMasterService } from "../src/modules/company/company.master.service.js";
import { processDueNotificationsBatch } from "../src/modules/companyReminders/reminderNotification.worker.js";
import { up as runMig010, down as rollback010 } from "../src/migrations/010_company_lifecycle_canonicalization.js";
import { authorizePermissions } from "../src/middleware/authMiddleware.js";
import {
  validateCompanyIdParam,
  validateLifecycleHistoryQuery,
  validateLifecycleTransitionBody,
} from "../src/modules/company/company.master.validator.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import {
  COMPANY_ERROR_CODES,
  COMPANY_LIFECYCLE_ACTIONS,
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_STATUS,
  REMINDER_DELIVERY_STATUS,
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
    toArray: async () => apply(),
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
      if (Object.prototype.hasOwnProperty.call(v, "$exists")) {
        const exists = dv !== undefined;
        if (exists !== v.$exists) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$ne")) {
        if (String(dv) === String(v.$ne) || dv === v.$ne) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$in")) {
        if (!v.$in.map(String).includes(String(dv))) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$lt")) {
        if (dv === null || dv === undefined || new Date(dv).getTime() >= new Date(v.$lt).getTime()) return false;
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
    findById(id) {
      const found = store.find((d) => String(d._id) === String(id)) || null;
      return {
        select() { return { lean: async () => found, then: (r, j) => Promise.resolve(found).then(r, j) }; },
        lean: async () => found,
        then: (r, j) => Promise.resolve(found).then(r, j),
      };
    },
    findOne(filter = {}) {
      const found = store.find((d) => matchesFilter(d, filter)) || null;
      return { lean: async () => found, then: (r, j) => Promise.resolve(found).then(r, j) };
    },
    countDocuments: async (filter = {}) => store.filter((d) => matchesFilter(d, filter)).length,
    create: async (payload) => {
      const doc = { _id: new mongoose.Types.ObjectId(), createdAt: new Date(), updatedAt: new Date(), ...payload };
      store.push(doc);
      return doc;
    },
    updateOne: async (filter = {}, update = {}) => {
      const match = store.find((d) => matchesFilter(d, filter));
      if (!match) return { modifiedCount: 0 };
      Object.assign(match, update.$set || {}, { updatedAt: new Date() });
      return { modifiedCount: 1 };
    },
    findOneAndUpdate: async (filter = {}, update = {}) => {
      const match = store.find((d) => matchesFilter(d, filter));
      if (!match) return null;
      if (update.$set) Object.assign(match, update.$set);
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          match[k] = Number(match[k] || 1) + Number(delta);
        }
      }
      match.updatedAt = new Date();
      return { ...match };
    },
    updateMany: async (filter = {}, update = {}) => {
      let modified = 0;
      for (const item of store) {
        if (matchesFilter(item, filter)) {
          Object.assign(item, update.$set || {}, { updatedAt: new Date() });
          modified += 1;
        }
      }
      return { modifiedCount: modified };
    },
  };
};

const setupHarness = () => {
  const companyAId = new mongoose.Types.ObjectId();
  const companyRejectedId = new mongoose.Types.ObjectId();
  const instAId = new mongoose.Types.ObjectId();
  const instBId = new mongoose.Types.ObjectId();
  const adminId = new mongoose.Types.ObjectId();
  const recUserId = new mongoose.Types.ObjectId();

  const Company = createCollectionStub([
    {
      _id: companyAId,
      company_name: "Acme Robotics",
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      company_status: STATUS.ACTIVE,
      lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
      lifecycle_version: 1,
      institute_id: instAId,
      institute_ids: [instAId],
      is_deleted: false,
    },
    {
      _id: companyRejectedId,
      company_name: "Rejected Corp",
      company_verified: COMPANY_VERIFICATION_STATUS.REJECTED,
      company_status: STATUS.DEACTIVE,
      lifecycle_status: COMPANY_MASTER_STATUS.INACTIVE,
      lifecycle_version: 1,
      institute_id: instBId,
      is_deleted: false,
    },
  ]);

  const CompanyContact = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_id: companyAId, first_name: "Asha", status: "Active", is_deleted: false },
  ]);
  const CompanyRecruiter = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_id: companyAId, user_id: recUserId, status: RECRUITER_STATUS.ACTIVE, is_primary: true, is_deleted: false },
  ]);
  const CompanyHiringHistory = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_id: companyAId, role_title_snapshot: "SDE", hiring_year: 2025, is_archived: false },
  ]);
  const CompanyReminder = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_id: companyAId, title: "Follow up", status: REMINDER_STATUS.PENDING, due_at: new Date("2026-08-01T10:00:00Z"), timezone: "UTC", schedule_version: 1, is_deleted: false },
  ]);
  const ReminderNotification = createCollectionStub([
    {
      _id: new mongoose.Types.ObjectId(),
      reminder_id: CompanyReminder.store[0]._id,
      company_id: companyAId,
      recipient_user_id: recUserId,
      channel: "EMAIL",
      schedule_version: 1,
      status: REMINDER_DELIVERY_STATUS.SCHEDULED,
      next_retry_at: new Date("2026-07-01T09:00:00Z"),
    },
  ]);
  const Job = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), job_company_id: companyAId, job_title: "Backend Role", job_status: STATUS.ACTIVE },
  ]);
  const AuditLog = createCollectionStub([]);

  const service = createCompanyMasterService({
    Company,
    CompanyContact,
    CompanyRecruiter,
    CompanyReminder,
    ReminderNotification,
    CompanyHiringHistory,
    Job,
    AuditLog,
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const hdr = req.headers["x-test-user"];
    if (hdr) req.user = JSON.parse(String(hdr));
    next();
  });

  const execTransition = (action) => async (req, res) => {
    const out = await service.transitionCompanyLifecycle(
      req.user,
      req.params.id,
      {
        action,
        reason: req.body?.reason || "",
        idempotency_key: req.body?.idempotency_key || req.get("idempotency-key") || "",
        expected_version: req.body?.expected_version ?? null,
      },
      { rawBody: req.body },
    );
    res.json(out);
  };

  app.get("/api/companies/:id/lifecycle", authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"), validateCompanyIdParam, async (req, res) => {
    res.json(await service.getCompanyLifecycleState(req.user, req.params.id));
  });
  app.get("/api/companies/:id/lifecycle/history", authorizePermissions("Admin", "Company", "Recruiter", "College", "TPO", "University"), validateCompanyIdParam, validateLifecycleHistoryQuery, async (req, res) => {
    res.json(await service.getCompanyLifecycleHistory(req.user, req.params.id, req.query));
  });
  app.post("/api/companies/:id/lifecycle/activate", authorizePermissions("Admin", "Company"), validateCompanyIdParam, validateLifecycleTransitionBody, execTransition(COMPANY_LIFECYCLE_ACTIONS.ACTIVATE));
  app.post("/api/companies/:id/lifecycle/deactivate", authorizePermissions("Admin", "Company"), validateCompanyIdParam, validateLifecycleTransitionBody, execTransition(COMPANY_LIFECYCLE_ACTIONS.DEACTIVATE));
  app.post("/api/companies/:id/lifecycle/suspend", authorizePermissions("Admin"), validateCompanyIdParam, validateLifecycleTransitionBody, execTransition(COMPANY_LIFECYCLE_ACTIONS.SUSPEND));
  app.post("/api/companies/:id/lifecycle/archive", authorizePermissions("Admin"), validateCompanyIdParam, validateLifecycleTransitionBody, execTransition(COMPANY_LIFECYCLE_ACTIONS.ARCHIVE));
  app.post("/api/companies/:id/lifecycle/restore", authorizePermissions("Admin"), validateCompanyIdParam, validateLifecycleTransitionBody, execTransition(COMPANY_LIFECYCLE_ACTIONS.RESTORE));
  app.use(errorHandlerMiddleware);

  const request = (method, urlPath, user, body = null) =>
    new Promise((resolve, reject) => {
      const server = http.createServer(app);
      server.listen(0, () => {
        const { port } = server.address();
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port,
            path: urlPath,
            method,
            headers: {
              "Content-Type": "application/json",
              ...(user ? { "x-test-user": JSON.stringify(user) } : {}),
            },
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
        if (body !== null) req.write(JSON.stringify(body));
        req.end();
      });
    });

  return {
    ids: {
      companyAId: String(companyAId),
      companyRejectedId: String(companyRejectedId),
      instAId: String(instAId),
      instBId: String(instBId),
      adminId: String(adminId),
      recUserId: String(recUserId),
    },
    stores: { Company, CompanyContact, CompanyRecruiter, CompanyReminder, ReminderNotification, CompanyHiringHistory, Job, AuditLog },
    request,
    service,
  };
};

test("S2-08 E2E Lifecycle transitions, RBAC, IDOR, institute isolation, concurrency, idempotency & downstream safeguards", async () => {
  const h = setupHarness();
  const admin = { userId: h.ids.adminId, role: "Admin" };
  const compA = { userId: h.ids.companyAId, role: "Company" };
  const compOther = { userId: String(new mongoose.Types.ObjectId()), role: "Company" };
  const collegeA = { userId: h.ids.instAId, role: "College" };
  const collegeB = { userId: h.ids.instBId, role: "College" };
  const student = { userId: String(new mongoose.Types.ObjectId()), role: "Student" };

  // 1. State inspection + Institute isolation
  const stuGet = await h.request("GET", `/api/companies/${h.ids.companyAId}/lifecycle`, student);
  assert.equal(stuGet.status, 403);

  const colBGet = await h.request("GET", `/api/companies/${h.ids.companyAId}/lifecycle`, collegeB);
  assert.equal(colBGet.status, 403);

  const colAGet = await h.request("GET", `/api/companies/${h.ids.companyAId}/lifecycle`, collegeA);
  assert.equal(colAGet.status, 200);
  assert.equal(colAGet.data.lifecycle.lifecycle_status, "Active");
  assert.equal(colAGet.data.downstream_impact.contacts_count, 1);
  assert.equal(colAGet.data.downstream_impact.hiring_history_count, 1);

  // 2. Mass assignment / deprecated keys blocked
  const massRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/deactivate`, admin, {
    reason: "Pausing cycle",
    lifecycle_version: 99,
  });
  assert.equal(massRes.status, 400);

  // 3. Idempotent deactivation with idempotency_key -> only 1 transition logged
  const deact1 = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/deactivate`, compA, {
    reason: "Seasonal hiring paused",
    idempotency_key: "deact-key-1",
  });
  assert.equal(deact1.status, 200);
  assert.equal(deact1.data.changed, true);
  assert.equal(deact1.data.company.lifecycle_status, "Inactive");

  const deactRetry = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/deactivate`, compA, {
    reason: "Seasonal hiring paused",
    idempotency_key: "deact-key-1",
  });
  assert.equal(deactRetry.status, 200);
  assert.equal(deactRetry.data.changed, false);
  assert.equal(deactRetry.data.idempotent, true);
  assert.equal(h.stores.AuditLog.store.length, 1);

  // 4. Stale expected_version concurrency conflict -> 409 CONCURRENT_LIFECYCLE_MODIFICATION
  const staleAct = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/activate`, compA, {
    expected_version: 1, // currently at v2
  });
  assert.equal(staleAct.status, 409);
  assert.equal(staleAct.data.code, COMPANY_ERROR_CODES.CONCURRENT_LIFECYCLE_MODIFICATION);

  // 5. Rejected company cannot be activated
  const rejAct = await h.request("POST", `/api/companies/${h.ids.companyRejectedId}/lifecycle/activate`, admin, {
    reason: "Trying rejected company",
  });
  assert.equal(rejAct.status, 400);
  assert.equal(rejAct.data.code, COMPANY_ERROR_CODES.COMPANY_REJECTED_CANNOT_ACTIVATE);

  // 6. Suspend requires mandatory reason & Admin only; suspended Company owner cannot self-activate (403)
  const badSuspend = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/suspend`, admin, {
    reason: "no",
  });
  assert.equal(badSuspend.status, 400);
  assert.equal(badSuspend.data.code, COMPANY_ERROR_CODES.LIFECYCLE_REASON_REQUIRED);

  const compSuspend = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/suspend`, compA, {
    reason: "Unauthorized self-suspend attempt",
  });
  assert.equal(compSuspend.status, 403);

  const suspRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/suspend`, admin, {
    reason: "Compliance audit pending",
  });
  assert.equal(suspRes.status, 200);
  assert.equal(suspRes.data.company.lifecycle_status, "Suspended");

  const selfUnsuspend = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/activate`, compA, {});
  assert.equal(selfUnsuspend.status, 403);

  // Worker pauses notifications when Company is Suspended (not deleted or failed)
  await processDueNotificationsBatch({
    deps: {
      ReminderNotification: h.stores.ReminderNotification,
      CompanyReminder: h.stores.CompanyReminder,
      Company: h.stores.Company,
      nowFn: () => new Date("2026-07-01T10:00:00Z"),
    },
  });
  assert.equal(h.stores.ReminderNotification.store[0].status, REMINDER_DELIVERY_STATUS.SCHEDULED);

  // 7. Archive preserves Contacts, Recruiters, Primary Attribution, Hiring History, and cancels pending Reminders + closes open Jobs
  const archRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/archive`, admin, {
    reason: "Company closed campus hiring operations",
  });
  assert.equal(archRes.status, 200);
  assert.equal(archRes.data.company.lifecycle_status, "Archived");
  assert.equal(archRes.data.company.is_deleted, true);
  assert.equal(h.stores.CompanyContact.store.length, 1);
  assert.equal(h.stores.CompanyRecruiter.store.length, 1);
  assert.equal(h.stores.CompanyHiringHistory.store.length, 1);
  assert.equal(h.stores.CompanyReminder.store[0].status, REMINDER_STATUS.CANCELLED);
  assert.equal(h.stores.Job.store[0].job_status, STATUS.DEACTIVE);

  // Archived company cannot be activated directly (must be Restored to Inactive first)
  const actArchived = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/activate`, admin, {});
  assert.equal(actArchived.status, 400);

  // 8. Admin Restore (Archived -> Inactive), IDOR cross-company rejected, History immutable & chronological
  const idorRestore = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/restore`, compOther, {
    reason: "Attempted hijack",
  });
  assert.equal(idorRestore.status, 403);

  const restoreRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/lifecycle/restore`, admin, {
    reason: "Employer requested reactivation review",
  });
  assert.equal(restoreRes.status, 200);
  assert.equal(restoreRes.data.company.lifecycle_status, "Inactive");
  assert.equal(restoreRes.data.company.is_deleted, false);

  const histRes = await h.request("GET", `/api/companies/${h.ids.companyAId}/lifecycle/history`, admin);
  assert.equal(histRes.status, 200);
  assert.equal(histRes.data.items.length, 4);
});

test("S2-08 migration 010 canonicalizes legacy company_status & is_deleted flags idempotently", async () => {
  const companies = createCollectionStub([
    { _id: new mongoose.Types.ObjectId(), company_name: "Old Inactive", company_status: "0", is_deleted: false },
    { _id: new mongoose.Types.ObjectId(), company_name: "Contradictory Deleted", company_status: "1", lifecycle_status: "Active", is_deleted: true },
  ]);
  const dbStub = { collection: () => companies };

  const dry = await runMig010(dbStub, { dryRun: true });
  assert.equal(dry.wouldUpdate, 2);

  const run1 = await runMig010(dbStub, { dryRun: false });
  assert.equal(run1.updated, 2);
  assert.equal(companies.store[0].lifecycle_status, COMPANY_MASTER_STATUS.INACTIVE);
  assert.equal(companies.store[1].lifecycle_status, COMPANY_MASTER_STATUS.ARCHIVED);
  assert.equal(companies.store[0].lifecycle_version, 1);

  const run2 = await runMig010(dbStub, { dryRun: false });
  assert.equal(run2.updated, 0);

  const downRes = await rollback010();
  assert.match(downRes.note, /retained/);
});

test("S2-08 security scan confirms zero deprecated college_id keys across modified company lifecycle files", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const files = [
    "src/modules/company/company.model.js",
    "src/modules/company/company.master.service.js",
    "src/modules/company/company.master.validator.js",
    "src/modules/company/company.master.controller.js",
    "src/modules/company/company.master.route.js",
    "src/migrations/010_company_lifecycle_canonicalization.js",
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(/\bcollege_?id\b/i.test(src), false, `Found deprecated key in ${rel}`);
  }
});
