import mongoose from "mongoose";
import cloudinary from "cloudinary";
import { promises as fs } from "fs";
import tbl_company, {
  extractCompanyDomain,
  normalizeCompanyName,
  normalizeRegistrationNumber,
} from "./company.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_interview from "../interview/interview.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import tbl_company_contact from "../companyContacts/companyContact.model.js";
import tbl_company_recruiter from "../companyRecruiters/companyRecruiter.model.js";
import tbl_company_reminder from "../companyReminders/companyReminder.model.js";
import tbl_reminder_notification from "../companyReminders/reminderNotification.model.js";
import tbl_company_hiring_history from "../companyHiringHistory/companyHiringHistory.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import { hashPassword } from "../../utils/passwordUtils.js";
import { isEmailExists } from "../../utils/emailCheck.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  COMPANY_ERROR_CODES,
  COMPANY_LIFECYCLE_ACTIONS,
  COMPANY_LIFECYCLE_TRANSITION_MATRIX,
  COMPANY_MASTER_STATUS,
  COMPANY_SIZES,
  COMPANY_TYPES,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_STATUS,
  REMINDER_DELIVERY_STATUS,
  REMINDER_STATUS,
  normalizeCompanyVerificationStatus,
  STATUS,
} from "../../utils/constants.js";

class LifecycleConflictError extends Error {
  constructor(message, code = COMPANY_ERROR_CODES.CONCURRENT_LIFECYCLE_MODIFICATION) {
    super(message);
    this.name = "LifecycleConflictError";
    this.statusCode = 409;
    this.code = code;
  }
}

const PROTECTED_FIELDS = new Set([
  "_id",
  "role",
  "company_password",
  "normalized_name",
  "normalized_domain",
  "normalized_registration_number",
  "is_deleted",
  "archived_at",
  "archived_by_id",
  "lifecycle_version",
  "lifecycle_reason",
  "lifecycle_updated_at",
  "lifecycle_updated_by_id",
  "lifecycle_updated_by_role",
  "restored_at",
  "restored_by_id",
  "restored_reason",
  "institute_id",
  "created_by_id",
  "updated_by_id",
  "company_logo",
  "company_logoPublicID",
]);

const COMPANY_SELF_EDITABLE_FIELDS = [
  "company_name",
  "display_name",
  "short_name",
  "company_type",
  "industry",
  "sector",
  "description",
  "company_address",
  "company_contact",
  "alternate_contact",
  "company_website",
  "official_domain",
  "registration_number",
  "company_size",
  "founded_year",
  "headquarters",
  "country",
  "state",
  "city",
  "postal_code",
];

const ADMIN_EXTRA_EDITABLE_FIELDS = [
  ...COMPANY_SELF_EDITABLE_FIELDS,
  "company_verified",
  "institute_ids",
];

const LIFECYCLE_TO_LEGACY_STATUS = {
  [COMPANY_MASTER_STATUS.ACTIVE]: STATUS.ACTIVE,
  [COMPANY_MASTER_STATUS.INACTIVE]: STATUS.DEACTIVE,
  [COMPANY_MASTER_STATUS.SUSPENDED]: "Suspended",
  [COMPANY_MASTER_STATUS.ARCHIVED]: STATUS.DEACTIVE,
};

export const ALLOWED_STATUS_TRANSITIONS = Object.freeze({
  [COMPANY_MASTER_STATUS.ACTIVE]: [
    COMPANY_MASTER_STATUS.INACTIVE,
    COMPANY_MASTER_STATUS.SUSPENDED,
    COMPANY_MASTER_STATUS.ARCHIVED,
  ],
  [COMPANY_MASTER_STATUS.INACTIVE]: [
    COMPANY_MASTER_STATUS.ACTIVE,
    COMPANY_MASTER_STATUS.SUSPENDED,
    COMPANY_MASTER_STATUS.ARCHIVED,
  ],
  [COMPANY_MASTER_STATUS.SUSPENDED]: [
    COMPANY_MASTER_STATUS.ACTIVE,
    COMPANY_MASTER_STATUS.INACTIVE,
    COMPANY_MASTER_STATUS.ARCHIVED,
  ],
  [COMPANY_MASTER_STATUS.ARCHIVED]: [],
});

const PUBLIC_SAFE_FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
]);

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const parseMultiValues = (raw) => {
  if (raw === undefined || raw === null || raw === "") return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(",");
  return [
    ...new Set(
      items
        .map((v) => String(v).trim())
        .filter(Boolean)
        .slice(0, 20),
    ),
  ];
};

export const parseDateBoundary = (raw, { endOfDay = false, label = "date" } = {}) => {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(trimmed);
  const parsed = new Date(
    isDateOnly ? `${trimmed}${endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z"}` : trimmed,
  );
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestError(`Invalid ${label} format`, COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
  }
  return parsed;
};

export const COMPANY_SEARCH_SORT_MAP = Object.freeze({
  newest: { createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  "a-z": { company_name: 1, _id: 1 },
  name_asc: { company_name: 1, _id: 1 },
  "z-a": { company_name: -1, _id: -1 },
  name_desc: { company_name: -1, _id: -1 },
  updated_desc: { updatedAt: -1, _id: -1 },
  updated_asc: { updatedAt: 1, _id: 1 },
  lifecycle_asc: { lifecycle_status: 1, company_name: 1, _id: 1 },
});

const sanitizeText = (value, maxLength = 500) => {
  if (typeof value !== "string") return "";
  return value.replace(/[<>]/g, "").trim().slice(0, maxLength);
};

export const validateSafeHttpUrl = (rawUrl, label = "Website URL") => {
  if (rawUrl === undefined || rawUrl === null || String(rawUrl).trim() === "") return "";
  const trimmed = String(rawUrl).trim();
  if (trimmed.length > 500) {
    throw new BadRequestError(
      `${label} must not exceed 500 characters`,
      COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
    );
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new BadRequestError(
      `${label} must be a valid URL`,
      COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
    );
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new BadRequestError(
      `${label} must use http:// or https://`,
      COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
    );
  }
  return parsed.toString();
};

const cleanupTempFile = async (file) => {
  if (file?.path) {
    await fs.unlink(file.path).catch(() => {});
  }
};

export const toCompanyMasterDto = (doc, { includeSensitive = true } = {}) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  delete obj.company_password;

  const base = {
    id: obj._id,
    _id: obj._id,
    company_name: obj.company_name || "",
    display_name: obj.display_name || obj.company_name || "",
    short_name: obj.short_name || "",
    company_type: obj.company_type || "Private",
    industry: obj.industry || "",
    sector: obj.sector || "",
    description: obj.description || "",
    company_website: obj.company_website || "",
    official_domain: obj.official_domain || obj.normalized_domain || "",
    company_logo: obj.company_logo || "",
    company_size: obj.company_size || "",
    founded_year: obj.founded_year ?? null,
    headquarters: obj.headquarters || "",
    country: obj.country || "",
    state: obj.state || "",
    city: obj.city || "",
    company_verified:
      normalizeCompanyVerificationStatus(obj.company_verified) || COMPANY_VERIFICATION_STATUS.PENDING,
    lifecycle_status: obj.lifecycle_status || COMPANY_MASTER_STATUS.ACTIVE,
    lifecycle_version: Number(obj.lifecycle_version || 1),
    lifecycle_reason: obj.lifecycle_reason || "",
    lifecycle_updated_at: obj.lifecycle_updated_at || obj.updatedAt || null,
    lifecycle_updated_by_id: obj.lifecycle_updated_by_id || null,
    company_status: obj.company_status || STATUS.ACTIVE,
    is_deleted: Boolean(obj.is_deleted),
    archived_at: obj.archived_at || null,
    restored_at: obj.restored_at || null,
    institute_id: obj.institute_id || null,
    createdAt: obj.createdAt || null,
    updatedAt: obj.updatedAt || null,
  };

  if (!includeSensitive) {
    return base;
  }

  return {
    ...base,
    company_email: obj.company_email || "",
    company_contact: obj.company_contact || "",
    alternate_contact: obj.alternate_contact || "",
    company_address: obj.company_address || "",
    postal_code: obj.postal_code || "",
    registration_number: obj.registration_number || "",
    institute_ids: Array.isArray(obj.institute_ids) ? obj.institute_ids : [],
    normalized_name: obj.normalized_name || normalizeCompanyName(obj.company_name || ""),
    normalized_domain: obj.normalized_domain || "",
  };
};

export const createCompanyMasterService = (deps = {}) => {
  const Company = deps.Company || tbl_company;
  const Job = deps.Job || tbl_jobpost;
  const Interview = deps.Interview || tbl_interview;
  const Exam = deps.Exam || tbl_exam;
  const AuditLog = deps.AuditLog || tbl_audit_log;
  const CompanyContact = deps.CompanyContact || tbl_company_contact;
  const CompanyRecruiter = deps.CompanyRecruiter || tbl_company_recruiter;
  const CompanyReminder = deps.CompanyReminder || tbl_company_reminder;
  const ReminderNotification = deps.ReminderNotification || tbl_reminder_notification;
  const CompanyHiringHistory = deps.CompanyHiringHistory || tbl_company_hiring_history;
  const Tpo = deps.Tpo || tbl_tpo;
  const resolveActorInstitute = deps.resolveActorInstitute;
  const checkEmailExists = deps.isEmailExists || isEmailExists;
  const hashPwd = deps.hashPassword || hashPassword;
  const uploader = deps.uploader || cloudinary.v2.uploader;

  const assertValidId = (id, label = "company ID") => {
    if (!id || !mongoose.isValidObjectId(id)) {
      throw new BadRequestError(`Invalid ${label} format`, COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
    }
  };

  const assertNoMassAssignment = (payload, actorRole) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new BadRequestError(
        "Request body must be a JSON object",
        COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
      );
    }
    for (const key of Object.keys(payload)) {
      if (/^college_?id$/i.test(key)) {
        throw new BadRequestError(
          "Use canonical institute_id instead of deprecated tenant keys",
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }
      if (key.startsWith("$") || PROTECTED_FIELDS.has(key)) {
        throw new UnauthorizedError(
          `Field '${key}' cannot be modified directly`,
          COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
        );
      }
      if (!["Admin", "TPO", "College"].includes(actorRole) && !COMPANY_SELF_EDITABLE_FIELDS.includes(key)) {
        if (["company_verified", "company_status", "lifecycle_status", "institute_ids"].includes(key)) {
          throw new UnauthorizedError(
            `Only Admin can modify '${key}'`,
            COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
          );
        }
      }
    }
  };

  const assertCompanyUniqueness = async (
    { normalizedName, normalizedDomain, normalizedRegNumber },
    excludeCompanyId = null,
  ) => {
    const orClauses = [];
    if (normalizedName) orClauses.push({ normalized_name: normalizedName });
    if (normalizedRegNumber) orClauses.push({ normalized_registration_number: normalizedRegNumber });
    if (normalizedDomain && !PUBLIC_SAFE_FREE_EMAIL_DOMAINS.has(normalizedDomain)) {
      orClauses.push({ normalized_domain: normalizedDomain });
    }
    if (orClauses.length === 0) return;

    const filter = {
      is_deleted: { $ne: true },
      $or: orClauses,
    };
    if (excludeCompanyId) {
      filter._id = { $ne: excludeCompanyId };
    }

    const existing = await Company.findOne(filter).lean();
    if (!existing) return;

    if (normalizedName && existing.normalized_name === normalizedName) {
      throw new BadRequestError(
        "A company with this canonical name already exists",
        COMPANY_ERROR_CODES.COMPANY_ALREADY_EXISTS,
      );
    }
    if (
      normalizedRegNumber &&
      existing.normalized_registration_number === normalizedRegNumber
    ) {
      throw new BadRequestError(
        "A company with this registration number already exists",
        COMPANY_ERROR_CODES.COMPANY_ALREADY_EXISTS,
      );
    }
    if (normalizedDomain && existing.normalized_domain === normalizedDomain) {
      throw new BadRequestError(
        "A company with this official domain already exists",
        COMPANY_ERROR_CODES.COMPANY_ALREADY_EXISTS,
      );
    }
  };

  const normalizeAndValidateInput = (payload, { isCreate = false } = {}) => {
    const clean = {};
    if (isCreate || payload.company_name !== undefined) {
      const name = sanitizeText(payload.company_name, 160);
      if (!name || name.length < 2) {
        throw new BadRequestError(
          "company_name must be between 2 and 160 characters",
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }
      clean.company_name = name;
      clean.normalized_name = normalizeCompanyName(name);
    }

    if (payload.display_name !== undefined) {
      clean.display_name = sanitizeText(payload.display_name, 160);
    } else if (isCreate && clean.company_name) {
      clean.display_name = clean.company_name;
    }

    if (payload.short_name !== undefined) {
      clean.short_name = sanitizeText(payload.short_name, 40);
    }

    if (payload.company_type !== undefined) {
      if (!COMPANY_TYPES.includes(payload.company_type)) {
        throw new BadRequestError(
          `company_type must be one of: ${COMPANY_TYPES.join(", ")}`,
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }
      clean.company_type = payload.company_type;
    }

    for (const [key, max] of [
      ["industry", 100],
      ["sector", 100],
      ["description", 3000],
      ["company_address", 500],
      ["company_contact", 30],
      ["alternate_contact", 120],
      ["headquarters", 160],
      ["country", 80],
      ["state", 80],
      ["city", 80],
      ["postal_code", 20],
    ]) {
      if (payload[key] !== undefined) {
        clean[key] = sanitizeText(String(payload[key] ?? ""), max);
      }
    }

    if (payload.company_website !== undefined) {
      clean.company_website = validateSafeHttpUrl(payload.company_website, "company_website");
    }

    if (payload.official_domain !== undefined) {
      const extracted = extractCompanyDomain(String(payload.official_domain || ""));
      if (String(payload.official_domain || "").trim() && !extracted) {
        throw new BadRequestError(
          "Invalid official_domain format",
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }
      clean.official_domain = extracted;
      clean.normalized_domain = extracted || undefined;
    } else if (clean.company_website) {
      const websiteDomain = extractCompanyDomain(clean.company_website);
      if (websiteDomain) {
        clean.official_domain = websiteDomain;
        clean.normalized_domain = websiteDomain;
      }
    }

    if (payload.registration_number !== undefined) {
      const reg = sanitizeText(payload.registration_number, 80);
      clean.registration_number = reg;
      clean.normalized_registration_number = reg
        ? normalizeRegistrationNumber(reg)
        : undefined;
    }

    if (payload.company_size !== undefined) {
      const size = String(payload.company_size || "").trim();
      if (size && !COMPANY_SIZES.includes(size)) {
        throw new BadRequestError(
          `company_size must be one of: ${COMPANY_SIZES.join(", ")}`,
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }
      clean.company_size = size;
    }

    if (payload.founded_year !== undefined && payload.founded_year !== "" && payload.founded_year !== null) {
      const year = Number(payload.founded_year);
      const maxYear = new Date().getFullYear();
      if (!Number.isInteger(year) || year < 1800 || year > maxYear) {
        throw new BadRequestError(
          `founded_year must be an integer between 1800 and ${maxYear}`,
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }
      clean.founded_year = year;
    } else if (payload.founded_year === null || payload.founded_year === "") {
      clean.founded_year = null;
    }

    if (payload.institute_ids !== undefined) {
      if (!Array.isArray(payload.institute_ids)) {
        throw new BadRequestError(
          "institute_ids must be an array",
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }
      const validIds = [...new Set(payload.institute_ids.map((v) => String(v).trim()).filter(Boolean))];
      for (const instId of validIds) {
        assertValidId(instId, "instituteId");
      }
      clean.institute_ids = validIds;
    }

    return clean;
  };

  const createCompanyMaster = async (actor, payload, file = null, reqMeta = {}) => {
    if (!actor || !["Admin", "TPO", "College"].includes(actor.role)) {
      await cleanupTempFile(file);
      throw new UnauthorizedError(
        "Only Admin, TPO, or College can create canonical companies via /api/companies",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    let uploadedPublicId = null;
    try {
      assertNoMassAssignment(payload, actor.role);

      const rawEmail = String(payload.company_email || "").trim().toLowerCase();
      if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
        throw new BadRequestError(
          "A valid company_email is required",
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }

      const emailTaken = await checkEmailExists(rawEmail);
      if (emailTaken) {
        throw new BadRequestError(
          "Email is already registered on this platform",
          COMPANY_ERROR_CODES.COMPANY_ALREADY_EXISTS,
        );
      }

      const rawPassword = String(payload.company_password_initial || payload.password || "Welcome@123");
      if (rawPassword.length < 6) {
        throw new BadRequestError(
          "Initial password must be at least 6 characters",
          COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
        );
      }

      const clean = normalizeAndValidateInput(payload, { isCreate: true });
      await assertCompanyUniqueness({
        normalizedName: clean.normalized_name,
        normalizedDomain: clean.normalized_domain,
        normalizedRegNumber: clean.normalized_registration_number,
      });

      const verifiedStatus = payload.company_verified
        ? normalizeCompanyVerificationStatus(payload.company_verified)
        : COMPANY_VERIFICATION_STATUS.APPROVED;

      const createDoc = {
        ...clean,
        company_email: rawEmail,
        company_password: await hashPwd(rawPassword),
        role: "Company",
        company_verified: Object.values(COMPANY_VERIFICATION_STATUS).includes(verifiedStatus)
          ? verifiedStatus
          : COMPANY_VERIFICATION_STATUS.APPROVED,
        lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE,
        company_status: STATUS.ACTIVE,
        is_deleted: false,
        created_by_id: actor.userId,
        updated_by_id: actor.userId,
      };

      if (file) {
        const res = await uploader.upload(file.path);
        await cleanupTempFile(file);
        createDoc.company_logo = res.secure_url;
        createDoc.company_logoPublicID = res.public_id;
        uploadedPublicId = res.public_id;
      }

      const created = await Company.create(createDoc);

      await recordAuditLog(
        {
          actorId: actor.userId,
          actorRole: actor.role,
          targetUserId: created._id,
          targetModel: "tbl_company",
          targetId: created._id,
          action: "CREATE_COMPANY_MASTER",
          changedFields: Object.keys(clean),
          newValues: {
            company_name: created.company_name,
            company_type: created.company_type,
            lifecycle_status: created.lifecycle_status,
          },
          ipAddress: reqMeta.ip || "",
          userAgent: reqMeta.userAgent || "",
        },
        AuditLog,
      );

      return { company: toCompanyMasterDto(created, { includeSensitive: true }) };
    } catch (error) {
      await cleanupTempFile(file);
      if (uploadedPublicId) {
        await uploader.destroy(uploadedPublicId).catch(() => {});
      }
      throw error;
    }
  };

  const resolveDistinctCompanyIds = async (Model, filter, fieldName = "company_id") => {
    if (!Model) return [];
    if (typeof Model.distinct === "function") {
      const ids = await Model.distinct(fieldName, filter);
      return ids.filter(Boolean).map(String);
    }
    const rows = await Model.find(filter).select(fieldName).lean();
    return [...new Set(rows.map((r) => r?.[fieldName]).filter(Boolean).map(String))];
  };

  const computeCompanyRelevanceScore = (doc, rawSearch) => {
    const normSearch = normalizeCompanyName(rawSearch);
    const normDocName = normalizeCompanyName(doc.company_name || doc.normalized_name || "");
    const normDisplay = normalizeCompanyName(doc.display_name || "");
    const lowerSearch = rawSearch.toLowerCase();
    const regNum = String(doc.normalized_registration_number || "").toLowerCase();
    const domain = String(doc.normalized_domain || doc.official_domain || "").toLowerCase();

    if (String(doc._id) === rawSearch || (regNum && regNum === lowerSearch)) return 100;
    if (normDocName === normSearch || normDisplay === normSearch) return 90;
    if (normDocName.startsWith(normSearch) || normDisplay.startsWith(normSearch)) return 75;
    if (domain === lowerSearch || domain.startsWith(lowerSearch)) return 65;
    if (normDocName.includes(normSearch)) return 50;
    return 25;
  };

  const listCompanies = async (actor, query = {}) => {
    if (!actor || !["Admin", "College", "TPO", "University", "Student"].includes(actor.role)) {
      throw new UnauthorizedError(
        "Unauthorized to list companies",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    if (query && typeof query === "object") {
      for (const [k, v] of Object.entries(query)) {
        if (k.startsWith("$") || k.includes(".")) {
          throw new BadRequestError(
            `Disallowed query key '${k}'`,
            COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
          );
        }
        if (/^college_?id$/i.test(k)) {
          throw new BadRequestError(
            "Use canonical institute_id instead of deprecated tenant keys",
            COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
          );
        }
        if (v && typeof v === "object" && !Array.isArray(v)) {
          throw new BadRequestError(
            `Invalid query parameter object for '${k}'`,
            COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
          );
        }
      }
    }

    const page = Math.max(1, Number(query.page) || 1);
    const parsedLimit = Number(query.limit);
    if (query.limit !== undefined && (Number.isNaN(parsedLimit) || parsedLimit < 1 || parsedLimit > 50)) {
      throw new BadRequestError("limit must be between 1 and 50", COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
    }
    const limit = Math.min(50, Math.max(1, parsedLimit || 20));

    if (query.sort && query.sort !== "relevance" && !COMPANY_SEARCH_SORT_MAP[query.sort]) {
      throw new BadRequestError("Unsupported sort option", COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
    }

    const hasRelationFilters =
      query.has_contact !== undefined ||
      query.has_recruiter !== undefined ||
      query.has_primary_recruiter !== undefined ||
      query.has_hiring_history !== undefined ||
      query.has_followup !== undefined ||
      Boolean(query.followup_status);

    if (actor.role === "Student" && hasRelationFilters) {
      throw new UnauthorizedError(
        "Students cannot filter companies by internal recruiter, contact, or follow-up metadata",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    const filter = {};
    const includeArchived = actor.role === "Admin" && query.include_archived === "true";
    if (!includeArchived) {
      filter.is_deleted = { $ne: true };
    }

    let actorInstituteId = null;
    if (actor.role !== "Admin") {
      filter.lifecycle_status = COMPANY_MASTER_STATUS.ACTIVE;
      filter.company_verified = COMPANY_VERIFICATION_STATUS.APPROVED;
      if (["College", "TPO", "University"].includes(actor.role)) {
        actorInstituteId = await getActorInstituteId(actor);
        if (query.institute_id && String(query.institute_id) !== String(actorInstituteId)) {
          throw new UnauthorizedError(
            "Cross-institute company search denied",
            COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
          );
        }
        if (actorInstituteId && mongoose.isValidObjectId(actorInstituteId)) {
          filter.$and = filter.$and || [];
          filter.$and.push({
            $or: [
              { institute_id: actorInstituteId },
              { institute_ids: actorInstituteId },
              {
                $and: [
                  { $or: [{ institute_id: null }, { institute_id: { $exists: false } }] },
                  { $or: [{ institute_ids: { $size: 0 } }, { institute_ids: { $exists: false } }] },
                ],
              },
            ],
          });
        }
      }
    } else {
      const requestedStatuses = parseMultiValues(query.lifecycle_status);
      if (requestedStatuses.length === 1) {
        if (!Object.values(COMPANY_MASTER_STATUS).includes(requestedStatuses[0])) {
          throw new BadRequestError("Invalid lifecycle_status", COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
        }
        filter.lifecycle_status = requestedStatuses[0];
      } else if (requestedStatuses.length > 1) {
        for (const s of requestedStatuses) {
          if (!Object.values(COMPANY_MASTER_STATUS).includes(s)) {
            throw new BadRequestError(`Invalid lifecycle_status '${s}'`, COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
          }
        }
        filter.lifecycle_status = { $in: requestedStatuses };
      }

      const requestedVerifications = parseMultiValues(query.company_verified).map((v) =>
        normalizeCompanyVerificationStatus(v),
      );
      if (requestedVerifications.length === 1) {
        filter.company_verified = requestedVerifications[0];
      } else if (requestedVerifications.length > 1) {
        filter.company_verified = { $in: requestedVerifications };
      }

      if (query.institute_id) {
        assertValidId(query.institute_id, "institute_id");
        filter.$and = filter.$and || [];
        filter.$and.push({
          $or: [{ institute_id: query.institute_id }, { institute_ids: query.institute_id }],
        });
      }
    }

    if (query.company_id) {
      assertValidId(query.company_id, "company_id");
      filter._id = query.company_id;
    }

    const requestedTypes = parseMultiValues(query.company_type);
    if (requestedTypes.length === 1) {
      if (!COMPANY_TYPES.includes(requestedTypes[0])) {
        throw new BadRequestError("Invalid company_type", COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
      }
      filter.company_type = requestedTypes[0];
    } else if (requestedTypes.length > 1) {
      for (const t of requestedTypes) {
        if (!COMPANY_TYPES.includes(t)) {
          throw new BadRequestError(`Invalid company_type '${t}'`, COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
        }
      }
      filter.company_type = { $in: requestedTypes };
    }

    const requestedIndustries = parseMultiValues(query.industry);
    if (requestedIndustries.length === 1) {
      filter.industry = { $regex: escapeRegex(requestedIndustries[0]), $options: "i" };
    } else if (requestedIndustries.length > 1) {
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: requestedIndustries.map((ind) => ({
          industry: { $regex: escapeRegex(ind), $options: "i" },
        })),
      });
    }

    if (query.city) {
      filter.city = { $regex: escapeRegex(String(query.city).trim()), $options: "i" };
    }
    if (query.state) {
      filter.state = { $regex: escapeRegex(String(query.state).trim()), $options: "i" };
    }
    if (query.country) {
      filter.country = { $regex: escapeRegex(String(query.country).trim()), $options: "i" };
    }
    if (query.location) {
      const locRegex = { $regex: escapeRegex(String(query.location).trim()), $options: "i" };
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [{ city: locRegex }, { state: locRegex }, { country: locRegex }, { headquarters: locRegex }],
      });
    }

    const createdFrom = parseDateBoundary(query.created_from, { endOfDay: false, label: "created_from" });
    const createdTo = parseDateBoundary(query.created_to, { endOfDay: true, label: "created_to" });
    if (createdFrom && createdTo && createdFrom.getTime() > createdTo.getTime()) {
      throw new BadRequestError("created_from must be <= created_to", COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
    }
    if (createdFrom || createdTo) {
      filter.createdAt = {
        ...(createdFrom ? { $gte: createdFrom } : {}),
        ...(createdTo ? { $lte: createdTo } : {}),
      };
    }

    const updatedFrom = parseDateBoundary(query.updated_from, { endOfDay: false, label: "updated_from" });
    const updatedTo = parseDateBoundary(query.updated_to, { endOfDay: true, label: "updated_to" });
    if (updatedFrom && updatedTo && updatedFrom.getTime() > updatedTo.getTime()) {
      throw new BadRequestError("updated_from must be <= updated_to", COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
    }
    if (updatedFrom || updatedTo) {
      filter.updatedAt = {
        ...(updatedFrom ? { $gte: updatedFrom } : {}),
        ...(updatedTo ? { $lte: updatedTo } : {}),
      };
    }

    const searchStr = typeof query.search === "string" ? query.search.replace(/\s+/g, " ").trim() : "";
    if (searchStr.length > 120) {
      throw new BadRequestError("search query cannot exceed 120 characters", COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
    }
    if (searchStr) {
      const regex = { $regex: escapeRegex(searchStr), $options: "i" };
      const normQuery = normalizeCompanyName(searchStr);
      const searchClauses = [
        { company_name: regex },
        { display_name: regex },
        { short_name: regex },
        { normalized_name: normQuery },
        { normalized_name: { $regex: `^${escapeRegex(normQuery)}`, $options: "i" } },
        { industry: regex },
        { official_domain: regex },
        { normalized_domain: { $regex: escapeRegex(searchStr.toLowerCase()), $options: "i" } },
        { city: regex },
        { state: regex },
        { country: regex },
        { headquarters: regex },
      ];
      if (actor.role !== "Student") {
        searchClauses.push({ normalized_registration_number: normalizeRegistrationNumber(searchStr) });
        if (mongoose.isValidObjectId(searchStr)) {
          searchClauses.push({ _id: searchStr });
        }
      }
      filter.$and = filter.$and || [];
      filter.$and.push({ $or: searchClauses });
    }

    // DB-level relationship intersection / exclusion (strictly institute-scoped for College/TPO/University)
    const relInstFilter = actorInstituteId ? { institute_id: actorInstituteId } : {};
    let requiredIdSets = [];
    const excludedIds = new Set();

    if (query.has_contact === "true" || query.has_contact === "false") {
      const ids = await resolveDistinctCompanyIds(CompanyContact, {
        is_deleted: { $ne: true },
        ...relInstFilter,
      });
      if (query.has_contact === "true") requiredIdSets.push(new Set(ids));
      else ids.forEach((id) => excludedIds.add(id));
    }

    if (query.has_recruiter === "true" || query.has_recruiter === "false") {
      const ids = await resolveDistinctCompanyIds(CompanyRecruiter, {
        status: RECRUITER_STATUS.ACTIVE,
        is_deleted: { $ne: true },
        ...relInstFilter,
      });
      if (query.has_recruiter === "true") requiredIdSets.push(new Set(ids));
      else ids.forEach((id) => excludedIds.add(id));
    }

    if (query.has_primary_recruiter === "true" || query.has_primary_recruiter === "false") {
      const ids = await resolveDistinctCompanyIds(CompanyRecruiter, {
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: true,
        is_deleted: { $ne: true },
        ...relInstFilter,
      });
      if (query.has_primary_recruiter === "true") requiredIdSets.push(new Set(ids));
      else ids.forEach((id) => excludedIds.add(id));
    }

    if (query.has_hiring_history === "true" || query.has_hiring_history === "false") {
      const ids = await resolveDistinctCompanyIds(CompanyHiringHistory, {
        is_archived: { $ne: true },
        ...relInstFilter,
      });
      if (query.has_hiring_history === "true") requiredIdSets.push(new Set(ids));
      else ids.forEach((id) => excludedIds.add(id));
    }

    if (query.has_followup === "true" || query.has_followup === "false" || query.followup_status) {
      const remFilter = {
        status: REMINDER_STATUS.PENDING,
        is_deleted: { $ne: true },
        ...relInstFilter,
      };
      const now = new Date();
      if (query.followup_status === "OVERDUE") remFilter.due_at = { $lt: now };
      else if (query.followup_status === "UPCOMING") remFilter.due_at = { $gte: now };

      const ids = await resolveDistinctCompanyIds(CompanyReminder, remFilter);
      if (query.has_followup === "false" && !query.followup_status) {
        ids.forEach((id) => excludedIds.add(id));
      } else {
        requiredIdSets.push(new Set(ids));
      }
    }

    let emptyByIntersection = false;
    if (requiredIdSets.length > 0) {
      let intersected = [...requiredIdSets[0]];
      for (let i = 1; i < requiredIdSets.length; i += 1) {
        intersected = intersected.filter((id) => requiredIdSets[i].has(id));
      }
      intersected = intersected.filter((id) => !excludedIds.has(id));
      if (intersected.length === 0) {
        emptyByIntersection = true;
      } else {
        filter.$and = filter.$and || [];
        filter.$and.push({ _id: { $in: intersected } });
      }
    } else if (excludedIds.size > 0) {
      filter.$and = filter.$and || [];
      filter.$and.push({ _id: { $nin: [...excludedIds] } });
    }

    const effectiveSortKey = query.sort || (searchStr ? "relevance" : "newest");
    const useRelevanceSort = effectiveSortKey === "relevance" && Boolean(searchStr);
    const sortSpec = COMPANY_SEARCH_SORT_MAP[effectiveSortKey] || { createdAt: -1, _id: -1 };
    const includeSensitive = actor.role === "Admin";

    let rows = [];
    let total = 0;
    if (!emptyByIntersection) {
      if (useRelevanceSort) {
        const [allMatches, matchCount] = await Promise.all([
          Company.find(filter)
            .select("-company_password")
            .sort({ createdAt: -1, _id: -1 })
            .limit(200)
            .lean(),
          Company.countDocuments(filter),
        ]);
        allMatches.sort((a, b) => {
          const diff =
            computeCompanyRelevanceScore(b, searchStr) -
            computeCompanyRelevanceScore(a, searchStr);
          if (diff !== 0) return diff;
          return String(b._id).localeCompare(String(a._id));
        });
        total = matchCount;
        rows = allMatches.slice((page - 1) * limit, page * limit);
      } else {
        const [pagedRows, totalCount] = await Promise.all([
          Company.find(filter)
            .select("-company_password")
            .sort(sortSpec)
            .skip((page - 1) * limit)
            .limit(limit)
            .lean(),
          Company.countDocuments(filter),
        ]);
        rows = pagedRows;
        total = totalCount;
      }
    }

    // Scoped facets ONLY for Admin (prevents unauthorized count enumeration)
    let facets = null;
    if (actor.role === "Admin" && query.include_facets === "true") {
      if (typeof Company.aggregate === "function") {
        const agg = await Company.aggregate([
          { $group: { _id: "$lifecycle_status", count: { $sum: 1 } } },
        ]);
        const counts = { Active: 0, Inactive: 0, Suspended: 0, Archived: 0 };
        for (const row of agg) {
          if (row._id && Object.prototype.hasOwnProperty.call(counts, row._id)) {
            counts[row._id] = row.count;
          }
        }
        facets = { lifecycle_counts: counts };
      } else {
        const [actC, inactC, suspC, archC] = await Promise.all([
          Company.countDocuments({ lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE, is_deleted: { $ne: true } }),
          Company.countDocuments({ lifecycle_status: COMPANY_MASTER_STATUS.INACTIVE, is_deleted: { $ne: true } }),
          Company.countDocuments({ lifecycle_status: COMPANY_MASTER_STATUS.SUSPENDED, is_deleted: { $ne: true } }),
          Company.countDocuments({ lifecycle_status: COMPANY_MASTER_STATUS.ARCHIVED }),
        ]);
        facets = {
          lifecycle_counts: {
            Active: actC,
            Inactive: inactC,
            Suspended: suspC,
            Archived: archC,
          },
        };
      }
    }

    return {
      companies: rows.map((row) => toCompanyMasterDto(row, { includeSensitive })),
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit) || 1,
      },
      sort: effectiveSortKey,
      applied_filters: {
        search: searchStr,
        company_type: requestedTypes,
        industry: requestedIndustries,
        lifecycle_status: actor.role === "Admin" ? parseMultiValues(query.lifecycle_status) : [COMPANY_MASTER_STATUS.ACTIVE],
        city: query.city ? String(query.city).trim() : "",
        location: query.location ? String(query.location).trim() : "",
      },
      ...(facets ? { facets } : {}),
    };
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

  const assertCompanyInstituteAccess = async (actor, company) => {
    if (!["College", "TPO", "University"].includes(actor?.role)) return null;
    const actorInstituteId = await getActorInstituteId(actor);
    if (!actorInstituteId || !mongoose.isValidObjectId(actorInstituteId)) {
      throw new UnauthorizedError(
        "No institute context bound to this account",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }
    const hasPrimaryInst = Boolean(company?.institute_id);
    const hasInstList = Array.isArray(company?.institute_ids) && company.institute_ids.length > 0;
    if (hasPrimaryInst || hasInstList) {
      const matchesPrimary = hasPrimaryInst && String(company.institute_id) === actorInstituteId;
      const matchesList =
        hasInstList && company.institute_ids.some((id) => String(id) === actorInstituteId);
      if (!matchesPrimary && !matchesList) {
        throw new UnauthorizedError(
          "Cross-institute company access denied",
          COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
        );
      }
    }
    return actorInstituteId;
  };

  const getCompanyById = async (actor, companyId) => {
    if (!actor || !actor.role) {
      throw new UnauthorizedError("Authentication required", COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED);
    }
    assertValidId(companyId);

    if (actor.role === "Company" && String(actor.userId) !== String(companyId)) {
      throw new UnauthorizedError(
        "Companies can only access their own master record",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    if (actor.role === "Recruiter") {
      await resolveCompanyRecruitmentActor(actor, {
        requestedCompanyId: String(companyId),
        requiredPermission: "VIEW_COMPANY_RECRUITMENT",
        mode: "read",
      });
    }

    const company = await Company.findById(companyId).select("-company_password").lean();
    if (!company || (company.is_deleted && actor.role !== "Admin")) {
      throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    await assertCompanyInstituteAccess(actor, company);

    if (
      ["Student", "College", "TPO", "University"].includes(actor.role) &&
      (company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE ||
        company.company_verified !== COMPANY_VERIFICATION_STATUS.APPROVED)
    ) {
      throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    const includeSensitive =
      actor.role === "Admin" || (actor.role === "Company" && String(actor.userId) === String(companyId));

    return {
      company: toCompanyMasterDto(company, { includeSensitive }),
    };
  };

  const updateCompanyMaster = async (actor, companyId, payload, file = null, reqMeta = {}) => {
    let newLogoPublicId = null;
    try {
      assertValidId(companyId);
      if (!actor || !["Admin", "Company", "TPO", "College"].includes(actor.role)) {
        throw new UnauthorizedError("Unauthorized to update company", COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED);
      }
      if (actor.role === "Company" && String(actor.userId) !== String(companyId)) {
        throw new UnauthorizedError(
          "Cannot modify another company's master record",
          COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
        );
      }

      assertNoMassAssignment(payload, actor.role);

      const existing = await Company.findById(companyId);
      if (!existing || existing.is_deleted) {
        throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
      }

      if (existing.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED) {
        throw new BadRequestError(
          "Archived companies cannot be modified",
          COMPANY_ERROR_CODES.INVALID_STATUS_TRANSITION,
        );
      }

      const updates = normalizeAndValidateInput(payload, { isCreate: false });
      if (actor.role === "Admin" && payload.company_verified !== undefined) {
        const canonicalVer = normalizeCompanyVerificationStatus(payload.company_verified);
        if (!Object.values(COMPANY_VERIFICATION_STATUS).includes(canonicalVer)) {
          throw new BadRequestError("Invalid company_verified status", COMPANY_ERROR_CODES.INVALID_COMPANY_DATA);
        }
        updates.company_verified = canonicalVer;
      }

      await assertCompanyUniqueness(
        {
          normalizedName: updates.normalized_name,
          normalizedDomain: updates.normalized_domain,
          normalizedRegNumber: updates.normalized_registration_number,
        },
        companyId,
      );

      updates.updated_by_id = actor.userId;

      const oldLogoPublicId = existing.company_logoPublicID;
      if (file) {
        const res = await uploader.upload(file.path);
        await cleanupTempFile(file);
        updates.company_logo = res.secure_url;
        updates.company_logoPublicID = res.public_id;
        newLogoPublicId = res.public_id;
      }

      const updated = await Company.findByIdAndUpdate(
        companyId,
        { $set: updates },
        { new: true, runValidators: true },
      );

      if (file && oldLogoPublicId) {
        await uploader.destroy(oldLogoPublicId).catch(() => {});
      }

      await recordAuditLog(
        {
          actorId: actor.userId,
          actorRole: actor.role,
          targetUserId: updated._id,
          targetModel: "tbl_company",
          targetId: updated._id,
          action: "UPDATE_COMPANY_MASTER",
          changedFields: Object.keys(updates).filter((k) => k !== "updated_by_id"),
          previousValues: {
            company_name: existing.company_name,
            company_verified: existing.company_verified,
          },
          newValues: {
            company_name: updated.company_name,
            company_verified: updated.company_verified,
          },
          ipAddress: reqMeta.ip || "",
          userAgent: reqMeta.userAgent || "",
        },
        AuditLog,
      );

      return { company: toCompanyMasterDto(updated, { includeSensitive: true }) };
    } catch (error) {
      await cleanupTempFile(file);
      if (newLogoPublicId) {
        await uploader.destroy(newLogoPublicId).catch(() => {});
      }
      throw error;
    }
  };

  const changeCompanyLifecycleStatus = async (actor, companyId, nextStatus, reqMeta = {}) => {
    if (!actor || actor.role !== "Admin") {
      throw new UnauthorizedError(
        "Only platform Admin can change company lifecycle status",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }
    assertValidId(companyId);

    if (!Object.values(COMPANY_MASTER_STATUS).includes(nextStatus)) {
      throw new BadRequestError(
        `Invalid status. Allowed: ${Object.values(COMPANY_MASTER_STATUS).join(", ")}`,
        COMPANY_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    const existing = await Company.findById(companyId);
    if (!existing) {
      throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    const current = existing.lifecycle_status || COMPANY_MASTER_STATUS.ACTIVE;
    const currentVersion = Number(existing.lifecycle_version || 1);
    if (current === nextStatus) {
      return { company: toCompanyMasterDto(existing, { includeSensitive: true }) };
    }

    const allowedNext = ALLOWED_STATUS_TRANSITIONS[current] || [];
    if (!allowedNext.includes(nextStatus)) {
      throw new BadRequestError(
        `Cannot transition company from '${current}' to '${nextStatus}'`,
        COMPANY_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    const now = new Date();
    const updates = {
      lifecycle_status: nextStatus,
      company_status: LIFECYCLE_TO_LEGACY_STATUS[nextStatus] || STATUS.DEACTIVE,
      lifecycle_updated_at: now,
      lifecycle_updated_by_id: actor.userId,
      lifecycle_updated_by_role: actor.role,
      lifecycle_reason: sanitizeText(reqMeta.reason || "", 500),
      updated_by_id: actor.userId,
    };

    if (nextStatus === COMPANY_MASTER_STATUS.ARCHIVED) {
      updates.is_deleted = true;
      updates.archived_at = now;
      updates.archived_by_id = actor.userId;
    }

    const updated =
      typeof Company.findOneAndUpdate === "function"
        ? await Company.findOneAndUpdate(
            {
              _id: companyId,
              lifecycle_status: current,
              $or: [{ lifecycle_version: currentVersion }, { lifecycle_version: { $exists: false } }],
            },
            { $set: updates, $inc: { lifecycle_version: 1 } },
            { new: true },
          )
        : await Company.findByIdAndUpdate(
            companyId,
            { $set: { ...updates, lifecycle_version: currentVersion + 1 } },
            { new: true },
          );

    if (!updated) {
      throw new LifecycleConflictError(
        "Company lifecycle state was modified concurrently; please refresh and retry",
      );
    }

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: updated._id,
        targetModel: "tbl_company",
        targetId: updated._id,
        companyId: updated._id,
        instituteId: updated.institute_id || updated.institute_ids?.[0] || null,
        action:
          nextStatus === COMPANY_MASTER_STATUS.ARCHIVED
            ? "ARCHIVE_COMPANY_MASTER"
            : "UPDATE_COMPANY_STATUS",
        changedFields: ["lifecycle_status", "company_status", "lifecycle_version"],
        previousValues: { lifecycle_status: current, lifecycle_version: currentVersion },
        newValues: {
          lifecycle_status: nextStatus,
          lifecycle_version: updated.lifecycle_version || currentVersion + 1,
          ...(updates.lifecycle_reason ? { reason: updates.lifecycle_reason } : {}),
        },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    return { company: toCompanyMasterDto(updated, { includeSensitive: true }) };
  };

  const computeAvailableLifecycleActions = (company, actorRole) => {
    const current = company.lifecycle_status || COMPANY_MASTER_STATUS.ACTIVE;
    const verifiedStatus = normalizeCompanyVerificationStatus(company.company_verified);
    const actions = [];

    for (const [actionKey, rule] of Object.entries(COMPANY_LIFECYCLE_TRANSITION_MATRIX)) {
      if (!rule.fromStates.includes(current)) continue;
      if (!rule.allowedRoles.includes(actorRole)) continue;
      if (rule.adminOnlyFromStates.includes(current) && actorRole !== "Admin") continue;
      if (
        actionKey === COMPANY_LIFECYCLE_ACTIONS.ACTIVATE &&
        verifiedStatus === COMPANY_VERIFICATION_STATUS.REJECTED
      ) {
        continue;
      }
      actions.push({
        action: actionKey,
        label: rule.label,
        target_state: rule.toState,
        requires_reason: rule.requiresReason,
      });
    }
    return actions;
  };

  const getCompanyLifecycleState = async (actor, companyId) => {
    if (!actor || !["Admin", "Company", "Recruiter", "College", "TPO", "University"].includes(actor.role)) {
      throw new UnauthorizedError(
        "Role is not authorized to view company lifecycle",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }
    assertValidId(companyId);

    if (actor.role === "Company" && String(actor.userId) !== String(companyId)) {
      throw new UnauthorizedError(
        "Cross-company lifecycle access denied",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    if (actor.role === "Recruiter") {
      await resolveCompanyRecruitmentActor(actor, {
        requestedCompanyId: String(companyId),
        requiredPermission: "VIEW_COMPANY_RECRUITMENT",
        mode: "read",
      });
    }

    const company = await Company.findById(companyId).select("-company_password").lean();
    if (!company || (company.is_deleted && actor.role !== "Admin")) {
      throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    await assertCompanyInstituteAccess(actor, company);

    const [
      contactsCount,
      activeContactsCount,
      recruitersCount,
      activeRecruitersCount,
      hasPrimaryRecruiter,
      pendingRemindersCount,
      hiringHistoryCount,
      openJobsCount,
    ] = await Promise.all([
      CompanyContact.countDocuments({ company_id: companyId, is_deleted: { $ne: true } }),
      CompanyContact.countDocuments({ company_id: companyId, status: "Active", is_deleted: { $ne: true } }),
      CompanyRecruiter.countDocuments({ company_id: companyId, is_deleted: { $ne: true } }),
      CompanyRecruiter.countDocuments({
        company_id: companyId,
        status: RECRUITER_STATUS.ACTIVE,
        is_deleted: { $ne: true },
      }),
      CompanyRecruiter.countDocuments({
        company_id: companyId,
        status: RECRUITER_STATUS.ACTIVE,
        is_primary: true,
        is_deleted: { $ne: true },
      }),
      CompanyReminder.countDocuments({
        company_id: companyId,
        status: REMINDER_STATUS.PENDING,
        is_deleted: { $ne: true },
      }),
      CompanyHiringHistory.countDocuments({ company_id: companyId, is_archived: { $ne: true } }),
      Job.countDocuments({ job_company_id: companyId, job_status: STATUS.ACTIVE }),
    ]);

    return {
      lifecycle: {
        company_id: String(company._id),
        company_name: company.company_name || "",
        institute_id: company.institute_id ? String(company.institute_id) : null,
        lifecycle_status: company.lifecycle_status || COMPANY_MASTER_STATUS.ACTIVE,
        lifecycle_version: Number(company.lifecycle_version || 1),
        lifecycle_reason: company.lifecycle_reason || "",
        lifecycle_updated_at: company.lifecycle_updated_at || company.updatedAt || null,
        lifecycle_updated_by_id: company.lifecycle_updated_by_id
          ? String(company.lifecycle_updated_by_id)
          : null,
        lifecycle_updated_by_role: company.lifecycle_updated_by_role || "",
        company_verified:
          normalizeCompanyVerificationStatus(company.company_verified) ||
          COMPANY_VERIFICATION_STATUS.PENDING,
        is_deleted: Boolean(company.is_deleted),
        archived_at: company.archived_at || null,
        restored_at: company.restored_at || null,
      },
      available_actions: computeAvailableLifecycleActions(company, actor.role),
      downstream_impact: {
        contacts_count: contactsCount,
        active_contacts_count: activeContactsCount,
        recruiters_count: recruitersCount,
        active_recruiters_count: activeRecruitersCount,
        has_primary_recruiter: hasPrimaryRecruiter > 0,
        pending_reminders_count: pendingRemindersCount,
        hiring_history_count: hiringHistoryCount,
        open_jobs_count: openJobsCount,
      },
    };
  };

  const getCompanyLifecycleHistory = async (actor, companyId, query = {}) => {
    if (!actor || !["Admin", "Company", "Recruiter", "College", "TPO", "University"].includes(actor.role)) {
      throw new UnauthorizedError(
        "Role is not authorized to view lifecycle history",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }
    assertValidId(companyId);

    if (actor.role === "Company" && String(actor.userId) !== String(companyId)) {
      throw new UnauthorizedError(
        "Cross-company lifecycle history access denied",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    if (actor.role === "Recruiter") {
      await resolveCompanyRecruitmentActor(actor, {
        requestedCompanyId: String(companyId),
        requiredPermission: "VIEW_COMPANY_RECRUITMENT",
        mode: "read",
      });
    }

    const company = await Company.findById(companyId).select("-company_password").lean();
    if (!company || (company.is_deleted && actor.role !== "Admin")) {
      throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    await assertCompanyInstituteAccess(actor, company);

    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const page = Math.max(1, Number(query.page) || 1);
    const lifecycleActions = [
      "CREATE_COMPANY_MASTER",
      "UPDATE_COMPANY_STATUS",
      "ARCHIVE_COMPANY_MASTER",
      "COMPANY_ACTIVATED",
      "COMPANY_DEACTIVATED",
      "COMPANY_SUSPENDED",
      "COMPANY_ARCHIVED",
      "COMPANY_RESTORED",
    ];

    const filter = {
      target_model: "tbl_company",
      $or: [{ company_id: company._id }, { target_id: company._id }],
      action: { $in: lifecycleActions },
    };

    const [rows, total] = await Promise.all([
      AuditLog.find(filter)
        .sort({ event_timestamp: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);

    return {
      items: rows.map((entry) => ({
        id: String(entry._id),
        company_id: String(company._id),
        action: entry.action,
        previous_state: entry.previous_values?.lifecycle_status || null,
        new_state: entry.new_values?.lifecycle_status || null,
        reason: entry.new_values?.reason || "",
        actor_id: entry.actor_id ? String(entry.actor_id) : null,
        actor_role: entry.actor_role || "",
        timestamp: entry.event_timestamp || entry.createdAt || null,
      })),
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit) || 1,
      },
    };
  };

  const transitionCompanyLifecycle = async (
    actor,
    companyId,
    { action, reason = "", idempotency_key = "", expected_version = null } = {},
    reqMeta = {},
  ) => {
    assertValidId(companyId);
    if (!actor || !actor.role || !actor.userId) {
      throw new UnauthorizedError("Authentication required", COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED);
    }

    if (reqMeta?.rawBody) {
      for (const k of Object.keys(reqMeta.rawBody)) {
        if (/^college_?id$/i.test(k)) {
          throw new BadRequestError(
            "Use institute_id instead of deprecated tenant keys",
            COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
          );
        }
        if (k.startsWith("$") || ["institute_id", "lifecycle_version", "is_deleted"].includes(k)) {
          throw new BadRequestError(
            `Protected field '${k}' cannot be set directly`,
            COMPANY_ERROR_CODES.INVALID_COMPANY_DATA,
          );
        }
      }
    }

    const normalizedAction = String(action || "").toUpperCase();
    const rule = COMPANY_LIFECYCLE_TRANSITION_MATRIX[normalizedAction];
    if (!rule) {
      throw new BadRequestError(
        `Unsupported lifecycle action '${normalizedAction}'`,
        COMPANY_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    if (!rule.allowedRoles.includes(actor.role)) {
      throw new UnauthorizedError(
        `Role '${actor.role}' cannot execute company lifecycle action '${normalizedAction}'`,
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    if (actor.role === "Company" && String(actor.userId) !== String(companyId)) {
      throw new UnauthorizedError(
        "Cross-company lifecycle transition denied",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    const existing = await Company.findById(companyId);
    if (!existing) {
      throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    const cleanIdempotencyKey =
      typeof idempotency_key === "string" && idempotency_key.trim()
        ? idempotency_key.trim().slice(0, 120)
        : "";

    if (cleanIdempotencyKey) {
      const priorEvent = await AuditLog.findOne({
        company_id: existing._id,
        event_key: `lifecycle:${String(existing._id)}:${cleanIdempotencyKey}`,
      }).lean();
      if (priorEvent) {
        return {
          changed: false,
          idempotent: true,
          company: toCompanyMasterDto(existing, { includeSensitive: true }),
        };
      }
    }

    const current = existing.lifecycle_status || COMPANY_MASTER_STATUS.ACTIVE;
    const currentVersion = Number(existing.lifecycle_version || 1);

    if (rule.adminOnlyFromStates.includes(current) && actor.role !== "Admin") {
      throw new UnauthorizedError(
        `Only platform Admin can transition a company from '${current}'`,
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }

    if (current === rule.toState && (normalizedAction !== COMPANY_LIFECYCLE_ACTIONS.RESTORE)) {
      return {
        changed: false,
        idempotent: true,
        company: toCompanyMasterDto(existing, { includeSensitive: true }),
      };
    }

    if (!rule.fromStates.includes(current)) {
      throw new BadRequestError(
        `Cannot transition company from '${current}' via '${normalizedAction}'`,
        COMPANY_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    if (normalizedAction === COMPANY_LIFECYCLE_ACTIONS.ACTIVATE) {
      if (existing.is_deleted) {
        throw new BadRequestError(
          "Archived companies must be restored to Inactive before activation",
          COMPANY_ERROR_CODES.INVALID_STATUS_TRANSITION,
        );
      }
      if (normalizeCompanyVerificationStatus(existing.company_verified) === COMPANY_VERIFICATION_STATUS.REJECTED) {
        throw new BadRequestError(
          "Rejected companies cannot be activated",
          COMPANY_ERROR_CODES.COMPANY_REJECTED_CANNOT_ACTIVATE,
        );
      }
    }

    const cleanReason = sanitizeText(reason || "", 500);
    if (rule.requiresReason && cleanReason.length < 5) {
      throw new BadRequestError(
        `A reason (at least 5 characters) is required for '${normalizedAction}'`,
        COMPANY_ERROR_CODES.LIFECYCLE_REASON_REQUIRED,
      );
    }

    if (
      expected_version !== null &&
      expected_version !== undefined &&
      Number(expected_version) !== currentVersion
    ) {
      throw new LifecycleConflictError(
        "Stale lifecycle_version detected; reload company state and retry",
      );
    }

    const now = new Date();
    const updates = {
      lifecycle_status: rule.toState,
      company_status: LIFECYCLE_TO_LEGACY_STATUS[rule.toState] || STATUS.DEACTIVE,
      lifecycle_reason: cleanReason,
      lifecycle_updated_at: now,
      lifecycle_updated_by_id: actor.userId,
      lifecycle_updated_by_role: actor.role,
      updated_by_id: actor.userId,
    };

    if (normalizedAction === COMPANY_LIFECYCLE_ACTIONS.ARCHIVE) {
      updates.is_deleted = true;
      updates.archived_at = now;
      updates.archived_by_id = actor.userId;
    } else if (normalizedAction === COMPANY_LIFECYCLE_ACTIONS.RESTORE) {
      updates.is_deleted = false;
      updates.restored_at = now;
      updates.restored_by_id = actor.userId;
      updates.restored_reason = cleanReason;
    }

    const updated =
      typeof Company.findOneAndUpdate === "function"
        ? await Company.findOneAndUpdate(
            {
              _id: companyId,
              lifecycle_status: current,
              $or: [{ lifecycle_version: currentVersion }, { lifecycle_version: { $exists: false } }],
            },
            { $set: updates, $inc: { lifecycle_version: 1 } },
            { new: true },
          )
        : await Company.findByIdAndUpdate(
            companyId,
            { $set: { ...updates, lifecycle_version: currentVersion + 1 } },
            { new: true },
          );

    if (!updated) {
      throw new LifecycleConflictError(
        "Concurrent company lifecycle transition detected; retry rejected safely",
      );
    }

    // Bounded non-destructive downstream coordination (never delete historical contacts, recruiters, timeline, or hiring history)
    let cancelledReminders = 0;
    let closedJobs = 0;
    if (normalizedAction === COMPANY_LIFECYCLE_ACTIONS.ARCHIVE) {
      const [remRes, , jobRes] = await Promise.all([
        CompanyReminder.updateMany(
          { company_id: updated._id, status: REMINDER_STATUS.PENDING, is_deleted: { $ne: true } },
          {
            $set: {
              status: REMINDER_STATUS.CANCELLED,
              cancelled_at: now,
              cancelled_by_id: actor.userId,
              cancellation_reason: `Company archived: ${cleanReason}`,
              next_notification_at: null,
              notification_delivery_status: REMINDER_DELIVERY_STATUS.CANCELLED,
            },
          },
        ),
        ReminderNotification.updateMany(
          {
            company_id: updated._id,
            status: { $in: [REMINDER_DELIVERY_STATUS.SCHEDULED, REMINDER_DELIVERY_STATUS.FAILED] },
          },
          { $set: { status: REMINDER_DELIVERY_STATUS.CANCELLED, next_retry_at: null } },
        ),
        Job.updateMany(
          { job_company_id: updated._id, job_status: STATUS.ACTIVE },
          { $set: { job_status: STATUS.DEACTIVE } },
        ),
      ]);
      cancelledReminders = Number(remRes?.modifiedCount || 0);
      closedJobs = Number(jobRes?.modifiedCount || 0);
    }

    const eventKey = cleanIdempotencyKey
      ? `lifecycle:${String(updated._id)}:${cleanIdempotencyKey}`
      : `lifecycle:${String(updated._id)}:${rule.auditAction}:v${updated.lifecycle_version || currentVersion + 1}`;

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: updated._id,
        targetModel: "tbl_company",
        targetId: updated._id,
        companyId: updated._id,
        instituteId: updated.institute_id || updated.institute_ids?.[0] || null,
        action: rule.auditAction,
        eventKey,
        changedFields: ["lifecycle_status", "company_status", "lifecycle_version"],
        previousValues: {
          lifecycle_status: current,
          lifecycle_version: currentVersion,
          is_deleted: Boolean(existing.is_deleted),
        },
        newValues: {
          lifecycle_status: rule.toState,
          lifecycle_version: updated.lifecycle_version || currentVersion + 1,
          is_deleted: Boolean(updated.is_deleted),
          ...(cleanReason ? { reason: cleanReason } : {}),
        },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    return {
      changed: true,
      idempotent: false,
      downstream_effects: {
        cancelled_pending_reminders: cancelledReminders,
        closed_open_jobs: closedJobs,
        preserved_contacts: true,
        preserved_recruiters: true,
        preserved_hiring_history: true,
      },
      company: toCompanyMasterDto(updated, { includeSensitive: true }),
    };
  };

  const archiveOrDeleteCompany = async (actor, companyId, reqMeta = {}) => {
    if (!actor || !["Admin", "TPO", "College"].includes(actor.role)) {
      throw new UnauthorizedError(
        "Only Admin, TPO, or College can archive companies",
        COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED,
      );
    }
    assertValidId(companyId);

    const existing = await Company.findById(companyId);
    if (!existing) {
      throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    const [jobCount, interviewCount, examCount] = await Promise.all([
      Job.countDocuments({ job_company_id: companyId }),
      Interview.countDocuments({ company_id: companyId }),
      Exam.countDocuments({ company_id: companyId }),
    ]);

    const referencedCount = jobCount + interviewCount + examCount;
    const archivedResult = await changeCompanyLifecycleStatus(
      actor,
      companyId,
      COMPANY_MASTER_STATUS.ARCHIVED,
      reqMeta,
    );

    return {
      msg:
        referencedCount > 0
          ? "Company archived safely while preserving historical recruitment records"
          : "Company archived successfully",
      mode: "archived",
      referenced_records: referencedCount,
      ...archivedResult,
    };
  };

  const removeCompanyLogo = async (actor, companyId, reqMeta = {}) => {
    assertValidId(companyId);
    if (!actor || !["Admin", "Company"].includes(actor.role)) {
      throw new UnauthorizedError("Unauthorized", COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED);
    }
    if (actor.role === "Company" && String(actor.userId) !== String(companyId)) {
      throw new UnauthorizedError("Access denied", COMPANY_ERROR_CODES.COMPANY_ACCESS_DENIED);
    }

    const existing = await Company.findById(companyId);
    if (!existing || existing.is_deleted) {
      throw new NotFoundError("Company not found", COMPANY_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    const oldPublicId = existing.company_logoPublicID;
    const updated = await Company.findByIdAndUpdate(
      companyId,
      { $set: { company_logo: "", company_logoPublicID: "", updated_by_id: actor.userId } },
      { new: true },
    );

    if (oldPublicId) {
      await uploader.destroy(oldPublicId).catch(() => {});
    }

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: updated._id,
        targetModel: "tbl_company",
        targetId: updated._id,
        action: "REMOVE_COMPANY_LOGO",
        changedFields: ["company_logo"],
        previousValues: { had_logo: Boolean(oldPublicId) },
        newValues: { had_logo: false },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    return { company: toCompanyMasterDto(updated, { includeSensitive: true }) };
  };

  const getCompanyMasterMeta = () => ({
    company_types: COMPANY_TYPES,
    lifecycle_statuses: Object.values(COMPANY_MASTER_STATUS),
    company_sizes: COMPANY_SIZES,
    verification_statuses: Object.values(COMPANY_VERIFICATION_STATUS),
  });

  return {
    getCompanyMasterMeta,
    createCompanyMaster,
    listCompanies,
    getCompanyById,
    updateCompanyMaster,
    changeCompanyLifecycleStatus,
    archiveOrDeleteCompany,
    removeCompanyLogo,
    getCompanyLifecycleState,
    getCompanyLifecycleHistory,
    transitionCompanyLifecycle,
  };
};

export const companyMasterService = createCompanyMasterService();
