import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import express from "express";
import "express-async-errors";
import mongoose from "mongoose";
import { createCompanyReminderService } from "../src/modules/companyReminders/companyReminder.service.js";
import { processDueNotificationsBatch } from "../src/modules/companyReminders/reminderNotification.worker.js";
import { authorizePermissions } from "../src/middleware/authMiddleware.js";
import {
  validateCancelReminderBody,
  validateCreateReminderBody,
  validateReassignReminderBody,
  validateReminderCompanyIdParam,
  validateReminderIdParam,
  validateReminderListQuery,
  validateRescheduleReminderBody,
  validateUpdateReminderBody,
} from "../src/modules/companyReminders/companyReminder.validator.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_ROLE_DEFAULT_PERMISSIONS,
  RECRUITER_STATUS,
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
    populate() { return q; },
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
      if (Object.prototype.hasOwnProperty.call(v, "$ne")) {
        if (String(dv) === String(v.$ne) || dv === v.$ne) return false;
      }
      if (Object.prototype.hasOwnProperty.call(v, "$in")) {
        const list = v.$in.map(String);
        if (!list.includes(String(dv))) return false;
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

const createCollectionStub = (initialRows = [], { uniqueField = null } = {}) => {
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
    create: async (payload) => {
      if (uniqueField && store.some((d) => d[uniqueField] === payload[uniqueField])) {
        const err = new Error(`E11000 duplicate key ${uniqueField}`);
        err.code = 11000;
        throw err;
      }
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
        reschedule_history: [],
        ...payload,
      };
      store.push(doc);
      return doc;
    },
    findOneAndUpdate: async (filter = {}, update = {}) => {
      const matching = store.filter((d) => matchesFilter(d, filter));
      const idx = matching.length ? store.indexOf(matching[0]) : -1;
      if (idx === -1) return null;
      const target = { ...store[idx] };
      if (update.$set) Object.assign(target, update.$set);
      if (update.$inc) {
        for (const [k, delta] of Object.entries(update.$inc)) {
          target[k] = Number(target[k] || 0) + Number(delta);
        }
      }
      if (update.$push) {
        for (const [k, item] of Object.entries(update.$push)) {
          target[k] = [...(target[k] || []), item];
        }
      }
      target.updatedAt = new Date();
      store[idx] = target;
      return target;
    },
    updateMany: async (filter = {}, update = {}) => {
      let modified = 0;
      for (let i = 0; i < store.length; i += 1) {
        if (matchesFilter(store[i], filter)) {
          store[i] = { ...store[i], ...(update.$set || {}), updatedAt: new Date() };
          modified += 1;
        }
      }
      return { modifiedCount: modified };
    },
  };
};

const setupHarness = () => {
  const companyAId = new mongoose.Types.ObjectId();
  const companyBId = new mongoose.Types.ObjectId();
  const instAId = new mongoose.Types.ObjectId();
  const instBId = new mongoose.Types.ObjectId();
  const adminUserId = new mongoose.Types.ObjectId();
  const recAUserId = new mongoose.Types.ObjectId();
  const recA2UserId = new mongoose.Types.ObjectId();
  const viewerUserId = new mongoose.Types.ObjectId();
  const recBUserId = new mongoose.Types.ObjectId();
  const recAId = new mongoose.Types.ObjectId();
  const recA2Id = new mongoose.Types.ObjectId();
  const contactAId = new mongoose.Types.ObjectId();
  const contactBId = new mongoose.Types.ObjectId();

  let currentNow = new Date("2026-07-01T10:00:00.000Z");

  const Company = createCollectionStub([
    {
      _id: companyAId,
      company_name: "Acme Robotics",
      company_email: "hr@acmerobotics.test",
      institute_id: instAId,
      lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      is_deleted: false,
    },
    {
      _id: companyBId,
      company_name: "Beta Systems",
      company_email: "talent@betasys.test",
      institute_id: instBId,
      lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
      company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
      is_deleted: false,
    },
  ]);

  const CompanyContact = createCollectionStub([
    { _id: contactAId, company_id: companyAId, first_name: "Priya", last_name: "Sharma", email: "priya@acme.test", is_deleted: false },
    { _id: contactBId, company_id: companyBId, first_name: "John", last_name: "Doe", email: "john@beta.test", is_deleted: false },
  ]);

  const User = createCollectionStub([
    { _id: recAUserId, full_name: "Rohan Mehta", email: "rohan@acme.test", is_active: true, status: "Active", role: "Recruiter" },
    { _id: recA2UserId, full_name: "Neha Kapoor", email: "neha@acme.test", is_active: true, status: "Active", role: "Recruiter" },
    { _id: viewerUserId, full_name: "Viewer User", email: "viewer@acme.test", is_active: true, status: "Active", role: "Recruiter" },
    { _id: recBUserId, full_name: "Beta Recruiter", email: "beta@beta.test", is_active: true, status: "Active", role: "Recruiter" },
  ]);

  const CompanyRecruiter = createCollectionStub([
    {
      _id: recAId,
      company_id: companyAId,
      user_id: recAUserId,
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
    {
      _id: new mongoose.Types.ObjectId(),
      company_id: companyBId,
      user_id: recBUserId,
      institute_id: instBId,
      recruiter_role: "COMPANY_ADMIN",
      permissions: RECRUITER_ROLE_DEFAULT_PERMISSIONS.COMPANY_ADMIN,
      status: RECRUITER_STATUS.ACTIVE,
      is_primary: true,
      is_deleted: false,
    },
  ]);

  const CompanyReminder = createCollectionStub([]);
  const ReminderNotification = createCollectionStub([], { uniqueField: "idempotency_key" });
  const AuditLog = createCollectionStub([]);

  const service = createCompanyReminderService({
    CompanyReminder,
    ReminderNotification,
    Company,
    CompanyContact,
    CompanyRecruiter,
    User,
    AuditLog,
    nowFn: () => currentNow,
  });

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const hdr = req.headers["x-test-user"];
    if (hdr) req.user = JSON.parse(String(hdr));
    next();
  });

  const roles = ["Admin", "Company", "Recruiter", "College", "TPO", "University"];
  app.post(
    "/api/companies/:companyId/reminders",
    authorizePermissions(...roles),
    validateReminderCompanyIdParam,
    validateCreateReminderBody,
    async (req, res) => {
      const reminder = await service.createReminder(req.user, req.params.companyId, req.body);
      res.status(201).json({ reminder });
    },
  );
  app.get(
    "/api/companies/:companyId/reminders",
    authorizePermissions(...roles),
    validateReminderCompanyIdParam,
    validateReminderListQuery,
    async (req, res) => {
      res.json(await service.listCompanyReminders(req.user, req.params.companyId, req.query));
    },
  );
  app.get("/api/reminders/my", authorizePermissions(...roles), validateReminderListQuery, async (req, res) => {
    res.json(await service.listMyReminders(req.user, req.query));
  });
  app.get("/api/reminders/my/notifications", authorizePermissions(...roles), async (req, res) => {
    res.json(await service.listMyInAppNotifications(req.user, req.query));
  });
  app.patch("/api/reminders/:reminderId", authorizePermissions(...roles), validateReminderIdParam, validateUpdateReminderBody, async (req, res) => {
    res.json({ reminder: await service.updateReminder(req.user, req.params.reminderId, req.body) });
  });
  app.post("/api/reminders/:reminderId/complete", authorizePermissions(...roles), validateReminderIdParam, async (req, res) => {
    res.json({ reminder: await service.completeReminder(req.user, req.params.reminderId, req.body) });
  });
  app.post("/api/reminders/:reminderId/cancel", authorizePermissions(...roles), validateReminderIdParam, validateCancelReminderBody, async (req, res) => {
    res.json({ reminder: await service.cancelReminder(req.user, req.params.reminderId, req.body) });
  });
  app.post("/api/reminders/:reminderId/reschedule", authorizePermissions(...roles), validateReminderIdParam, validateRescheduleReminderBody, async (req, res) => {
    res.json({ reminder: await service.rescheduleReminder(req.user, req.params.reminderId, req.body) });
  });
  app.patch("/api/reminders/:reminderId/reassign", authorizePermissions(...roles), validateReminderIdParam, validateReassignReminderBody, async (req, res) => {
    res.json({ reminder: await service.reassignReminder(req.user, req.params.reminderId, req.body) });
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
            res.on("data", (chunk) => { raw += chunk; });
            res.on("end", () => {
              server.close();
              try {
                resolve({ status: res.statusCode, data: raw ? JSON.parse(raw) : {} });
              } catch {
                resolve({ status: res.statusCode, data: raw });
              }
            });
          },
        );
        req.on("error", (err) => {
          server.close();
          reject(err);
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
      recAUserId: String(recAUserId),
      recA2UserId: String(recA2UserId),
      viewerUserId: String(viewerUserId),
      recBUserId: String(recBUserId),
      recAId: String(recAId),
      recA2Id: String(recA2Id),
      contactAId: String(contactAId),
      contactBId: String(contactBId),
    },
    stores: { Company, CompanyReminder, ReminderNotification, AuditLog, User, CompanyRecruiter },
    setNow: (d) => { currentNow = new Date(d); },
    request,
    service,
  };
};

test("S2-06 E2E Reminder CRUD, cross-company target/assignee guards, RBAC, and timeline", async () => {
  const h = setupHarness();
  const recAdmin = { userId: h.ids.recAUserId, role: "Recruiter", companyId: h.ids.companyAId };
  const recNormal = { userId: h.ids.recA2UserId, role: "Recruiter", companyId: h.ids.companyAId };
  const viewer = { userId: h.ids.viewerUserId, role: "Recruiter", companyId: h.ids.companyAId };
  const student = { userId: String(new mongoose.Types.ObjectId()), role: "Student" };
  const compB = { userId: h.ids.companyBId, role: "Company" };
  const collegeA = { userId: h.ids.instAId, role: "College" };
  const collegeB = { userId: h.ids.instBId, role: "College" };

  // 1. Student & VIEWER blocked (403)
  const studentRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, student, {
    title: "Unauthorized",
    due_at: "2026-07-02T10:00:00.000Z",
    timezone: "Asia/Kolkata",
  });
  assert.equal(studentRes.status, 403);

  const viewerRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, viewer, {
    title: "Viewer attempt",
    due_at: "2026-07-02T10:00:00.000Z",
    timezone: "Asia/Kolkata",
  });
  assert.equal(viewerRes.status, 403);

  // 2. Reject cross-company contact target & cross-company assignee
  const badTarget = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, recAdmin, {
    title: "Cross-company contact",
    target_entity_type: "CONTACT",
    target_entity_id: h.ids.contactBId,
    due_at: "2026-07-02T10:00:00.000Z",
    timezone: "UTC",
  });
  assert.equal(badTarget.status, 400);

  const badAssignee = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, recAdmin, {
    title: "Cross-company assignee",
    assigned_to_id: h.ids.recBUserId,
    due_at: "2026-07-02T10:00:00.000Z",
    timezone: "UTC",
  });
  assert.equal(badAssignee.status, 400);

  // 3. Reject non-privileged recruiter assigning to someone else
  const privAssign = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, recNormal, {
    title: "Privilege escalation",
    assigned_to_id: h.ids.recAUserId,
    due_at: "2026-07-02T10:00:00.000Z",
    timezone: "UTC",
  });
  assert.equal(privAssign.status, 403);

  // 4. Reject past date & mass-assignment / $ operator
  const pastRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, recAdmin, {
    title: "Past date",
    due_at: "2026-06-25T10:00:00.000Z",
    timezone: "Asia/Kolkata",
  });
  assert.equal(pastRes.status, 400);

  const sqliRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, recAdmin, {
    title: "NoSQL",
    $where: "1==1",
    due_at: "2026-07-02T10:00:00.000Z",
    timezone: "UTC",
  });
  assert.equal(sqliRes.status, 400);

  // 5. Create valid Contact-targeted reminder assigned to recNormal
  const createRes = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, recAdmin, {
    title: "Confirm interview panel availability",
    description: "Call Priya at 3 PM IST",
    target_entity_type: "CONTACT",
    target_entity_id: h.ids.contactAId,
    assigned_to_id: h.ids.recA2UserId,
    due_at: "2026-07-02T10:00:00.000Z",
    timezone: "Asia/Kolkata",
    notify_before_minutes: 30,
    notification_channels: "BOTH",
  });
  assert.equal(createRes.status, 201);
  const reminderId = createRes.data.reminder.id;
  assert.equal(createRes.data.reminder.status, "PENDING");
  assert.equal(createRes.data.reminder.target_label, "Priya Sharma");
  assert.equal(h.stores.ReminderNotification.store.length, 2);

  // 6. Cross-company & cross-institute IDOR blocked (403)
  const compBComplete = await h.request("POST", `/api/reminders/${reminderId}/complete`, compB, {});
  assert.equal(compBComplete.status, 403);

  const collegeAGet = await h.request("GET", `/api/companies/${h.ids.companyAId}/reminders`, collegeA);
  assert.equal(collegeAGet.status, 200);
  assert.equal(collegeAGet.data.items.length, 1);

  const collegeBGet = await h.request("GET", `/api/companies/${h.ids.companyAId}/reminders`, collegeB);
  assert.equal(collegeBGet.status, 403);

  // 7. Mass-assignment on PATCH rejected
  const massPatch = await h.request("PATCH", `/api/reminders/${reminderId}`, recNormal, {
    status: "COMPLETED",
  });
  assert.equal(massPatch.status, 400);

  // 8. Reschedule bumps schedule_version, cancels v1 notifications, creates v2
  const resched = await h.request("POST", `/api/reminders/${reminderId}/reschedule`, recNormal, {
    due_at: "2026-07-03T11:30:00.000Z",
    timezone: "America/New_York",
    reason: "Panel requested tomorrow",
  });
  assert.equal(resched.status, 200);
  assert.equal(resched.data.reminder.schedule_version, 2);
  assert.equal(resched.data.reminder.reschedule_history.length, 1);

  const cancelledV1 = h.stores.ReminderNotification.store.filter(
    (n) => n.schedule_version === 1 && n.status === "CANCELLED",
  );
  const scheduledV2 = h.stores.ReminderNotification.store.filter(
    (n) => n.schedule_version === 2 && n.status === "SCHEDULED",
  );
  assert.equal(cancelledV1.length, 2);
  assert.equal(scheduledV2.length, 2);

  // 9. Complete reminder -> atomic state transition + 409 on double complete or cancel
  const doneRes = await h.request("POST", `/api/reminders/${reminderId}/complete`, recNormal, {});
  assert.equal(doneRes.status, 200);
  assert.equal(doneRes.data.reminder.status, "COMPLETED");

  const dupComplete = await h.request("POST", `/api/reminders/${reminderId}/complete`, recNormal, {});
  assert.equal(dupComplete.status, 409);

  const cancelAfterDone = await h.request("POST", `/api/reminders/${reminderId}/cancel`, recAdmin, {
    reason: "Too late",
  });
  assert.equal(cancelAfterDone.status, 409);

  // 10. Timeline integration logged lifecycle actions cleanly
  const loggedActions = h.stores.AuditLog.store.map((a) => a.action);
  assert.deepEqual(loggedActions, [
    "REMINDER_CREATED",
    "REMINDER_RESCHEDULED",
    "REMINDER_COMPLETED",
  ]);
});

test("S2-06 Worker concurrency, retry backoff, overdue detection, and stale cancellation", async () => {
  const h = setupHarness();
  const recAdmin = { userId: h.ids.recAUserId, role: "Recruiter", companyId: h.ids.companyAId };

  const created = await h.request("POST", `/api/companies/${h.ids.companyAId}/reminders`, recAdmin, {
    title: "Send offer letters",
    target_entity_type: "RECRUITER",
    target_entity_id: h.ids.recA2Id,
    due_at: "2026-07-01T11:00:00.000Z",
    timezone: "Asia/Kolkata",
    notify_before_minutes: 30,
    notification_channels: "BOTH",
  });
  assert.equal(created.status, 201);

  // Advance clock past scheduled_for (10:30 UTC) while still before due_at (11:00 UTC)
  h.setNow("2026-07-01T10:35:00.000Z");

  let emailsSent = 0;
  let failOnce = true;
  const socketEmits = [];
  const ioStub = {
    to(room) {
      return { emit: (ev, payload) => socketEmits.push({ room, ev, payload }) };
    },
  };

  // Run first worker pass: IN_APP succeeds, EMAIL fails once transiently
  const pass1 = await processDueNotificationsBatch({
    deps: {
      ReminderNotification: h.stores.ReminderNotification,
      CompanyReminder: h.stores.CompanyReminder,
      User: h.stores.User,
      Company: h.stores.Company,
      io: ioStub,
      nowFn: () => new Date("2026-07-01T10:35:00.000Z"),
      sendEmail: async () => {
        if (failOnce) {
          failOnce = false;
          throw new Error("SMTP timeout");
        }
        emailsSent += 1;
      },
    },
  });

  assert.equal(pass1.claimed, 2);
  assert.equal(pass1.sent, 1);
  assert.equal(pass1.failed, 1);
  assert.equal(socketEmits.length, 1);
  assert.equal(socketEmits[0].room, `user-${h.ids.recAUserId}`);
  // Email failure must NOT mark reminder cancelled/failed prematurely
  assert.equal(h.stores.CompanyReminder.store[0].status, "PENDING");

  // Retry after 1 minute backoff -> EMAIL succeeds concurrently without duplicate delivery
  const [pass2, pass3] = await Promise.all([
    processDueNotificationsBatch({
      workerId: "w1",
      deps: {
        ReminderNotification: h.stores.ReminderNotification,
        CompanyReminder: h.stores.CompanyReminder,
        User: h.stores.User,
        Company: h.stores.Company,
        io: ioStub,
        nowFn: () => new Date("2026-07-01T10:37:00.000Z"),
        sendEmail: async () => { emailsSent += 1; },
      },
    }),
    processDueNotificationsBatch({
      workerId: "w2",
      deps: {
        ReminderNotification: h.stores.ReminderNotification,
        CompanyReminder: h.stores.CompanyReminder,
        User: h.stores.User,
        Company: h.stores.Company,
        io: ioStub,
        nowFn: () => new Date("2026-07-01T10:37:00.000Z"),
        sendEmail: async () => { emailsSent += 1; },
      },
    }),
  ]);

  assert.equal(emailsSent, 1);
  assert.equal(pass2.sent + pass3.sent, 1);

  // Worker NEVER emits internal logs to company activity timeline
  const actionsAfterWorker = h.stores.AuditLog.store.map((a) => a.action);
  assert.deepEqual(actionsAfterWorker, ["REMINDER_CREATED"]);

  // Advance clock past due_at -> OVERDUE filter picks it up dynamically
  h.setNow("2026-07-01T12:00:00.000Z");
  const overdueRes = await h.request(
    "GET",
    `/api/companies/${h.ids.companyAId}/reminders?status=OVERDUE`,
    recAdmin,
  );
  assert.equal(overdueRes.status, 200);
  assert.equal(overdueRes.data.items.length, 1);
  assert.equal(overdueRes.data.items[0].is_overdue, true);
});

test("S2-06 security scan confirms zero deprecated tenant keys inside reminder files", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const targets = [
    "src/modules/companyReminders/companyReminder.model.js",
    "src/modules/companyReminders/reminderNotification.model.js",
    "src/modules/companyReminders/companyReminder.service.js",
    "src/modules/companyReminders/reminderNotification.worker.js",
    "src/modules/companyReminders/companyReminder.validator.js",
    "src/modules/companyReminders/companyReminder.controller.js",
    "src/modules/companyReminders/companyReminder.route.js",
  ];
  for (const rel of targets) {
    const src = fs.readFileSync(path.join(root, rel), "utf8");
    assert.equal(/\bcollege_?id\b/i.test(src), false, `Found deprecated tenant key in ${rel}`);
  }
});
