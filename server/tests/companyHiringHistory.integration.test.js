import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import express from "express";
import "express-async-errors";
import mongoose from "mongoose";
import { createCompanyHiringHistoryService } from "../src/modules/companyHiringHistory/companyHiringHistory.service.js";
import { createCompanyReminderService } from "../src/modules/companyReminders/companyReminder.service.js";
import {
  up as runBackfill009,
  down as rollback009,
} from "../src/migrations/009_company_hiring_history_backfill.js";
import { authorizePermissions } from "../src/middleware/authMiddleware.js";
import {
  validateCorrectHiringHistoryBody,
  validateFinalizeJobHiringBody,
  validateHiringHistoryCompanyIdParam,
  validateHiringHistoryIdParam,
  validateHiringHistoryListQuery,
  validateHiringJobIdParam,
  validateRecordHiringHistoryBody,
} from "../src/modules/companyHiringHistory/companyHiringHistory.validator.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_STATUS,
  STATUS,
} from "../src/utils/constants.js";

const buildQueryStub = (rows) => {
  let sortSpec = null;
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
    if (limitN > 0) data = data.slice(0, limitN);
    return data;
  };
  const q = {
    select() { return q; },
    sort(s) { sortSpec = s; return q; },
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
      if (Object.prototype.hasOwnProperty.call(v, "$ne")) {
        if (String(dv) === String(v.$ne) || dv === v.$ne) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$in")) {
        if (!v.$in.map(String).includes(String(dv))) return false;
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
    if (v instanceof RegExp) {
      if (!v.test(String(dv || ""))) return false;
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

const createCollectionStub = (initialRows = [], { enforceUniqueEventKey = false } = {}) => {
  const store = [...initialRows];
  return {
    store,
    find(filter = {}) {
      return buildQueryStub(store.filter((d) => matchesFilter(d, filter)));
    },
    findById(id) {
      const found = store.find((d) => String(d._id) === String(id)) || null;
      return { lean: async () => found, then: (r, j) => Promise.resolve(found).then(r, j) };
    },
    findOne(filter = {}) {
      const found = store.find((d) => matchesFilter(d, filter)) || null;
      return { lean: async () => found, then: (r, j) => Promise.resolve(found).then(r, j) };
    },
    countDocuments: async (filter = {}) => store.filter((d) => matchesFilter(d, filter)).length,
    insertOne: async (payload) => {
      const doc = { _id: new mongoose.Types.ObjectId(), ...payload };
      store.push(doc);
      return { insertedId: doc._id };
    },
    create: async (payload) => {
      if (
        enforceUniqueEventKey &&
        store.some(
          (d) =>
            String(d.company_id) === String(payload.company_id) &&
            String(d.institute_id || "") === String(payload.institute_id || "") &&
            d.source_event_key === payload.source_event_key,
        )
      ) {
        const err = new Error("E11000 duplicate hiring history event");
        err.code = 11000;
        throw err;
      }
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
        correction_history: [],
        ...payload,
      };
      store.push(doc);
      return doc;
    },
    findOneAndUpdate: async (filter = {}, update = {}, options = {}) => {
      if (enforceUniqueEventKey && options?.allowControlledCorrection !== true) {
        const err = new Error("Hiring history records are immutable");
        err.code = "IMMUTABLE_HIRING_HISTORY";
        err.statusCode = 403;
        throw err;
      }
      const matching = store.filter((d) => matchesFilter(d, filter));
      const idx = matching.length ? store.indexOf(matching[0]) : -1;
      if (idx === -1) return null;
      const target = { ...store[idx] };
      if (update.$set) Object.assign(target, update.$set);
      if (update.$push) {
        for (const [k, item] of Object.entries(update.$push)) {
          target[k] = [...(target[k] || []), item];
        }
      }
      target.updatedAt = new Date();
      store[idx] = target;
      return target;
    },
    updateMany: async () => {
      throw new Error("IMMUTABLE_HIRING_HISTORY");
    },
  };
};

const setupHarness = () => {
  const companyAId = new mongoose.Types.ObjectId();
  const companyBId = new mongoose.Types.ObjectId();
  const instAId = new mongoose.Types.ObjectId();
  const instBId = new mongoose.Types.ObjectId();
  const adminUserId = new mongoose.Types.ObjectId();
  const recA1UserId = new mongoose.Types.ObjectId();
  const recA2UserId = new mongoose.Types.ObjectId();
  const viewerUserId = new mongoose.Types.ObjectId();
  const recA1Id = new mongoose.Types.ObjectId();
  const recA2Id = new mongoose.Types.ObjectId();
  const contactA1Id = new mongoose.Types.ObjectId();
  const jobClosedId = new mongoose.Types.ObjectId();
  const jobOpenId = new mongoose.Types.ObjectId();
  const student1Id = new mongoose.Types.ObjectId();
  const student2Id = new mongoose.Types.ObjectId();

  const Company = createCollectionStub([
    {
      _id: companyAId,
      company_name: "Acme Robotics Original",
      company_type: "Private",
      institute_id: instAId,
      lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      is_deleted: false,
    },
    {
      _id: companyBId,
      company_name: "Beta Cloud",
      company_type: "Startup",
      institute_id: instBId,
      lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      is_deleted: false,
    },
  ]);

  const User = createCollectionStub([
    { _id: recA1UserId, full_name: "Recruiter One (Historical)", email: "rec1@acme.test", is_active: true, status: "Active", role: "Recruiter" },
    { _id: recA2UserId, full_name: "Recruiter Two (New Primary)", email: "rec2@acme.test", is_active: true, status: "Active", role: "Recruiter" },
    { _id: viewerUserId, full_name: "Viewer User", email: "viewer@acme.test", is_active: true, status: "Active", role: "Recruiter" },
  ]);

  const CompanyRecruiter = createCollectionStub([
    {
      _id: recA1Id,
      company_id: companyAId,
      user_id: recA1UserId,
      institute_id: instAId,
      recruiter_role: "COMPANY_ADMIN",
      permissions: RECRUITER_ROLE_DEFAULT_PERMISSIONS.COMPANY_ADMIN,
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: true,
      is_deleted: false,
    },
    {
      _id: recA2Id,
      company_id: companyAId,
      user_id: recA2UserId,
      institute_id: instAId,
      recruiter_role: "RECRUITER",
      permissions: RECRUITER_ROLE_DEFAULT_PERMISSIONS.RECRUITER,
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: false,
      is_deleted: false,
    },
    {
      _id: new mongoose.Types.ObjectId(),
      company_id: companyAId,
      user_id: viewerUserId,
      institute_id: instAId,
      recruiter_role: "VIEWER",
      permissions: RECRUITER_ROLE_DEFAULT_PERMISSIONS.VIEWER,
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: false,
      is_deleted: false,
    },
  ]);

  const CompanyContact = createCollectionStub([
    {
      _id: contactA1Id,
      company_id: companyAId,
      first_name: "Asha",
      last_name: "Verma",
      designation: "Campus Lead",
      is_primary: true,
      is_deleted: false,
    },
  ]);

  const Job = createCollectionStub([
    {
      _id: jobClosedId,
      job_company_id: companyAId,
      created_by_user_id: recA1UserId,
      job_title: "Backend Engineer",
      job_type: "Full-Time",
      job_work_mode: "Hybrid",
      job_location: { city: "Bengaluru", country: "India" },
      job_noofposition: "2",
      job_status: STATUS.DEACTIVE,
      createdAt: new Date("2025-11-01T00:00:00.000Z"),
      updatedAt: new Date("2025-12-10T00:00:00.000Z"),
    },
    {
      _id: jobOpenId,
      job_company_id: companyAId,
      created_by_user_id: recA2UserId,
      job_title: "ML Intern (Live)",
      job_type: "Internship",
      job_work_mode: "Remote",
      job_noofposition: "5",
      job_status: STATUS.ACTIVE,
      createdAt: new Date("2026-06-01T00:00:00.000Z"),
    },
  ]);

  const Application = createCollectionStub([
    {
      _id: new mongoose.Types.ObjectId(),
      job_id: jobClosedId,
      student_id: student1Id,
      student_email: "secret-pii-student1@college.test",
      application_status: STATUS.ACTIVE,
      current_round: 2,
      round_status: "all_cleared",
      final_result: "selected",
      student_decision: STATUS.ACTIVE,
    },
    {
      _id: new mongoose.Types.ObjectId(),
      job_id: jobClosedId,
      student_id: student2Id,
      student_email: "secret-pii-student2@college.test",
      application_status: STATUS.ACTIVE,
      current_round: 1,
      round_status: "eliminated",
      final_result: "rejected",
    },
  ]);

  const CandidateRound = createCollectionStub([{ _id: new mongoose.Types.ObjectId(), job_id: jobClosedId, student_id: student1Id }]);
  const Interview = createCollectionStub([]);
  const CompanyHiringHistory = createCollectionStub([], { enforceUniqueEventKey: true });
  const CompanyReminder = createCollectionStub([]);
  const ReminderNotification = createCollectionStub([]);
  const AuditLog = createCollectionStub([]);

  const historyService = createCompanyHiringHistoryService({
    CompanyHiringHistory,
    Company,
    Job,
    Application,
    CandidateRound,
    Interview,
    CompanyRecruiter,
    CompanyContact,
    User,
    AuditLog,
    nowFn: () => new Date("2026-07-01T10:00:00.000Z"),
  });

  const reminderService = createCompanyReminderService({
    CompanyReminder,
    ReminderNotification,
    Company,
    CompanyContact,
    CompanyRecruiter,
    User,
    CompanyHiringHistory,
    AuditLog,
    nowFn: () => new Date("2026-07-01T10:00:00.000Z"),
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const hdr = req.headers["x-test-user"];
    if (hdr) req.user = JSON.parse(String(hdr));
    next();
  });

  const roles = ["Admin", "Company", "Recruiter", "College", "TPO", "University"];
  app.get("/api/companies/:companyId/hiring-history/summary", authorizePermissions(...roles), validateHiringHistoryCompanyIdParam, async (req, res) => {
    res.json(await historyService.getCompanyHiringSummary(req.user, req.params.companyId));
  });
  app.post("/api/companies/:companyId/hiring-history/finalize-job/:jobId", authorizePermissions(...roles), validateHiringHistoryCompanyIdParam, validateHiringJobIdParam, validateFinalizeJobHiringBody, async (req, res) => {
    res.status(201).json({ history: await historyService.finalizeFromJob(req.user, req.params.companyId, req.params.jobId, req.body) });
  });
  app.get("/api/companies/:companyId/hiring-history", authorizePermissions(...roles), validateHiringHistoryCompanyIdParam, validateHiringHistoryListQuery, async (req, res) => {
    res.json(await historyService.listCompanyHiringHistory(req.user, req.params.companyId, req.query));
  });
  app.post("/api/companies/:companyId/hiring-history", authorizePermissions(...roles), validateHiringHistoryCompanyIdParam, validateRecordHiringHistoryBody, async (req, res) => {
    res.status(201).json({ history: await historyService.recordHiringHistory(req.user, req.params.companyId, req.body) });
  });
  app.get("/api/hiring-history/:historyId", authorizePermissions(...roles), validateHiringHistoryIdParam, async (req, res) => {
    res.json({ history: await historyService.getHiringHistoryDetail(req.user, req.params.historyId) });
  });
  app.patch("/api/hiring-history/:historyId/correct", authorizePermissions(...roles), validateHiringHistoryIdParam, validateCorrectHiringHistoryBody, async (req, res) => {
    res.json({ history: await historyService.correctHiringHistory(req.user, req.params.historyId, req.body) });
  });
  app.post("/api/companies/:companyId/reminders", authorizePermissions(...roles), async (req, res) => {
    res.status(201).json({ reminder: await reminderService.createReminder(req.user, req.params.companyId, req.body) });
  });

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
      companyBId: String(companyBId),
      instAId: String(instAId),
      instBId: String(instBId),
      adminUserId: String(adminUserId),
      recA1UserId: String(recA1UserId),
      recA2UserId: String(recA2UserId),
      viewerUserId: String(viewerUserId),
      recA1Id: String(recA1Id),
      recA2Id: String(recA2Id),
      contactA1Id: String(contactA1Id),
      jobClosedId: String(jobClosedId),
      jobOpenId: String(jobOpenId),
    },
    stores: { Company, User, CompanyRecruiter, CompanyContact, Job, Application, CandidateRound, Interview, CompanyHiringHistory, CompanyReminder, AuditLog },
    request,
  };
};

test("S2-07 E2E Hiring History derivation, snapshot immutability across S2-01/S2-02/S2-04 mutations, RBAC/IDOR, and PII isolation", async () => {
  const h = setupHarness();
  const recAdmin = { userId: h.ids.recA1UserId, role: "Recruiter", companyId: h.ids.companyAId };
  const recNormal = { userId: h.ids.recA2UserId, role: "Recruiter", companyId: h.ids.companyAId };
  const viewer = { userId: h.ids.viewerUserId, role: "Recruiter", companyId: h.ids.companyAId };
  const compB = { userId: h.ids.companyBId, role: "Company" };
  const collegeA = { userId: h.ids.instAId, role: "College" };
  const collegeB = { userId: h.ids.instBId, role: "College" };
  const admin = { userId: h.ids.adminUserId, role: "Admin" };

  // 1. Live active job cannot be recorded as completed hiring history unless close_job=true
  const openConflict = await h.request(
    "POST",
    `/api/companies/${h.ids.companyAId}/hiring-history/finalize-job/${h.ids.jobOpenId}`,
    recAdmin,
    { hiring_date: "2026-06-15T00:00:00.000Z" },
  );
  assert.equal(openConflict.status, 409);

  // 2. VIEWER blocked from finalizing
  const viewerRes = await h.request(
    "POST",
    `/api/companies/${h.ids.companyAId}/hiring-history/finalize-job/${h.ids.jobClosedId}`,
    viewer,
    {},
  );
  assert.equal(viewerRes.status, 403);

  // 3. Finalize from authoritative closed job -> snapshots company, role, Recruiter One, Asha Verma, and funnel metrics without candidate PII
  const finRes = await h.request(
    "POST",
    `/api/companies/${h.ids.companyAId}/hiring-history/finalize-job/${h.ids.jobClosedId}`,
    recAdmin,
    { hiring_date: "2025-12-15T00:00:00.000Z", hiring_cycle: "Fall 2025" },
  );
  assert.equal(finRes.status, 201);
  const hist = finRes.data.history;
  assert.equal(hist.role_snapshot.role_title, "Backend Engineer");
  assert.equal(hist.historical_recruiter.name, "Recruiter One (Historical)");
  assert.equal(hist.historical_contact.name, "Asha Verma");
  assert.equal(hist.metrics.applications_count, 2);
  assert.equal(hist.metrics.selected_count, 1);
  assert.equal(hist.metrics.joined_count, 1);
  assert.equal(JSON.stringify(hist).includes("secret-pii-student"), false);

  // 4. Duplicate finalization for same job blocked (409 DUPLICATE_HIRING_HISTORY)
  const dupRes = await h.request(
    "POST",
    `/api/companies/${h.ids.companyAId}/hiring-history/finalize-job/${h.ids.jobClosedId}`,
    recAdmin,
    { hiring_date: "2025-12-15T00:00:00.000Z" },
  );
  assert.equal(dupRes.status, 409);

  // 5. HISTORICAL INTEGRITY: Mutate current company name, change S2-04 primary recruiter to Recruiter Two,
  // deactivate Asha Verma contact, and edit job title -> existing Hiring History MUST remain unchanged!
  h.stores.Company.store[0].company_name = "Acme Renamed 2026";
  h.stores.CompanyRecruiter.store[0].is_primary = false;
  h.stores.CompanyRecruiter.store[1].is_primary = true;
  h.stores.CompanyContact.store[0].is_deleted = true;
  h.stores.Job.store[0].job_title = "Renamed Job Title";

  const detailAfterMutations = await h.request("GET", `/api/hiring-history/${hist.id}`, recNormal);
  assert.equal(detailAfterMutations.status, 200);
  assert.equal(detailAfterMutations.data.history.company_snapshot.company_name, "Acme Robotics Original");
  assert.equal(detailAfterMutations.data.history.role_snapshot.role_title, "Backend Engineer");
  assert.equal(detailAfterMutations.data.history.historical_recruiter.name, "Recruiter One (Historical)");
  assert.equal(detailAfterMutations.data.history.historical_contact.name, "Asha Verma");

  // 6. Immutability & Correction RBAC: ordinary RECRUITER cannot correct history; Admin can correct with mandatory reason
  const ordCorrect = await h.request("PATCH", `/api/hiring-history/${hist.id}/correct`, recNormal, {
    joined_count: 1,
    reason: "Attempting unauthorized edit",
  });
  assert.equal(ordCorrect.status, 403);

  const badJoinedCorrect = await h.request("PATCH", `/api/hiring-history/${hist.id}/correct`, admin, {
    selected_count: 1,
    offered_count: 1,
    joined_count: 5,
    reason: "Invalid impossible count",
  });
  assert.equal(badJoinedCorrect.status, 400);

  const validCorrect = await h.request("PATCH", `/api/hiring-history/${hist.id}/correct`, admin, {
    outcome: "PARTIALLY_FULFILLED",
    joined_count: 1,
    reason: "Confirmed 1 of 2 positions joined by onboarding deadline",
  });
  assert.equal(validCorrect.status, 200);
  assert.equal(validCorrect.data.history.revision, 2);
  assert.equal(validCorrect.data.history.correction_history.length, 1);

  // 7. IDOR & Cross-Institute & Mass Assignment blocks
  const compBRead = await h.request("GET", `/api/companies/${h.ids.companyAId}/hiring-history`, compB);
  assert.equal(compBRead.status, 403);

  const colARead = await h.request("GET", `/api/companies/${h.ids.companyAId}/hiring-history`, collegeA);
  assert.equal(colARead.status, 200);
  assert.equal(colARead.data.items.length, 1);

  const colBRead = await h.request("GET", `/api/companies/${h.ids.companyAId}/hiring-history`, collegeB);
  assert.equal(colBRead.status, 403);

  const massAssign = await h.request("POST", `/api/companies/${h.ids.companyAId}/hiring-history`, recAdmin, {
    role_title: "SRE",
    institute_id: h.ids.instBId,
  });
  assert.equal(massAssign.status, 400);

  // 8. Summary endpoint cleanly separates Historical Snapshot vs Live Open Hiring
  const summaryRes = await h.request("GET", `/api/companies/${h.ids.companyAId}/hiring-history/summary`, recAdmin);
  assert.equal(summaryRes.status, 200);
  assert.equal(summaryRes.data.historical_summary.metrics_source, "HISTORICAL_SNAPSHOT");
  assert.equal(summaryRes.data.historical_summary.total_cycles, 1);
  assert.equal(summaryRes.data.current_open_hiring.metrics_source, "LIVE_CURRENT_OPENINGS");
  assert.equal(summaryRes.data.current_open_hiring.open_jobs_count, 1);

  // 9. S2-06 Follow-up Reminder linked to S2-07 Hiring History
  const remRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, recAdmin, {
    title: "Annual alumni check-in",
    target_entity_type: "HIRING_HISTORY",
    target_entity_id: hist.id,
    due_at: "2026-08-01T10:00:00.000Z",
    timezone: "Asia/Kolkata",
  });
  assert.equal(remRes.status, 201);
  assert.equal(remRes.data.reminder.target_entity_type, "HIRING_HISTORY");

  // 10. S2-05 Activity Timeline events verified
  const actions = h.stores.AuditLog.store.map((a) => a.action);
  assert.deepEqual(actions, ["HIRING_HISTORY_FINALIZED", "HIRING_HISTORY_CORRECTED", "REMINDER_CREATED"]);
});

test("S2-07 migration 009 backfills closed jobs idempotently and supports dryRun and safe down", async () => {
  const h = setupHarness();
  const colMap = {
    tbl_jobposts: h.stores.Job,
    tbl_companies: h.stores.Company,
    tbl_applications: h.stores.Application,
    tbl_candidate_rounds: h.stores.CandidateRound,
    tbl_interviews: h.stores.Interview,
    tbl_company_recruiters: h.stores.CompanyRecruiter,
    tbl_company_contacts: h.stores.CompanyContact,
    tbl_users: h.stores.User,
    tbl_company_hiring_history: h.stores.CompanyHiringHistory,
  };
  const dbStub = { collection: (name) => colMap[name] };

  const dry = await runBackfill009(dbStub, { dryRun: true });
  assert.equal(dry.wouldInsert, 1);
  assert.equal(h.stores.CompanyHiringHistory.store.length, 0);

  const run1 = await runBackfill009(dbStub, { dryRun: false });
  assert.equal(run1.inserted, 1);
  assert.equal(h.stores.CompanyHiringHistory.store.length, 1);

  const run2 = await runBackfill009(dbStub, { dryRun: false });
  assert.equal(run2.inserted, 0);
  assert.equal(run2.skippedExisting, 1);

  const downRes = await rollback009();
  assert.match(downRes.note, /preserved/);
  assert.equal(h.stores.CompanyHiringHistory.store.length, 1);
});

test("S2-07 security scan confirms zero deprecated college_id keys across hiring history files", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const files = [
    "src/modules/companyHiringHistory/companyHiringHistory.model.js",
    "src/modules/companyHiringHistory/companyHiringHistory.service.js",
    "src/modules/companyHiringHistory/companyHiringHistory.validator.js",
    "src/modules/companyHiringHistory/companyHiringHistory.controller.js",
    "src/modules/companyHiringHistory/companyHiringHistory.route.js",
  ];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(/\bcollege_?id\b/i.test(src), false, `Found deprecated key in ${rel}`);
  }
});
