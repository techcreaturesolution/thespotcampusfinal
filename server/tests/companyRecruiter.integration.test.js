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
import RecruiterInvitationRouter from "../src/modules/companyRecruiters/recruiterInvitation.route.js";
import CompanyContactRouter from "../src/modules/companyContacts/companyContact.route.js";
import { createJob, getAllJobs } from "../src/modules/job/job.controller.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_user from "../src/modules/auth/user.model.js";
import tbl_company_recruiter from "../src/modules/companyRecruiters/companyRecruiter.model.js";
import tbl_recruiter_invitation from "../src/modules/companyRecruiters/recruiterInvitation.model.js";
import tbl_company_contact from "../src/modules/companyContacts/companyContact.model.js";
import tbl_jobpost from "../src/modules/job/job.model.js";
import tbl_exam from "../src/modules/exam/exam.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_admin from "../src/modules/auth/admin.model.js";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_college from "../src/modules/college/college.model.js";
import tbl_university from "../src/modules/university/university.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import { hashPassword } from "../src/utils/passwordUtils.js";
import { createJWT } from "../src/utils/tokenUtils.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_INVITATION_STATUS,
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
            const av = a[f] ?? "";
            const bv = b[f] ?? "";
            if (av === bv) continue;
            if (typeof av === "boolean" || typeof bv === "boolean") {
              return (Number(av) - Number(bv)) * dir;
            }
            if (av instanceof Date || bv instanceof Date) {
              return (new Date(av).getTime() - new Date(bv).getTime()) * dir;
            }
            return String(av).localeCompare(String(bv)) * dir;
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

const matchGenericFilter = (doc, filter = {}) => {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === "$or") {
      const ok = cond.some((c) => matchGenericFilter(doc, c));
      if (!ok) return false;
      continue;
    }
    if (key === "$and") {
      const ok = cond.every((c) => matchGenericFilter(doc, c));
      if (!ok) return false;
      continue;
    }
    if (cond === null) {
      if ((doc[key] ?? null) !== null) return false;
      continue;
    }
    if (cond && typeof cond === "object" && !(cond instanceof mongoose.Types.ObjectId) && !(cond instanceof Date) && !(cond instanceof RegExp)) {
      if ("$ne" in cond && doc[key] === cond.$ne) return false;
      if ("$in" in cond) {
        const list = cond.$in.map((v) => String(v));
        if (!list.includes(String(doc[key]))) return false;
      }
      if ("$gt" in cond) {
        if (!(new Date(doc[key]).getTime() > new Date(cond.$gt).getTime())) return false;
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

test("S2-03 HTTP Integration & Security: multi-recruiter, invitations, RBAC, IDOR, privilege escalation & job attribution", async (t) => {
  const companyAId = new mongoose.Types.ObjectId().toString();
  const companyBId = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();
  const studentAccountId = new mongoose.Types.ObjectId().toString();
  const contactAId = new mongoose.Types.ObjectId().toString();
  const collegeId = new mongoose.Types.ObjectId().toString();

  const state = {
    companies: [
      {
        _id: companyAId,
        company_name: "Acme Hiring Corp",
        company_email: "hr@acmehiring.com",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
      {
        _id: companyBId,
        company_name: "Bravo Enterprises",
        company_email: "talent@bravo.com",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
    ],
    users: [],
    recruiters: [],
    invitations: [],
    contacts: [
      {
        _id: contactAId,
        company_id: companyAId,
        display_name: "Priya Recruiter",
        email: "priya@acmehiring.com",
        phone: "9876543210",
        contact_type: "Recruiter",
        user_id: null,
        is_deleted: false,
      },
    ],
    jobs: [],
    auditLogs: [],
  };

  const backups = [
    [tbl_company, "findById", tbl_company.findById],
    [tbl_company, "find", tbl_company.find],
    [tbl_user, "findOne", tbl_user.findOne],
    [tbl_user, "findById", tbl_user.findById],
    [tbl_user, "find", tbl_user.find],
    [tbl_user, "create", tbl_user.create],
    [tbl_company_recruiter, "findOne", tbl_company_recruiter.findOne],
    [tbl_company_recruiter, "findById", tbl_company_recruiter.findById],
    [tbl_company_recruiter, "find", tbl_company_recruiter.find],
    [tbl_company_recruiter, "countDocuments", tbl_company_recruiter.countDocuments],
    [tbl_company_recruiter, "create", tbl_company_recruiter.create],
    [tbl_company_recruiter, "updateMany", tbl_company_recruiter.updateMany],
    [tbl_company_recruiter, "findByIdAndUpdate", tbl_company_recruiter.findByIdAndUpdate],
    [tbl_recruiter_invitation, "findOne", tbl_recruiter_invitation.findOne],
    [tbl_recruiter_invitation, "find", tbl_recruiter_invitation.find],
    [tbl_recruiter_invitation, "countDocuments", tbl_recruiter_invitation.countDocuments],
    [tbl_recruiter_invitation, "create", tbl_recruiter_invitation.create],
    [tbl_recruiter_invitation, "findByIdAndUpdate", tbl_recruiter_invitation.findByIdAndUpdate],
    [tbl_recruiter_invitation, "findOneAndUpdate", tbl_recruiter_invitation.findOneAndUpdate],
    [tbl_recruiter_invitation, "findById", tbl_recruiter_invitation.findById],
    [tbl_company_contact, "findById", tbl_company_contact.findById],
    [tbl_company_contact, "find", tbl_company_contact.find],
    [tbl_company_contact, "findByIdAndUpdate", tbl_company_contact.findByIdAndUpdate],
    [tbl_jobpost, "create", tbl_jobpost.create],
    [tbl_jobpost, "find", tbl_jobpost.find],
    [tbl_exam, "find", tbl_exam.find],
    [tbl_tpo, "findById", tbl_tpo.findById],
    [tbl_tpo, "findOne", tbl_tpo.findOne],
    [tbl_admin, "findOne", tbl_admin.findOne],
    [tbl_student, "findOne", tbl_student.findOne],
    [tbl_college, "findOne", tbl_college.findOne],
    [tbl_university, "findOne", tbl_university.findOne],
    [tbl_audit_log, "create", tbl_audit_log.create],
  ];

  tbl_company.findById = (id) =>
    buildQueryStub(state.companies.find((c) => String(c._id) === String(id)) || null);
  tbl_company.find = (filter) =>
    buildQueryStub(state.companies.filter((c) => matchGenericFilter(c, filter)));

  tbl_user.findOne = (filter) =>
    buildQueryStub(state.users.find((u) => matchGenericFilter(u, filter)) || null);
  tbl_user.findById = (id) =>
    buildQueryStub(state.users.find((u) => String(u._id) === String(id)) || null);
  tbl_user.find = (filter) =>
    buildQueryStub(state.users.filter((u) => matchGenericFilter(u, filter)));
  tbl_user.create = async (doc) => {
    if (state.users.some((u) => u.normalized_email === doc.normalized_email)) {
      const err = new Error("E11000 duplicate user");
      err.code = 11000;
      throw err;
    }
    const created = { _id: new mongoose.Types.ObjectId().toString(), createdAt: new Date(), ...doc };
    state.users.push(created);
    return created;
  };

  tbl_company_recruiter.findOne = (filter) =>
    buildQueryStub(state.recruiters.find((r) => matchGenericFilter(r, filter)) || null);
  tbl_company_recruiter.findById = (id) =>
    buildQueryStub(state.recruiters.find((r) => String(r._id) === String(id)) || null);
  tbl_company_recruiter.find = (filter) =>
    buildQueryStub(state.recruiters.filter((r) => matchGenericFilter(r, filter)));
  tbl_company_recruiter.countDocuments = async (filter) =>
    state.recruiters.filter((r) => matchGenericFilter(r, filter)).length;
  tbl_company_recruiter.create = async (input) => {
    const items = Array.isArray(input) ? input : [input];
    const created = items.map((doc) => {
      if (!doc.is_deleted) {
        const dup = state.recruiters.find(
          (r) => String(r.company_id) === String(doc.company_id) && String(r.user_id) === String(doc.user_id) && !r.is_deleted,
        );
        if (dup) {
          const err = new Error("E11000 dup company+user");
          err.code = 11000;
          throw err;
        }
        if (doc.is_primary) {
          const pri = state.recruiters.find(
            (r) => String(r.company_id) === String(doc.company_id) && r.is_primary && !r.is_deleted,
          );
          if (pri) {
            const err = new Error("E11000 dup primary");
            err.code = 11000;
            throw err;
          }
        }
      }
      const row = {
        _id: new mongoose.Types.ObjectId().toString(),
        is_deleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...doc,
      };
      state.recruiters.push(row);
      return row;
    });
    return Array.isArray(input) ? created : created[0];
  };
  tbl_company_recruiter.updateMany = async (filter, update) => {
    for (const r of state.recruiters) {
      if (matchGenericFilter(r, filter)) Object.assign(r, update.$set || {});
    }
    return { modifiedCount: 1 };
  };
  tbl_company_recruiter.findByIdAndUpdate = async (id, update) => {
    const target = state.recruiters.find((r) => String(r._id) === String(id));
    if (!target) return null;
    Object.assign(target, update.$set || {}, { updatedAt: new Date() });
    return target;
  };

  tbl_recruiter_invitation.findOne = (filter) =>
    buildQueryStub(state.invitations.find((i) => matchGenericFilter(i, filter)) || null);
  tbl_recruiter_invitation.findById = (id) =>
    buildQueryStub(state.invitations.find((i) => String(i._id) === String(id)) || null);
  tbl_recruiter_invitation.find = (filter) =>
    buildQueryStub(state.invitations.filter((i) => matchGenericFilter(i, filter)));
  tbl_recruiter_invitation.countDocuments = async (filter) =>
    state.invitations.filter((i) => matchGenericFilter(i, filter)).length;
  tbl_recruiter_invitation.create = async (doc) => {
    const row = {
      _id: new mongoose.Types.ObjectId().toString(),
      resend_count: 0,
      createdAt: new Date(),
      ...doc,
    };
    state.invitations.push(row);
    return row;
  };
  tbl_recruiter_invitation.findByIdAndUpdate = async (id, update) => {
    const target = state.invitations.find((i) => String(i._id) === String(id));
    if (!target) return null;
    Object.assign(target, update.$set || {});
    if (update.$inc?.resend_count) target.resend_count = (target.resend_count || 0) + update.$inc.resend_count;
    return target;
  };
  tbl_recruiter_invitation.findOneAndUpdate = async (filter, update) => {
    const target = state.invitations.find((i) => matchGenericFilter(i, filter));
    if (!target) return null;
    Object.assign(target, update.$set || {});
    return target;
  };

  tbl_company_contact.findById = (id) =>
    buildQueryStub(state.contacts.find((c) => String(c._id) === String(id)) || null);
  tbl_company_contact.find = (filter) =>
    buildQueryStub(state.contacts.filter((c) => matchGenericFilter(c, filter)));
  tbl_company_contact.findByIdAndUpdate = async (id, update) => {
    const target = state.contacts.find((c) => String(c._id) === String(id));
    if (!target) return null;
    Object.assign(target, update.$set || {});
    return target;
  };

  tbl_jobpost.create = async (doc) => {
    const job = { _id: new mongoose.Types.ObjectId().toString(), createdAt: new Date(), ...doc };
    state.jobs.push(job);
    return job;
  };
  tbl_jobpost.find = (filter) =>
    buildQueryStub(state.jobs.filter((j) => matchGenericFilter(j, filter)));
  tbl_exam.find = () => buildQueryStub([]);

  tbl_tpo.findById = () => buildQueryStub(null);
  tbl_tpo.findOne = () => buildQueryStub(null);
  tbl_admin.findOne = () => buildQueryStub(null);
  tbl_student.findOne = (filter) => {
    if (filter.student_email && filter.student_email.test("student@campus.edu")) {
      return buildQueryStub({ _id: studentAccountId, student_email: "student@campus.edu" });
    }
    return buildQueryStub(null);
  };
  tbl_college.findOne = () => buildQueryStub(null);
  tbl_university.findOne = () => buildQueryStub(null);
  tbl_audit_log.create = async (entry) => {
    state.auditLogs.push(entry);
    return entry;
  };

  const app = express();
  app.use(express.json());
  const injectUser = (req, res, next) => {
    const role = req.headers["x-test-role"];
    const userId = req.headers["x-test-user-id"];
    if (!role) return res.status(401).json({ msg: "Authentication required" });
    req.user = { role, userId, companyId: req.headers["x-company-id"] || null };
    return next();
  };

  app.use("/api/recruiter-invitations", RecruiterInvitationRouter);
  app.use("/api/companies", injectUser, CompanyMasterRouter);
  app.use("/api/company-recruiters", injectUser, CompanyRecruiterRouter);
  app.use("/api/company-contacts", injectUser, CompanyContactRouter);
  app.get("/api/jobs", injectUser, getAllJobs);
  app.post("/api/jobs", injectUser, createJob);
  app.use(errorHandlerMiddleware);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [obj, key, orig] of backups) obj[key] = orig;
  });

  process.env.JWT_SECRET = process.env.JWT_SECRET || "s2_03_test_secret";

  const api = async (method, urlPath, { role, userId, companyId, body } = {}) => {
    const headers = { "content-type": "application/json" };
    if (role) headers["x-test-role"] = role;
    if (userId) headers["x-test-user-id"] = userId;
    if (companyId) headers["x-company-id"] = companyId;
    if (role && userId) {
      headers.authorization = `Bearer ${createJWT({ userId, role, ...(companyId ? { companyId } : {}) })}`;
    }
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  // 1. Auth & Student RBAC
  assert.equal((await api("GET", `/api/companies/${companyAId}/recruiters`)).status, 401);
  assert.equal(
    (await api("GET", `/api/companies/${companyAId}/recruiters`, { role: "Student", userId: studentAccountId })).status,
    403,
  );

  // 2. Reject inviting student email
  const badInvite = await api("POST", `/api/companies/${companyAId}/recruiter-invitations`, {
    role: "Company",
    userId: companyAId,
    body: { email: "student@campus.edu", recruiter_role: "RECRUITER" },
  });
  assert.equal(badInvite.status, 400);

  // 3. Company A invites Priya as RECRUITER linked to S2-02 contactAId — response never leaks token
  const invRes = await api("POST", `/api/companies/${companyAId}/recruiter-invitations`, {
    role: "Company",
    userId: companyAId,
    body: {
      email: "priya@acmehiring.com",
      invitee_name: "Priya Recruiter",
      contact_id: contactAId,
      recruiter_role: "RECRUITER",
    },
  });
  assert.equal(invRes.status, 201);
  assert.equal("token_hash" in invRes.json.invitation, false);
  assert.equal("token" in invRes.json.invitation, false);

  // Duplicate pending invitation blocked
  const dupInv = await api("POST", `/api/companies/${companyAId}/recruiter-invitations`, {
    role: "Company",
    userId: companyAId,
    body: { email: "priya@acmehiring.com", recruiter_role: "RECRUITER" },
  });
  assert.equal(dupInv.status, 400);

  // Compute token hash or simulate raw token -> set a deterministic test token hash for acceptance check
  const cryptoMod = await import("crypto");
  const rawTokenA = "abcdef1234567890abcdef1234567890abcdef12";
  state.invitations[0].token_hash = cryptoMod.createHash("sha256").update(rawTokenA).digest("hex");

  // Single-use concurrent / double acceptance test
  const [acc1, acc2] = await Promise.all([
    api("POST", `/api/recruiter-invitations/${rawTokenA}/accept`, {
      body: { full_name: "Priya Recruiter", password: "StrongPassword123" },
    }),
    api("POST", `/api/recruiter-invitations/${rawTokenA}/accept`, {
      body: { full_name: "Priya Recruiter", password: "StrongPassword123" },
    }),
  ]);
  const statuses = [acc1.status, acc2.status].sort();
  assert.equal(statuses.includes(200), true);
  assert.equal(acc1.status === 200 && acc2.status === 200, false);
  assert.equal(statuses.some((s) => s >= 400), true);
  const successAccept = acc1.status === 200 ? acc1 : acc2;
  const priyaUserId = successAccept.json.recruiter.user_id;
  const recruiter1Id = successAccept.json.recruiter._id;
  assert.equal(successAccept.json.recruiter.is_primary, true);
  assert.equal(state.users.length, 1);
  assert.equal(String(state.contacts[0].user_id), priyaUserId);

  // Reuse token again fails
  assert.equal(
    (
      await api("POST", `/api/recruiter-invitations/${rawTokenA}/accept`, {
        body: { full_name: "Hacker", password: "StrongPassword123" },
      })
    ).status,
    400,
  );

  // 4. Least privilege: Priya (RECRUITER) CAN post a job for Company A (attributed to priyaUserId!),
  // CANNOT invite/manage recruiters, CANNOT self-promote to COMPANY_ADMIN, CANNOT write S2-02 contacts!
  const jobPostRes = await api("POST", "/api/jobs", {
    role: "Recruiter",
    userId: priyaUserId,
    companyId: companyAId,
    body: {
      job_title: "Backend Intern",
      job_position: "Intern",
      job_work_mode: "Remote",
    },
  });
  assert.equal(jobPostRes.status, 201);
  assert.equal(String(state.jobs[0].job_company_id), companyAId);
  assert.equal(String(state.jobs[0].created_by_user_id), priyaUserId);

  assert.equal(
    (
      await api("POST", `/api/companies/${companyAId}/recruiter-invitations`, {
        role: "Recruiter",
        userId: priyaUserId,
        companyId: companyAId,
        body: { email: "friend@acmehiring.com", recruiter_role: "RECRUITER" },
      })
    ).status,
    403,
  );

  assert.equal(
    (
      await api("PATCH", `/api/company-recruiters/${recruiter1Id}/role`, {
        role: "Recruiter",
        userId: priyaUserId,
        companyId: companyAId,
        body: { recruiter_role: "COMPANY_ADMIN" },
      })
    ).status,
    403,
  );

  assert.equal(
    (
      await api("POST", `/api/companies/${companyAId}/contacts`, {
        role: "Recruiter",
        userId: priyaUserId,
        companyId: companyAId,
        body: { first_name: "New", last_name: "Contact", email: "c2@acme.com", phone: "9988776655" },
      })
    ).status,
    403,
  );

  // 5. Link canonical existing user Priya to Company B without creating a duplicate tbl_user
  const linkCompanyB = await api("POST", `/api/companies/${companyBId}/recruiters`, {
    role: "Company",
    userId: companyBId,
    body: { email: "priya@acmehiring.com", recruiter_role: "HIRING_MANAGER" },
  });
  assert.equal(linkCompanyB.status, 201);
  assert.equal(state.users.length, 1); // Canonical user identity reused!

  // Duplicate association on Company B blocked
  assert.equal(
    (
      await api("POST", `/api/companies/${companyBId}/recruiters`, {
        role: "Company",
        userId: companyBId,
        body: { user_id: priyaUserId, recruiter_role: "RECRUITER" },
      })
    ).status,
    400,
  );

  // Cross-company IDOR blocked
  assert.equal(
    (
      await api("GET", `/api/companies/${companyAId}/recruiters`, {
        role: "Company",
        userId: companyBId,
      })
    ).status,
    403,
  );

  // 6. Add second recruiter Arjun on Company A, test primary switch, handover removal & user preservation
  const arjunUser = await tbl_user.create({
    full_name: "Arjun Admin",
    email: "arjun@acmehiring.com",
    normalized_email: "arjun@acmehiring.com",
    password: await hashPassword("ArjunPass123"),
    role: "Recruiter",
    is_active: true,
    status: "Active",
  });
  const arjunRes = await api("POST", `/api/companies/${companyAId}/recruiters`, {
    role: "Company",
    userId: companyAId,
    body: { user_id: arjunUser._id, recruiter_role: "COMPANY_ADMIN" },
  });
  assert.equal(arjunRes.status, 201);
  const recruiter2Id = arjunRes.json.recruiter._id;

  // Mass assignment blocked
  assert.equal(
    (
      await api("PATCH", `/api/company-recruiters/${recruiter2Id}`, {
        role: "Company",
        userId: companyAId,
        body: { status: "REMOVED" },
      })
    ).status,
    403,
  );

  // Deactivate primary Priya without replacement -> 400
  assert.equal(
    (
      await api("PATCH", `/api/company-recruiters/${recruiter1Id}/status`, {
        role: "Company",
        userId: companyAId,
        body: { status: RECRUITER_STATUS.INACTIVE },
      })
    ).status,
    400,
  );

  // Remove Priya from Company A with replacement Arjun -> succeeds, preserves tbl_user + historical job attribution
  const removePriya = await api("DELETE", `/api/company-recruiters/${recruiter1Id}`, {
    role: "Company",
    userId: companyAId,
    body: { replacement_primary_recruiter_id: recruiter2Id },
  });
  assert.equal(removePriya.status, 200);
  assert.equal(removePriya.json.recruiter.status, RECRUITER_STATUS.REMOVED);
  assert.equal(state.recruiters.find((r) => r._id === recruiter2Id).is_primary, true);
  assert.equal(state.users.some((u) => u._id === priyaUserId), true); // User NOT deleted!
  assert.equal(String(state.jobs[0].created_by_user_id), priyaUserId); // Historical job intact!

  // Priya's removed JWT can no longer access Company A jobs (live DB permission revoked immediately!)
  assert.equal(
    (
      await api("GET", "/api/jobs", {
        role: "Recruiter",
        userId: priyaUserId,
        companyId: companyAId,
      })
    ).status,
    403,
  );

  // 7. Revoke & resend invitation flow
  const inv2Res = await api("POST", `/api/companies/${companyAId}/recruiter-invitations`, {
    role: "Company",
    userId: companyAId,
    body: { email: "coord@acmehiring.com", recruiter_role: "RECRUITMENT_COORDINATOR" },
  });
  assert.equal(inv2Res.status, 201);
  const inv2Id = inv2Res.json.invitation._id;
  assert.equal(
    (await api("POST", `/api/recruiter-invitations/${inv2Id}/resend`, { role: "Company", userId: companyAId })).status,
    200,
  );
  assert.equal(
    (await api("POST", `/api/recruiter-invitations/${inv2Id}/revoke`, { role: "Company", userId: companyAId })).status,
    200,
  );
  assert.equal(state.invitations.find((i) => i._id === inv2Id).status, RECRUITER_INVITATION_STATUS.REVOKED);

  // 8. Institutional read-only access allowed; write blocked
  assert.equal(
    (await api("GET", `/api/companies/${companyAId}/recruiters`, { role: "College", userId: collegeId })).status,
    200,
  );
  assert.equal(
    (
      await api("POST", `/api/companies/${companyAId}/recruiters`, {
        role: "College",
        userId: collegeId,
        body: { user_id: arjunUser._id },
      })
    ).status,
    403,
  );

  // 9. Audit logs never contain raw password or token secrets & zero college_id in S2-03 files
  for (const log of state.auditLogs) {
    const serialized = JSON.stringify(log);
    assert.equal(serialized.includes("StrongPassword123"), false);
    assert.equal(serialized.includes(rawTokenA), false);
  }
  const root = path.resolve(import.meta.dirname, "..");
  for (const fp of [
    path.join(root, "src/modules/companyRecruiters/companyRecruiter.model.js"),
    path.join(root, "src/modules/companyRecruiters/recruiterInvitation.model.js"),
    path.join(root, "src/modules/companyRecruiters/companyRecruiter.service.js"),
    path.join(root, "src/modules/companyRecruiters/companyRecruiter.controller.js"),
    path.join(root, "src/modules/companyRecruiters/companyRecruiter.validator.js"),
    path.join(root, "src/modules/companyRecruiters/companyRecruiter.route.js"),
    path.join(root, "src/modules/companyRecruiters/recruiterInvitation.route.js"),
    path.join(root, "src/utils/recruiterUtils.js"),
    path.join(root, "src/migrations/006_company_recruiter_backfill.js"),
  ]) {
    const content = fs.readFileSync(fp, "utf8");
    assert.equal(/\bcollege_id\b|\bcollegeId\b/.test(content), false, `Forbidden college_id in ${fp}`);
  }
});
