import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import express from "express";
import "express-async-errors";
import mongoose from "mongoose";
import CompanyMasterRouter from "../src/modules/company/company.master.route.js";
import CompanyContactRouter from "../src/modules/companyContacts/companyContact.route.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_company_contact, {
  normalizeContactEmail,
  normalizeContactName,
  normalizeContactPhone,
} from "../src/modules/companyContacts/companyContact.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import tbl_audit_log from "../src/modules/audit/auditLog.model.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import { COMPANY_CONTACT_STATUS, COMPANY_MASTER_STATUS, COMPANY_VERIFICATION_STATUS } from "../src/utils/constants.js";

const buildQueryStub = (rows, { sortSpec = null } = {}) => {
  const q = {
    _skip: 0,
    _limit: 0,
    _sort: sortSpec,
    select() {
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
      if (q._sort) {
        const entries = Object.entries(q._sort);
        list.sort((a, b) => {
          for (const [field, dir] of entries) {
            const av = a[field] ?? "";
            const bv = b[field] ?? "";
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

const matchContactFilter = (doc, filter = {}) => {
  if (filter.company_id && String(doc.company_id) !== String(filter.company_id)) return false;
  if (filter.institute_id && String(doc.institute_id) !== String(filter.institute_id)) return false;
  if (filter.is_deleted?.$ne !== undefined && doc.is_deleted === filter.is_deleted.$ne) return false;
  if (filter._id?.$ne && String(doc._id) === String(filter._id.$ne)) return false;
  if (filter.status && doc.status !== filter.status) return false;
  if (filter.contact_type && doc.contact_type !== filter.contact_type) return false;
  if (filter.is_primary !== undefined && Boolean(doc.is_primary) !== Boolean(filter.is_primary)) {
    return false;
  }

  if (filter.$or) {
    const ok = filter.$or.some((clause) => {
      const [[k, cond]] = Object.entries(clause);
      if (cond === null) return (doc[k] ?? null) === null;
      return String(doc[k]) === String(cond);
    });
    if (!ok) return false;
  }

  if (filter.$and) {
    for (const andClause of filter.$and) {
      if (andClause.$or) {
        const any = andClause.$or.some((c) => {
          const [[k, cond]] = Object.entries(c);
          if (cond === null) return (doc[k] ?? null) === null;
          if (cond?.$regex !== undefined) {
            return new RegExp(cond.$regex, cond.$options || "").test(String(doc[k] || ""));
          }
          return String(doc[k]) === String(cond);
        });
        if (!any) return false;
      }
    }
  }
  return true;
};

test("S2-02 HTTP Integration: RBAC, IDOR, mass assignment, duplicates, primary handover, lifecycle & audit", async (t) => {
  const companyAId = new mongoose.Types.ObjectId().toString();
  const companyBId = new mongoose.Types.ObjectId().toString();
  const suspendedCompanyId = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();
  const collegeAId = new mongoose.Types.ObjectId().toString();
  const collegeBId = new mongoose.Types.ObjectId().toString();
  const linkedUserId = new mongoose.Types.ObjectId().toString();
  const studentId = new mongoose.Types.ObjectId().toString();

  const state = {
    companies: [
      {
        _id: companyAId,
        company_name: "Acme Systems",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
      {
        _id: companyBId,
        company_name: "Zenith Tech",
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
      {
        _id: suspendedCompanyId,
        company_name: "Paused Corp",
        lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED,
        company_verified: COMPANY_VERIFICATION_STATUS.APPROVED,
        is_deleted: false,
      },
    ],
    contacts: [],
    auditLogs: [],
  };

  // Backup and stub Mongoose methods cleanly
  const backups = [
    [tbl_company, "findById", tbl_company.findById],
    [tbl_tpo, "findById", tbl_tpo.findById],
    [tbl_audit_log, "create", tbl_audit_log.create],
    [tbl_company_contact, "findOne", tbl_company_contact.findOne],
    [tbl_company_contact, "findById", tbl_company_contact.findById],
    [tbl_company_contact, "find", tbl_company_contact.find],
    [tbl_company_contact, "countDocuments", tbl_company_contact.countDocuments],
    [tbl_company_contact, "create", tbl_company_contact.create],
    [tbl_company_contact, "updateMany", tbl_company_contact.updateMany],
    [tbl_company_contact, "findByIdAndUpdate", tbl_company_contact.findByIdAndUpdate],
  ];

  tbl_company.findById = (id) =>
    buildQueryStub(state.companies.find((c) => String(c._id) === String(id)) || null);
  tbl_tpo.findById = () => buildQueryStub(null);
  tbl_audit_log.create = async (entry) => {
    state.auditLogs.push(entry);
    return entry;
  };
  tbl_company_contact.findOne = (filter) =>
    buildQueryStub(state.contacts.find((c) => matchContactFilter(c, filter)) || null);
  tbl_company_contact.findById = (id) =>
    buildQueryStub(state.contacts.find((c) => String(c._id) === String(id)) || null);
  tbl_company_contact.find = (filter) =>
    buildQueryStub(state.contacts.filter((c) => matchContactFilter(c, filter)));
  tbl_company_contact.countDocuments = async (filter) =>
    state.contacts.filter((c) => matchContactFilter(c, filter)).length;
  tbl_company_contact.create = async (input) => {
    const items = Array.isArray(input) ? input : [input];
    const created = items.map((doc) => {
      const first = doc.first_name || "";
      const middle = doc.middle_name || "";
      const last = doc.last_name || "";
      const row = {
        _id: new mongoose.Types.ObjectId().toString(),
        middle_name: "",
        job_title: "",
        designation: "",
        department: "",
        alternate_email: "",
        alternate_phone: "",
        extension: "",
        preferred_communication_method: "Email",
        institute_id: null,
        user_id: null,
        archived_at: null,
        is_deleted: false,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...doc,
        display_name: doc.display_name || [first, middle, last].filter(Boolean).join(" "),
        normalized_name: doc.normalized_name || normalizeContactName(first, middle, last),
        normalized_email: doc.normalized_email || normalizeContactEmail(doc.email || ""),
        normalized_phone: doc.normalized_phone || normalizeContactPhone(doc.phone || ""),
      };
      if (row.is_primary && !row.is_deleted) {
        const conflict = state.contacts.find(
          (c) => String(c.company_id) === String(row.company_id) && c.is_primary && !c.is_deleted,
        );
        if (conflict) {
          const err = new Error("E11000 duplicate key");
          err.code = 11000;
          throw err;
        }
      }
      state.contacts.push(row);
      return row;
    });
    return Array.isArray(input) ? created : created[0];
  };
  tbl_company_contact.updateMany = async (filter, update) => {
    for (const c of state.contacts) {
      if (matchContactFilter(c, filter)) {
        Object.assign(c, update.$set || {});
      }
    }
    return { modifiedCount: 1 };
  };
  tbl_company_contact.findByIdAndUpdate = async (id, update) => {
    const target = state.contacts.find((c) => String(c._id) === String(id));
    if (!target) return null;
    Object.assign(target, update.$set || {}, { updatedAt: new Date() });
    return target;
  };

  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const role = req.headers["x-test-role"];
    const userId = req.headers["x-test-user-id"];
    if (!role) {
      return res.status(401).json({ msg: "Authentication required" });
    }
    req.user = { role, userId };
    return next();
  });
  app.use("/api/companies", CompanyMasterRouter);
  app.use("/api/company-contacts", CompanyContactRouter);
  app.use(errorHandlerMiddleware);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const [obj, key, orig] of backups) {
      obj[key] = orig;
    }
  });

  const api = async (method, urlPath, { role, userId, body } = {}) => {
    const headers = { "content-type": "application/json" };
    if (role) headers["x-test-role"] = role;
    if (userId) headers["x-test-user-id"] = userId;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };

  // 1. Unauthenticated & Student blocked
  assert.equal((await api("GET", `/api/companies/${companyAId}/contacts`)).status, 401);
  assert.equal(
    (await api("GET", `/api/companies/${companyAId}/contacts`, { role: "Student", userId: studentId })).status,
    403,
  );

  // 2. Meta endpoint
  const metaRes = await api("GET", "/api/company-contacts/meta", { role: "Company", userId: companyAId });
  assert.equal(metaRes.status, 200);
  assert.ok(metaRes.json.contact_types.includes("HR"));

  // 3. Create first contact on Company A -> auto primary + user linking audit log
  const c1Res = await api("POST", `/api/companies/${companyAId}/contacts`, {
    role: "Company",
    userId: companyAId,
    body: {
      first_name: "Ananya",
      last_name: "Rao",
      job_title: "Campus Lead (HR)",
      contact_type: "HR",
      email: "Ananya.Rao@Acme.com",
      phone: "+91 98111-22334",
      user_id: linkedUserId,
    },
  });
  assert.equal(c1Res.status, 201);
  const contact1Id = c1Res.json.contact._id;
  assert.equal(c1Res.json.contact.is_primary, true);
  assert.equal(c1Res.json.contact.email, "ananya.rao@acme.com");
  assert.ok(state.auditLogs.some((l) => l.action === "CONTACT_CREATED" && String(l.target_id) === contact1Id));
  assert.ok(state.auditLogs.some((l) => l.action === "CONTACT_LINKED_TO_USER" && String(l.target_id) === contact1Id));

  // 4. Duplicate email & duplicate normalized phone rejected on Company A; same email ALLOWED on Company B
  const dupEmailRes = await api("POST", `/api/companies/${companyAId}/contacts`, {
    role: "Company",
    userId: companyAId,
    body: {
      first_name: "Someone",
      last_name: "Else",
      email: "ananya.rao@acme.com",
      phone: "+91 98111-99999",
    },
  });
  assert.equal(dupEmailRes.status, 400);

  const dupPhoneRes = await api("POST", `/api/companies/${companyAId}/contacts`, {
    role: "Company",
    userId: companyAId,
    body: {
      first_name: "Someone",
      last_name: "PhoneDup",
      email: "other@acme.com",
      phone: "+919811122334",
    },
  });
  assert.equal(dupPhoneRes.status, 400);

  const companyBCreateRes = await api("POST", `/api/companies/${companyBId}/contacts`, {
    role: "Admin",
    userId: adminId,
    body: {
      first_name: "Shared",
      last_name: "Agency",
      email: "ananya.rao@acme.com",
      phone: "+91 98111-22334",
    },
  });
  assert.equal(companyBCreateRes.status, 201);
  const contactBId = companyBCreateRes.json.contact._id;

  // 5. Cross-company IDOR blocked
  assert.equal(
    (
      await api("GET", `/api/company-contacts/${contactBId}`, {
        role: "Company",
        userId: companyAId,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api("PATCH", `/api/company-contacts/${contactBId}`, {
        role: "Company",
        userId: companyAId,
        body: { job_title: "Hacked" },
      })
    ).status,
    403,
  );

  // 6. Mass-assignment & NoSQL operator injection blocked
  assert.equal(
    (
      await api("PATCH", `/api/company-contacts/${contact1Id}`, {
        role: "Company",
        userId: companyAId,
        body: { company_id: companyBId },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api("PATCH", `/api/company-contacts/${contact1Id}`, {
        role: "Company",
        userId: companyAId,
        body: { is_primary: false },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api("POST", `/api/companies/${companyAId}/contacts`, {
        role: "Company",
        userId: companyAId,
        body: { first_name: "X", last_name: "Y", email: "x@acme.com", phone: "9876543219", $where: "1==1" },
      })
    ).status,
    403,
  );

  // 7. Create second contact (non-primary) + atomic primary switch + regex-escaped search
  const c2Res = await api("POST", `/api/companies/${companyAId}/contacts`, {
    role: "Company",
    userId: companyAId,
    body: {
      first_name: "Vikram",
      last_name: "Desai",
      contact_type: "Recruiter",
      email: "vikram@acme.com",
      phone: "+91 98222-33445",
      is_primary: false,
    },
  });
  assert.equal(c2Res.status, 201);
  const contact2Id = c2Res.json.contact._id;
  assert.equal(c2Res.json.contact.is_primary, false);

  const searchParens = await api(
    "GET",
    `/api/companies/${companyAId}/contacts?search=${encodeURIComponent("(HR)")}&sort=a-z`,
    { role: "Company", userId: companyAId },
  );
  assert.equal(searchParens.status, 200);
  assert.equal(searchParens.json.contacts.length, 1);
  assert.equal(searchParens.json.contacts[0]._id, contact1Id);

  const promoteRes = await api("PATCH", `/api/company-contacts/${contact2Id}/primary`, {
    role: "Company",
    userId: companyAId,
  });
  assert.equal(promoteRes.status, 200);
  assert.equal(promoteRes.json.contact.is_primary, true);
  assert.equal(state.contacts.filter((c) => c.company_id === companyAId && c.is_primary).length, 1);
  assert.ok(state.auditLogs.some((l) => l.action === "CONTACT_PRIMARY_CHANGED" && String(l.target_id) === contact2Id));

  // 8. Institutional read-only & cross-institute isolation
  // Tag contact1 with College A institute_id in store to verify institute scoping
  const storedC1 = state.contacts.find((c) => c._id === contact1Id);
  storedC1.institute_id = collegeAId;

  const collegeARead = await api("GET", `/api/companies/${companyAId}/contacts`, {
    role: "College",
    userId: collegeAId,
  });
  assert.equal(collegeARead.status, 200);
  assert.equal(collegeARead.json.contacts.length, 2);

  const collegeBRead = await api("GET", `/api/companies/${companyAId}/contacts`, {
    role: "College",
    userId: collegeBId,
  });
  assert.equal(collegeBRead.status, 200);
  assert.equal(collegeBRead.json.contacts.length, 1); // Only contact2 (global institute_id=null)

  assert.equal(
    (
      await api("GET", `/api/company-contacts/${contact1Id}`, {
        role: "College",
        userId: collegeBId,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api("POST", `/api/companies/${companyAId}/contacts`, {
        role: "University",
        userId: collegeAId,
        body: { first_name: "Bad", last_name: "Write", email: "b@acme.com", phone: "9898989898" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await api("POST", `/api/companies/${companyAId}/contacts`, {
        role: "College",
        userId: collegeAId,
        body: { first_name: "Tpo", last_name: "Contact", email: "tpo.contact@acme.com", phone: "9898989899" },
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await api("GET", `/api/companies/${suspendedCompanyId}/contacts`, {
        role: "College",
        userId: collegeAId,
      })
    ).status,
    404,
  );

  // 9. Primary deactivation / archive guard + replacement handover
  const blockDeactivate = await api("PATCH", `/api/company-contacts/${contact2Id}/status`, {
    role: "Company",
    userId: companyAId,
    body: { status: COMPANY_CONTACT_STATUS.INACTIVE },
  });
  assert.equal(blockDeactivate.status, 400);

  const handoverArchive = await api("DELETE", `/api/company-contacts/${contact2Id}`, {
    role: "Company",
    userId: companyAId,
    body: { replacement_primary_contact_id: contact1Id },
  });
  assert.equal(handoverArchive.status, 200);
  assert.equal(handoverArchive.json.contact.status, COMPANY_CONTACT_STATUS.ARCHIVED);
  assert.equal(handoverArchive.json.contact.is_deleted, true);
  assert.equal(handoverArchive.json.contact.is_primary, false);
  assert.equal(state.contacts.find((c) => c._id === contact1Id).is_primary, true);
  assert.ok(state.auditLogs.some((l) => l.action === "CONTACT_ARCHIVED" && String(l.target_id) === contact2Id));

  // 10. Unlink user_id logs CONTACT_UNLINKED_FROM_USER
  const unlinkRes = await api("PATCH", `/api/company-contacts/${contact1Id}`, {
    role: "Company",
    userId: companyAId,
    body: { user_id: null },
  });
  assert.equal(unlinkRes.status, 200);
  assert.equal(unlinkRes.json.contact.user_id, null);
  assert.ok(state.auditLogs.some((l) => l.action === "CONTACT_UNLINKED_FROM_USER" && String(l.target_id) === contact1Id));

  // 11. Guardrail: zero college_id/collegeId in S2-02 backend files
  const root = path.resolve(import.meta.dirname, "..");
  const filesToScan = [
    path.join(root, "src/modules/companyContacts/companyContact.model.js"),
    path.join(root, "src/modules/companyContacts/companyContact.service.js"),
    path.join(root, "src/modules/companyContacts/companyContact.controller.js"),
    path.join(root, "src/modules/companyContacts/companyContact.validator.js"),
    path.join(root, "src/modules/companyContacts/companyContact.route.js"),
    path.join(root, "src/migrations/005_company_contact_backfill.js"),
  ];
  for (const fp of filesToScan) {
    const content = fs.readFileSync(fp, "utf8");
    assert.equal(/\bcollege_id\b|\bcollegeId\b/.test(content), false, `Forbidden college_id in ${fp}`);
  }
});
