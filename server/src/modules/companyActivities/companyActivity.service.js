import mongoose from "mongoose";
import tbl_audit_log from "../audit/auditLog.model.js";
import tbl_company from "../company/company.model.js";
import tbl_user from "../auth/user.model.js";
import tbl_admin from "../auth/admin.model.js";
import tbl_college from "../college/college.model.js";
import tbl_university from "../university/university.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_company_recruiter from "../companyRecruiters/companyRecruiter.model.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  COMPANY_ACTIVITY_CATEGORIES,
  COMPANY_ACTIVITY_ERROR_CODES,
  COMPANY_ACTIVITY_EVENTS,
  COMPANY_ACTIVITY_VISIBILITY,
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_PERMISSIONS,
} from "../../utils/constants.js";

const ALLOWED_SENSITIVE_STRIP_KEYS = new Set([
  "password",
  "company_password",
  "admin_password",
  "student_password",
  "token",
  "token_hash",
  "secret",
  "ip_address",
  "user_agent",
]);

const sanitizeMetadataObject = (obj) => {
  if (!obj || typeof obj !== "object") return {};
  const clean = {};
  for (const [k, v] of Object.entries(obj)) {
    const lk = k.toLowerCase();
    if (ALLOWED_SENSITIVE_STRIP_KEYS.has(lk) || /^college_?id$/.test(lk)) continue;
    clean[k] = v;
  }
  return clean;
};

const encodeCursor = (doc) => {
  if (!doc) return null;
  const payload = {
    t: new Date(doc.event_timestamp || doc.createdAt).toISOString(),
    c: new Date(doc.createdAt || doc.event_timestamp).toISOString(),
    id: String(doc._id),
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
};

const decodeCursor = (cursorStr) => {
  if (!cursorStr) return null;
  try {
    const parsed = JSON.parse(Buffer.from(String(cursorStr), "base64url").toString("utf8"));
    const t = new Date(parsed.t);
    const c = new Date(parsed.c || parsed.t);
    if (
      Number.isNaN(t.getTime()) ||
      Number.isNaN(c.getTime()) ||
      !mongoose.isValidObjectId(parsed.id)
    ) {
      throw new Error("Malformed cursor payload");
    }
    return { t, c, id: parsed.id };
  } catch {
    throw new BadRequestError(
      "Invalid timeline cursor format",
      COMPANY_ACTIVITY_ERROR_CODES.INVALID_ACTIVITY_QUERY,
    );
  }
};

export const toCompanyActivityDto = (doc, actorMap = new Map()) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  const eventMeta = COMPANY_ACTIVITY_EVENTS[obj.action] || null;
  const actorIdStr = obj.actor_id ? String(obj.actor_id) : "";
  const resolvedActorName =
    actorMap.get(`${obj.actor_role}:${actorIdStr}`) ||
    (obj.actor_role === "System" ? "System" : obj.actor_role || "User");

  return {
    id: obj._id,
    company_id: obj.company_id || obj.new_values?.company_id || obj.target_id,
    institute_id: obj.institute_id || null,
    event_category: obj.event_category || eventMeta?.category || "OTHER",
    event_type: obj.action,
    title: eventMeta?.title || obj.action,
    actor: {
      id: actorIdStr || null,
      role: obj.actor_role || "System",
      name: resolvedActorName,
    },
    target: {
      entity_type: obj.related_entity_type || eventMeta?.entityType || obj.target_model || "",
      entity_id: obj.related_entity_id || obj.target_id || null,
    },
    metadata: {
      changed_fields: Array.isArray(obj.changed_fields) ? obj.changed_fields : [],
      previous: sanitizeMetadataObject(obj.previous_values),
      current: sanitizeMetadataObject(obj.new_values),
    },
    visibility:
      obj.visibility || eventMeta?.defaultVisibility || COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
    event_timestamp: obj.event_timestamp || obj.createdAt || null,
    created_at: obj.createdAt || null,
  };
};

export const createCompanyActivityService = (deps = {}) => {
  const AuditLog = deps.AuditLog || tbl_audit_log;
  const Company = deps.Company || tbl_company;
  const User = deps.User || tbl_user;
  const Admin = deps.Admin || tbl_admin;
  const College = deps.College || tbl_college;
  const University = deps.University || tbl_university;
  const Tpo = deps.Tpo || tbl_tpo;
  const CompanyRecruiter = deps.CompanyRecruiter || tbl_company_recruiter;
  const resolveActorInstitute = deps.resolveActorInstitute;

  const assertValidId = (id, label = "ID") => {
    if (!id || !mongoose.isValidObjectId(id)) {
      throw new BadRequestError(
        `Invalid ${label} format`,
        COMPANY_ACTIVITY_ERROR_CODES.INVALID_ACTIVITY_QUERY,
      );
    }
  };

  const getActorInstituteId = async (actor) => {
    if (typeof resolveActorInstitute === "function") return resolveActorInstitute(actor);
    if (!actor || !actor.role) return null;
    if (actor.role === "College" || actor.role === "University") return String(actor.userId || "");
    if (actor.role === "TPO") {
      const tpo = await Tpo.findById(actor.userId).lean();
      return tpo?.tpo_college_id ? String(tpo.tpo_college_id) : null;
    }
    return null;
  };

  const assertTimelineAccess = async (actor, companyId) => {
    assertValidId(companyId, "companyId");
    if (!actor || !actor.role) {
      throw new UnauthorizedError(
        "Authentication required",
        COMPANY_ACTIVITY_ERROR_CODES.ACTIVITY_ACCESS_DENIED,
      );
    }

    if (["College", "TPO", "University"].includes(actor.role)) {
      const company = await Company.findById(companyId).lean();
      if (
        !company ||
        company.is_deleted ||
        company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE ||
        company.company_verified !== COMPANY_VERIFICATION_STATUS.APPROVED
      ) {
        throw new NotFoundError("Company not found", COMPANY_ACTIVITY_ERROR_CODES.COMPANY_NOT_FOUND);
      }
      const actorInstituteId = await getActorInstituteId(actor);
      return {
        isAdmin: false,
        isInstitutional: true,
        actorInstituteId,
        company,
      };
    }

    if (["Admin", "Company", "Recruiter"].includes(actor.role)) {
      // Historical timeline stays readable by Admin/Company owner even if company is inactive/archived
      if (actor.role === "Company") {
        if (String(actor.userId) !== String(companyId)) {
          throw new UnauthorizedError(
            "Cross-company timeline access denied",
            COMPANY_ACTIVITY_ERROR_CODES.ACTIVITY_ACCESS_DENIED,
          );
        }
        const company = await Company.findById(companyId).lean();
        if (!company || company.is_deleted) {
          throw new NotFoundError("Company not found", COMPANY_ACTIVITY_ERROR_CODES.COMPANY_NOT_FOUND);
        }
        return { isAdmin: false, isInstitutional: false, actorInstituteId: null, company };
      }

      const ctx = await resolveCompanyRecruitmentActor(actor, {
        requestedCompanyId: companyId,
        requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
        mode: "read",
        deps: { Company, User, CompanyRecruiter },
      });

      return {
        isAdmin: ctx.isAdmin,
        isInstitutional: false,
        actorInstituteId: ctx.instituteId || null,
        company: ctx.company,
      };
    }

    throw new UnauthorizedError(
      "Unauthorized role for company activity timeline",
      COMPANY_ACTIVITY_ERROR_CODES.ACTIVITY_ACCESS_DENIED,
    );
  };

  const batchHydrateActors = async (docs) => {
    const groups = {
      Admin: new Set(),
      Company: new Set(),
      Recruiter: new Set(),
      College: new Set(),
      University: new Set(),
      TPO: new Set(),
    };
    for (const d of docs) {
      if (d.actor_id && groups[d.actor_role]) {
        groups[d.actor_role].add(String(d.actor_id));
      }
    }

    const [admins, companies, users, colleges, universities, tpos] = await Promise.all([
      groups.Admin.size > 0 ? Admin.find({ _id: { $in: [...groups.Admin] } }).select("admin_name").lean() : [],
      groups.Company.size > 0 ? Company.find({ _id: { $in: [...groups.Company] } }).select("company_name").lean() : [],
      groups.Recruiter.size > 0 ? User.find({ _id: { $in: [...groups.Recruiter] } }).select("full_name").lean() : [],
      groups.College.size > 0 ? College.find({ _id: { $in: [...groups.College] } }).select("college_name").lean() : [],
      groups.University.size > 0 ? University.find({ _id: { $in: [...groups.University] } }).select("university_name").lean() : [],
      groups.TPO.size > 0 ? Tpo.find({ _id: { $in: [...groups.TPO] } }).select("tpo_name").lean() : [],
    ]);

    const map = new Map();
    for (const a of admins) map.set(`Admin:${a._id}`, a.admin_name || "Admin");
    for (const c of companies) map.set(`Company:${c._id}`, c.company_name || "Company");
    for (const u of users) map.set(`Recruiter:${u._id}`, u.full_name || "Recruiter");
    for (const col of colleges) map.set(`College:${col._id}`, col.college_name || "Institute");
    for (const uni of universities) map.set(`University:${uni._id}`, uni.university_name || "University");
    for (const tpo of tpos) map.set(`TPO:${tpo._id}`, tpo.tpo_name || "TPO");
    return map;
  };

  const getActivityMeta = () => ({
    categories: Object.values(COMPANY_ACTIVITY_CATEGORIES),
    events: Object.entries(COMPANY_ACTIVITY_EVENTS).map(([eventType, info]) => ({
      event_type: eventType,
      category: info.category,
      entity_type: info.entityType,
      title: info.title,
    })),
  });

  const listCompanyActivities = async (actor, companyId, query = {}) => {
    const access = await assertTimelineAccess(actor, companyId);

    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const filter = {
      company_id: access.company._id,
      action: { $in: Object.keys(COMPANY_ACTIVITY_EVENTS) },
    };

    if (access.isInstitutional) {
      filter.visibility = COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE;
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { institute_id: null },
          ...(access.actorInstituteId ? [{ institute_id: access.actorInstituteId }] : []),
        ],
      });
    } else if (access.isAdmin && query.include_audit_only === "true") {
      // Admin may inspect all categories
    } else {
      filter.visibility = {
        $in: [
          COMPANY_ACTIVITY_VISIBILITY.COMPANY_TIMELINE,
          COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
        ],
      };
      if (access.actorInstituteId) {
        filter.$and = filter.$and || [];
        filter.$and.push({
          $or: [{ institute_id: null }, { institute_id: access.actorInstituteId }],
        });
      }
    }

    if (query.event_category) {
      if (!Object.values(COMPANY_ACTIVITY_CATEGORIES).includes(query.event_category)) {
        throw new BadRequestError(
          `Invalid event_category '${query.event_category}'`,
          COMPANY_ACTIVITY_ERROR_CODES.INVALID_ACTIVITY_QUERY,
        );
      }
      filter.event_category = query.event_category;
    }

    if (query.event_type) {
      if (!Object.prototype.hasOwnProperty.call(COMPANY_ACTIVITY_EVENTS, query.event_type)) {
        throw new BadRequestError(
          `Unsupported event_type '${query.event_type}'`,
          COMPANY_ACTIVITY_ERROR_CODES.INVALID_ACTIVITY_QUERY,
        );
      }
      filter.action = query.event_type;
    }

    if (query.actor_id) {
      assertValidId(query.actor_id, "actor_id");
      filter.actor_id = query.actor_id;
    }

    if (query.related_entity_id) {
      assertValidId(query.related_entity_id, "related_entity_id");
      filter.related_entity_id = query.related_entity_id;
    }

    if (query.related_entity_type) {
      filter.related_entity_type = String(query.related_entity_type).trim().slice(0, 60);
    }

    if (query.from || query.to) {
      const fromDate = query.from ? new Date(query.from) : null;
      const toDate = query.to ? new Date(query.to) : null;
      if ((fromDate && Number.isNaN(fromDate.getTime())) || (toDate && Number.isNaN(toDate.getTime()))) {
        throw new BadRequestError(
          "Invalid date range values",
          COMPANY_ACTIVITY_ERROR_CODES.INVALID_ACTIVITY_QUERY,
        );
      }
      if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
        throw new BadRequestError(
          "'from' date cannot be after 'to' date",
          COMPANY_ACTIVITY_ERROR_CODES.INVALID_ACTIVITY_QUERY,
        );
      }
      filter.event_timestamp = {};
      if (fromDate) filter.event_timestamp.$gte = fromDate;
      if (toDate) filter.event_timestamp.$lte = toDate;
    }

    if (query.search) {
      const searchStr = String(query.search).trim().slice(0, 100);
      if (searchStr) {
        const escaped = searchStr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const rx = new RegExp(escaped, "i");
        const matchingActions = Object.entries(COMPANY_ACTIVITY_EVENTS)
          .filter(([k, info]) => rx.test(k) || rx.test(info.title) || rx.test(info.entityType))
          .map(([k]) => k);
        filter.$and = filter.$and || [];
        filter.$and.push({
          $or: [
            { related_entity_type: rx },
            ...(matchingActions.length > 0 ? [{ action: { $in: matchingActions } }] : []),
          ],
        });
      }
    }

    // Count matching history before applying keyset cursor
    const total = await AuditLog.countDocuments(filter);

    const decoded = decodeCursor(query.cursor);
    if (decoded) {
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { event_timestamp: { $lt: decoded.t } },
          { event_timestamp: decoded.t, createdAt: { $lt: decoded.c } },
          { event_timestamp: decoded.t, createdAt: decoded.c, _id: { $lt: decoded.id } },
        ],
      });
    }

    const rows = await AuditLog.find(filter)
      .sort({ event_timestamp: -1, createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean();

    const hasNextPage = rows.length > limit;
    const pageRows = hasNextPage ? rows.slice(0, limit) : rows;
    const nextCursor = hasNextPage && pageRows.length > 0 ? encodeCursor(pageRows[pageRows.length - 1]) : null;

    const actorMap = await batchHydrateActors(pageRows);
    const items = pageRows.map((row) => toCompanyActivityDto(row, actorMap));

    return {
      company: {
        id: access.company._id,
        company_name: access.company.company_name,
        lifecycle_status: access.company.lifecycle_status,
      },
      items,
      pagination: {
        limit,
        total,
        hasNextPage,
        nextCursor,
      },
    };
  };

  const createCompanyActivity = async (actor, companyId, payload = {}) => {
    const access = await assertTimelineAccess(actor, companyId);
    const now = new Date();
    const doc = await AuditLog.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "TPO",
      action: "MANUAL_CRM_ACTIVITY",
      target_id: access.company._id,
      target_model: "Company",
      company_id: access.company._id,
      institute_id: access.actorInstituteId || null,
      event_category: COMPANY_ACTIVITY_CATEGORIES.COMPANY,
      related_entity_type: "Company",
      related_entity_id: access.company._id,
      visibility: COMPANY_ACTIVITY_VISIBILITY.INSTITUTE_TIMELINE,
      event_timestamp: now,
      new_values: {
        activity_type: String(payload.activity_type || "NOTE").toUpperCase(),
        summary: String(payload.summary || "").trim(),
        outcome: payload.outcome ? String(payload.outcome).trim() : "",
        next_followup: payload.next_followup ? new Date(payload.next_followup).toISOString() : null,
      },
    });
    const actorMap = await batchHydrateActors([doc]);
    return toCompanyActivityDto(doc, actorMap);
  };

  return {
    getActivityMeta,
    listCompanyActivities,
    createCompanyActivity,
  };
};

export const companyActivityService = createCompanyActivityService();
