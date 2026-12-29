import mongoose from "mongoose";
import tbl_company_contact, {
  normalizeContactEmail,
  normalizeContactName,
  normalizeContactPhone,
} from "./companyContact.model.js";
import tbl_company from "../company/company.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  COMPANY_CONTACT_COMMUNICATION_METHODS,
  COMPANY_CONTACT_ERROR_CODES,
  COMPANY_CONTACT_STATUS,
  COMPANY_CONTACT_TYPES,
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_PERMISSIONS,
} from "../../utils/constants.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_REGEX = /^[a-zA-Z][a-zA-Z\s.'-]{0,59}$/;

const PROTECTED_CONTACT_FIELDS = new Set([
  "_id",
  "company_id",
  "companyId",
  "institute_id",
  "instituteId",
  "is_deleted",
  "archived_at",
  "archived_by_id",
  "created_by_id",
  "updated_by_id",
  "normalized_email",
  "normalized_phone",
  "normalized_name",
  "status",
  "is_primary",
]);

export const ALLOWED_CONTACT_STATUS_TRANSITIONS = Object.freeze({
  [COMPANY_CONTACT_STATUS.ACTIVE]: [
    COMPANY_CONTACT_STATUS.INACTIVE,
    COMPANY_CONTACT_STATUS.ARCHIVED,
  ],
  [COMPANY_CONTACT_STATUS.INACTIVE]: [
    COMPANY_CONTACT_STATUS.ACTIVE,
    COMPANY_CONTACT_STATUS.ARCHIVED,
  ],
  [COMPANY_CONTACT_STATUS.ARCHIVED]: [],
});

const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const sanitizeText = (val, max = 160) => {
  if (typeof val !== "string") return "";
  return val.replace(/[<>]/g, "").trim().slice(0, max);
};

export const toCompanyContactDto = (doc) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  return {
    id: obj._id,
    _id: obj._id,
    company_id: obj.company_id?._id ? obj.company_id._id : obj.company_id,
    company_name: obj.company_id?.company_name || undefined,
    institute_id: obj.institute_id || null,
    user_id: obj.user_id || null,
    first_name: obj.first_name || "",
    middle_name: obj.middle_name || "",
    last_name: obj.last_name || "",
    display_name: obj.display_name || "",
    job_title: obj.job_title || "",
    designation: obj.designation || "",
    department: obj.department || "",
    contact_type: obj.contact_type || "Recruiter",
    is_primary: Boolean(obj.is_primary),
    email: obj.email || "",
    alternate_email: obj.alternate_email || "",
    phone: obj.phone || "",
    alternate_phone: obj.alternate_phone || "",
    extension: obj.extension || "",
    preferred_communication_method: obj.preferred_communication_method || "Email",
    status: obj.status || COMPANY_CONTACT_STATUS.ACTIVE,
    is_deleted: Boolean(obj.is_deleted),
    archived_at: obj.archived_at || null,
    createdAt: obj.createdAt || null,
    updatedAt: obj.updatedAt || null,
  };
};

export const createCompanyContactService = (deps = {}) => {
  const CompanyContact = deps.CompanyContact || tbl_company_contact;
  const Company = deps.Company || tbl_company;
  const Tpo = deps.Tpo || tbl_tpo;
  const AuditLog = deps.AuditLog || tbl_audit_log;
  const resolveActorInstitute = deps.resolveActorInstitute;

  const assertValidId = (id, label = "ID") => {
    if (!id || !mongoose.isValidObjectId(id)) {
      throw new BadRequestError(`Invalid ${label} format`, COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA);
    }
  };

  const getActorInstituteId = async (actor) => {
    if (typeof resolveActorInstitute === "function") {
      return resolveActorInstitute(actor);
    }
    if (!actor || !actor.role) return null;
    if (actor.role === "College") return String(actor.userId || "");
    if (actor.role === "TPO") {
      const tpo = await Tpo.findById(actor.userId).lean();
      return tpo?.tpo_college_id ? String(tpo.tpo_college_id) : null;
    }
    if (actor.role === "University") return String(actor.userId || "");
    return null;
  };

  const assertCompanyAccessible = async (actor, companyId, mode = "read") => {
    assertValidId(companyId, "companyId");
    if (!actor || !actor.role) {
      throw new UnauthorizedError("Authentication required", COMPANY_CONTACT_ERROR_CODES.COMPANY_ACCESS_DENIED);
    }

    const company = await Company.findById(companyId).lean();
    if (!company || (company.is_deleted && actor.role !== "Admin")) {
      throw new NotFoundError("Company not found", COMPANY_CONTACT_ERROR_CODES.COMPANY_NOT_FOUND);
    }

    if (actor.role === "Admin") {
      return { company, actorInstituteId: null };
    }

    if (actor.role === "Company") {
      if (String(actor.userId) !== String(company._id)) {
        throw new UnauthorizedError(
          "Cross-company access denied",
          COMPANY_CONTACT_ERROR_CODES.COMPANY_ACCESS_DENIED,
        );
      }
      if (
        mode === "write" &&
        (company.is_deleted ||
          company.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED ||
          company.lifecycle_status === COMPANY_MASTER_STATUS.SUSPENDED)
      ) {
        throw new BadRequestError(
          `Cannot modify contacts for a ${company.lifecycle_status?.toLowerCase() || "archived"} company`,
          COMPANY_CONTACT_ERROR_CODES.INVALID_STATUS_TRANSITION,
        );
      }
      return { company, actorInstituteId: null };
    }

    if (actor.role === "Recruiter") {
      const ctx = await resolveCompanyRecruitmentActor(actor, {
        requestedCompanyId: String(company._id),
        requiredPermission:
          mode === "write"
            ? RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS
            : RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
        mode,
        companyDoc: company,
      });
      if (
        mode === "write" &&
        (company.is_deleted ||
          company.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED ||
          company.lifecycle_status === COMPANY_MASTER_STATUS.SUSPENDED)
      ) {
        throw new BadRequestError(
          `Cannot modify contacts for a ${company.lifecycle_status?.toLowerCase() || "archived"} company`,
          COMPANY_CONTACT_ERROR_CODES.INVALID_STATUS_TRANSITION,
        );
      }
      return { company, actorInstituteId: ctx.instituteId || null };
    }

    if (["College", "TPO", "University"].includes(actor.role)) {
      if (mode === "write" && actor.role === "University") {
        throw new UnauthorizedError(
          "University accounts have read-only access to company contacts",
          COMPANY_CONTACT_ERROR_CODES.CONTACT_ACCESS_DENIED,
        );
      }
      if (
        company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE ||
        company.company_verified !== COMPANY_VERIFICATION_STATUS.APPROVED
      ) {
        throw new NotFoundError("Company not found", COMPANY_CONTACT_ERROR_CODES.COMPANY_NOT_FOUND);
      }
      const actorInstituteId = await getActorInstituteId(actor);
      return { company, actorInstituteId };
    }

    throw new UnauthorizedError(
      "Unauthorized role for company contacts",
      COMPANY_CONTACT_ERROR_CODES.CONTACT_ACCESS_DENIED,
    );
  };

  const assertContactReadableByActor = async (actor, contact) => {
    const { company, actorInstituteId } = await assertCompanyAccessible(
      actor,
      contact.company_id?._id || contact.company_id,
      "read",
    );

    if (contact.is_deleted && actor.role !== "Admin") {
      throw new NotFoundError("Company contact not found", COMPANY_CONTACT_ERROR_CODES.CONTACT_NOT_FOUND);
    }

    if (["College", "TPO", "University"].includes(actor.role)) {
      if (contact.status !== COMPANY_CONTACT_STATUS.ACTIVE) {
        throw new NotFoundError("Company contact not found", COMPANY_CONTACT_ERROR_CODES.CONTACT_NOT_FOUND);
      }
      if (
        contact.institute_id &&
        actorInstituteId &&
        String(contact.institute_id) !== String(actorInstituteId)
      ) {
        throw new UnauthorizedError(
          "Cross-institute contact access denied",
          COMPANY_CONTACT_ERROR_CODES.CONTACT_ACCESS_DENIED,
        );
      }
    }

    return company;
  };

  const assertNoProtectedPayloadKeys = (payload, { allowPrimaryOnCreate = false } = {}) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new BadRequestError("Request body must be a JSON object", COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA);
    }
    for (const key of Object.keys(payload)) {
      if (key.startsWith("$")) {
        throw new UnauthorizedError("Invalid payload operator", COMPANY_CONTACT_ERROR_CODES.CONTACT_ACCESS_DENIED);
      }
      if (allowPrimaryOnCreate && key === "is_primary") continue;
      if (PROTECTED_CONTACT_FIELDS.has(key)) {
        throw new UnauthorizedError(
          `Field '${key}' cannot be supplied or modified directly`,
          COMPANY_CONTACT_ERROR_CODES.CONTACT_ACCESS_DENIED,
        );
      }
    }
  };

  const normalizeAndValidateContactPayload = (payload, { isCreate = false } = {}) => {
    const clean = {};

    if (isCreate || payload.first_name !== undefined) {
      const fn = sanitizeText(payload.first_name, 60);
      if (!fn || !NAME_REGEX.test(fn)) {
        throw new BadRequestError(
          "first_name is required and must contain valid characters (max 60)",
          COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA,
        );
      }
      clean.first_name = fn;
    }

    if (payload.middle_name !== undefined) {
      const mn = sanitizeText(payload.middle_name, 60);
      if (mn && !NAME_REGEX.test(mn)) {
        throw new BadRequestError(
          "middle_name contains invalid characters",
          COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA,
        );
      }
      clean.middle_name = mn;
    }

    if (isCreate || payload.last_name !== undefined) {
      const ln = sanitizeText(payload.last_name, 60);
      if (!ln || !NAME_REGEX.test(ln)) {
        throw new BadRequestError(
          "last_name is required and must contain valid characters (max 60)",
          COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA,
        );
      }
      clean.last_name = ln;
    }

    if (payload.display_name !== undefined) {
      clean.display_name = sanitizeText(payload.display_name, 180);
    }

    if (isCreate || payload.email !== undefined) {
      const normEmail = normalizeContactEmail(String(payload.email || ""));
      if (!normEmail || normEmail.length > 160 || !EMAIL_REGEX.test(normEmail)) {
        throw new BadRequestError("Valid official email is required", COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA);
      }
      clean.email = normEmail;
      clean.normalized_email = normEmail;
    }

    if (payload.alternate_email !== undefined) {
      const altEmail = normalizeContactEmail(String(payload.alternate_email || ""));
      if (altEmail && (altEmail.length > 160 || !EMAIL_REGEX.test(altEmail))) {
        throw new BadRequestError("Invalid alternate_email format", COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA);
      }
      clean.alternate_email = altEmail;
    }

    if (isCreate || payload.phone !== undefined) {
      const rawPhone = String(payload.phone || "").trim();
      const normPhone = normalizeContactPhone(rawPhone);
      const digitsOnly = normPhone.replace(/\D/g, "");
      if (!normPhone || digitsOnly.length < 7 || digitsOnly.length > 15) {
        throw new BadRequestError(
          "Valid phone number (7 to 15 digits) is required",
          COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA,
        );
      }
      clean.phone = rawPhone.slice(0, 25);
      clean.normalized_phone = normPhone;
    }

    if (payload.alternate_phone !== undefined) {
      const rawAlt = String(payload.alternate_phone || "").trim();
      if (rawAlt) {
        const digits = rawAlt.replace(/\D/g, "");
        if (digits.length < 7 || digits.length > 15) {
          throw new BadRequestError("Invalid alternate_phone format", COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA);
        }
      }
      clean.alternate_phone = rawAlt.slice(0, 25);
    }

    if (payload.extension !== undefined) {
      clean.extension = sanitizeText(String(payload.extension || ""), 15);
    }

    for (const [k, max] of [
      ["job_title", 100],
      ["designation", 100],
      ["department", 100],
    ]) {
      if (payload[k] !== undefined) {
        clean[k] = sanitizeText(String(payload[k] || ""), max);
      }
    }

    if (payload.contact_type !== undefined) {
      if (!COMPANY_CONTACT_TYPES.includes(payload.contact_type)) {
        throw new BadRequestError(
          `contact_type must be one of: ${COMPANY_CONTACT_TYPES.join(", ")}`,
          COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA,
        );
      }
      clean.contact_type = payload.contact_type;
    } else if (isCreate) {
      clean.contact_type = "Recruiter";
    }

    if (payload.preferred_communication_method !== undefined) {
      if (!COMPANY_CONTACT_COMMUNICATION_METHODS.includes(payload.preferred_communication_method)) {
        throw new BadRequestError(
          `preferred_communication_method must be one of: ${COMPANY_CONTACT_COMMUNICATION_METHODS.join(", ")}`,
          COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_DATA,
        );
      }
      clean.preferred_communication_method = payload.preferred_communication_method;
    }

    if (payload.user_id !== undefined) {
      if (payload.user_id === null || payload.user_id === "") {
        clean.user_id = null;
      } else {
        assertValidId(payload.user_id, "user_id");
        clean.user_id = payload.user_id;
      }
    }

    return clean;
  };

  const assertPerCompanyDuplicates = async (
    companyId,
    { normalizedEmail, normalizedPhone },
    excludeContactId = null,
  ) => {
    const orClauses = [];
    if (normalizedEmail) orClauses.push({ normalized_email: normalizedEmail });
    if (normalizedPhone) orClauses.push({ normalized_phone: normalizedPhone });
    if (orClauses.length === 0) return;

    const filter = {
      company_id: companyId,
      is_deleted: { $ne: true },
      $or: orClauses,
    };
    if (excludeContactId) {
      filter._id = { $ne: excludeContactId };
    }

    const dup = await CompanyContact.findOne(filter).lean();
    if (!dup) return;

    if (normalizedEmail && dup.normalized_email === normalizedEmail) {
      throw new BadRequestError(
        "A contact with this email already exists for this company",
        COMPANY_CONTACT_ERROR_CODES.CONTACT_ALREADY_EXISTS,
      );
    }
    if (normalizedPhone && dup.normalized_phone === normalizedPhone) {
      throw new BadRequestError(
        "A contact with this phone number already exists for this company",
        COMPANY_CONTACT_ERROR_CODES.CONTACT_ALREADY_EXISTS,
      );
    }
  };

  const runWithOptionalTransaction = async (workFn) => {
    if (typeof mongoose.startSession === "function" && mongoose.connection?.readyState === 1) {
      const session = await mongoose.startSession();
      try {
        session.startTransaction();
        const result = await workFn({ session });
        await session.commitTransaction();
        return result;
      } catch (err) {
        await session.abortTransaction().catch(() => {});
        const msg = String(err?.message || "");
        if (!msg.includes("replica set") && !msg.includes("mongos")) {
          throw err;
        }
      } finally {
        await session.endSession().catch(() => {});
      }
    }
    return workFn({});
  };

  const createContact = async (actor, companyId, payload = {}, reqMeta = {}) => {
    const { company } = await assertCompanyAccessible(actor, companyId, "write");
    if (company.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED || company.is_deleted) {
      throw new BadRequestError(
        "Cannot create contacts for an archived company",
        COMPANY_CONTACT_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    assertNoProtectedPayloadKeys(payload, { allowPrimaryOnCreate: true });
    const clean = normalizeAndValidateContactPayload(payload, { isCreate: true });
    await assertPerCompanyDuplicates(company._id, {
      normalizedEmail: clean.normalized_email,
      normalizedPhone: clean.normalized_phone,
    });

    const activeCount = await CompanyContact.countDocuments({
      company_id: company._id,
      is_deleted: { $ne: true },
      status: COMPANY_CONTACT_STATUS.ACTIVE,
    });

    const wantPrimary = payload.is_primary === true || activeCount === 0;
    const displayName =
      clean.display_name ||
      [clean.first_name, clean.middle_name, clean.last_name].filter(Boolean).join(" ");

    const docToCreate = {
      ...clean,
      company_id: company._id,
      display_name: displayName,
      normalized_name: normalizeContactName(clean.first_name, clean.middle_name, clean.last_name),
      is_primary: wantPrimary,
      status: COMPANY_CONTACT_STATUS.ACTIVE,
      is_deleted: false,
      created_by_id: actor.userId,
      updated_by_id: actor.userId,
    };

    let created;
    try {
      created = await runWithOptionalTransaction(async (sessionOpt) => {
        if (wantPrimary) {
          await CompanyContact.updateMany(
            { company_id: company._id, is_primary: true, is_deleted: { $ne: true } },
            { $set: { is_primary: false, updated_by_id: actor.userId } },
            sessionOpt,
          );
        }
        const docs = sessionOpt.session
          ? await CompanyContact.create([docToCreate], sessionOpt)
          : [await CompanyContact.create(docToCreate)];
        return docs[0];
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new BadRequestError(
          "Duplicate email, phone, or concurrent primary contact conflict detected",
          COMPANY_CONTACT_ERROR_CODES.CONTACT_ALREADY_EXISTS,
        );
      }
      throw err;
    }

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: created._id,
        targetModel: "tbl_company_contact",
        targetId: created._id,
        action: "CONTACT_CREATED",
        changedFields: Object.keys(clean),
        newValues: {
          company_id: company._id,
          contact_type: created.contact_type,
          is_primary: created.is_primary,
        },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    if (created.user_id) {
      await recordAuditLog(
        {
          actorId: actor.userId,
          actorRole: actor.role,
          targetUserId: created.user_id,
          targetModel: "tbl_company_contact",
          targetId: created._id,
          action: "CONTACT_LINKED_TO_USER",
          changedFields: ["user_id"],
          newValues: { user_id: created.user_id, company_id: company._id },
          ipAddress: reqMeta.ip || "",
          userAgent: reqMeta.userAgent || "",
        },
        AuditLog,
      );
    }

    return { contact: toCompanyContactDto(created) };
  };

  const listContactsForCompany = async (actor, companyId, query = {}) => {
    const { company, actorInstituteId } = await assertCompanyAccessible(actor, companyId, "read");

    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const filter = { company_id: company._id };

    const canSeeArchived = ["Admin", "Company"].includes(actor.role);
    if (canSeeArchived && query.include_archived === "true") {
      // keep both active and archived
    } else if (canSeeArchived && query.status === COMPANY_CONTACT_STATUS.ARCHIVED) {
      filter.status = COMPANY_CONTACT_STATUS.ARCHIVED;
    } else {
      filter.is_deleted = { $ne: true };
    }

    if (!["Admin", "Company"].includes(actor.role)) {
      filter.status = COMPANY_CONTACT_STATUS.ACTIVE;
      filter.$and = filter.$and || [];
      filter.$and.push({
        $or: [
          { institute_id: null },
          ...(actorInstituteId ? [{ institute_id: actorInstituteId }] : []),
        ],
      });
    } else if (
      query.status &&
      Object.values(COMPANY_CONTACT_STATUS).includes(query.status)
    ) {
      filter.status = query.status;
    }

    if (query.contact_type && COMPANY_CONTACT_TYPES.includes(query.contact_type)) {
      filter.contact_type = query.contact_type;
    }

    if (query.is_primary === "true" || query.is_primary === "false") {
      filter.is_primary = query.is_primary === "true";
    }

    if (query.search) {
      const searchStr = String(query.search).trim();
      if (searchStr) {
        const regex = { $regex: escapeRegex(searchStr), $options: "i" };
        filter.$and = filter.$and || [];
        filter.$and.push({
          $or: [
            { display_name: regex },
            { first_name: regex },
            { last_name: regex },
            { normalized_name: regex },
            { email: regex },
            { phone: regex },
            { job_title: regex },
            { designation: regex },
            { department: regex },
            { contact_type: regex },
          ],
        });
      }
    }

    const sortMap = {
      primary_first: { is_primary: -1, createdAt: -1 },
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      "a-z": { display_name: 1 },
      "z-a": { display_name: -1 },
    };
    const sortSpec = sortMap[query.sort] || { is_primary: -1, createdAt: -1 };

    const [rows, total] = await Promise.all([
      CompanyContact.find(filter)
        .sort(sortSpec)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      CompanyContact.countDocuments(filter),
    ]);

    return {
      company: {
        id: company._id,
        company_name: company.company_name,
        lifecycle_status: company.lifecycle_status,
      },
      contacts: rows.map(toCompanyContactDto),
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit) || 1,
      },
    };
  };

  const getContactById = async (actor, contactId) => {
    assertValidId(contactId, "contactId");
    const contact = await CompanyContact.findById(contactId).lean();
    if (!contact) {
      throw new NotFoundError("Company contact not found", COMPANY_CONTACT_ERROR_CODES.CONTACT_NOT_FOUND);
    }
    await assertContactReadableByActor(actor, contact);
    return { contact: toCompanyContactDto(contact) };
  };

  const updateContact = async (actor, contactId, payload = {}, reqMeta = {}) => {
    assertValidId(contactId, "contactId");
    const existing = await CompanyContact.findById(contactId);
    if (!existing || existing.is_deleted || existing.status === COMPANY_CONTACT_STATUS.ARCHIVED) {
      throw new NotFoundError("Company contact not found", COMPANY_CONTACT_ERROR_CODES.CONTACT_NOT_FOUND);
    }

    const { company } = await assertCompanyAccessible(actor, existing.company_id, "write");
    assertNoProtectedPayloadKeys(payload, { allowPrimaryOnCreate: false });

    const clean = normalizeAndValidateContactPayload(payload, { isCreate: false });
    await assertPerCompanyDuplicates(
      company._id,
      {
        normalizedEmail: clean.normalized_email,
        normalizedPhone: clean.normalized_phone,
      },
      existing._id,
    );

    const nextFirst = clean.first_name ?? existing.first_name;
    const nextMiddle = clean.middle_name ?? existing.middle_name;
    const nextLast = clean.last_name ?? existing.last_name;
    if (
      clean.first_name !== undefined ||
      clean.middle_name !== undefined ||
      clean.last_name !== undefined
    ) {
      clean.normalized_name = normalizeContactName(nextFirst, nextMiddle, nextLast);
      if (clean.display_name === undefined) {
        clean.display_name = [nextFirst, nextMiddle, nextLast].filter(Boolean).join(" ");
      }
    }

    clean.updated_by_id = actor.userId;

    const prevUserId = existing.user_id ? String(existing.user_id) : null;
    const updated = await CompanyContact.findByIdAndUpdate(
      existing._id,
      { $set: clean },
      { new: true, runValidators: true },
    );

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: updated._id,
        targetModel: "tbl_company_contact",
        targetId: updated._id,
        companyId: company._id,
        instituteId: updated.institute_id || null,
        action: "CONTACT_UPDATED",
        changedFields: Object.keys(clean).filter((k) => k !== "updated_by_id"),
        previousValues: { email: existing.email, contact_type: existing.contact_type },
        newValues: { company_id: company._id, email: updated.email, contact_type: updated.contact_type },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    if (clean.user_id !== undefined) {
      const nextUserId = updated.user_id ? String(updated.user_id) : null;
      if (!prevUserId && nextUserId) {
        await recordAuditLog(
          {
            actorId: actor.userId,
            actorRole: actor.role,
            targetUserId: nextUserId,
            targetModel: "tbl_company_contact",
            targetId: updated._id,
            companyId: company._id,
            instituteId: updated.institute_id || null,
            action: "CONTACT_LINKED_TO_USER",
            changedFields: ["user_id"],
            newValues: { user_id: nextUserId, company_id: company._id },
            ipAddress: reqMeta.ip || "",
            userAgent: reqMeta.userAgent || "",
          },
          AuditLog,
        );
      } else if (prevUserId && !nextUserId) {
        await recordAuditLog(
          {
            actorId: actor.userId,
            actorRole: actor.role,
            targetUserId: prevUserId,
            targetModel: "tbl_company_contact",
            targetId: updated._id,
            companyId: company._id,
            instituteId: updated.institute_id || null,
            action: "CONTACT_UNLINKED_FROM_USER",
            changedFields: ["user_id"],
            previousValues: { user_id: prevUserId },
            newValues: { company_id: company._id, user_id: null },
            ipAddress: reqMeta.ip || "",
            userAgent: reqMeta.userAgent || "",
          },
          AuditLog,
        );
      }
    }

    return { contact: toCompanyContactDto(updated) };
  };

  const setPrimaryContact = async (actor, contactId, reqMeta = {}) => {
    assertValidId(contactId, "contactId");
    const target = await CompanyContact.findById(contactId);
    if (!target || target.is_deleted) {
      throw new NotFoundError("Company contact not found", COMPANY_CONTACT_ERROR_CODES.CONTACT_NOT_FOUND);
    }

    const { company } = await assertCompanyAccessible(actor, target.company_id, "write");
    if (target.status !== COMPANY_CONTACT_STATUS.ACTIVE) {
      throw new BadRequestError(
        "Only Active contacts can be designated as primary contact",
        COMPANY_CONTACT_ERROR_CODES.PRIMARY_CONTACT_CONFLICT,
      );
    }

    if (target.is_primary) {
      return { contact: toCompanyContactDto(target) };
    }

    const prevPrimary = await CompanyContact.findOne({
      company_id: company._id,
      is_primary: true,
      is_deleted: { $ne: true },
    }).lean();

    const updated = await runWithOptionalTransaction(async (sessionOpt) => {
      await CompanyContact.updateMany(
        { company_id: company._id, is_primary: true, is_deleted: { $ne: true } },
        { $set: { is_primary: false, updated_by_id: actor.userId } },
        sessionOpt,
      );
      return CompanyContact.findByIdAndUpdate(
        target._id,
        { $set: { is_primary: true, updated_by_id: actor.userId } },
        { new: true, ...sessionOpt },
      );
    });

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: updated._id,
        targetModel: "tbl_company_contact",
        targetId: updated._id,
        action: "CONTACT_PRIMARY_CHANGED",
        changedFields: ["is_primary"],
        previousValues: { previous_primary_id: prevPrimary?._id || null },
        newValues: { new_primary_id: updated._id, company_id: company._id },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    return { contact: toCompanyContactDto(updated) };
  };

  const changeContactStatus = async (
    actor,
    contactId,
    nextStatus,
    { replacementPrimaryContactId = null } = {},
    reqMeta = {},
  ) => {
    assertValidId(contactId, "contactId");
    if (!Object.values(COMPANY_CONTACT_STATUS).includes(nextStatus)) {
      throw new BadRequestError(
        `Invalid contact status. Allowed: ${Object.values(COMPANY_CONTACT_STATUS).join(", ")}`,
        COMPANY_CONTACT_ERROR_CODES.INVALID_CONTACT_STATUS,
      );
    }

    const target = await CompanyContact.findById(contactId);
    if (!target) {
      throw new NotFoundError("Company contact not found", COMPANY_CONTACT_ERROR_CODES.CONTACT_NOT_FOUND);
    }

    const { company } = await assertCompanyAccessible(actor, target.company_id, "write");
    const currentStatus = target.status || COMPANY_CONTACT_STATUS.ACTIVE;
    if (currentStatus === nextStatus) {
      return { contact: toCompanyContactDto(target) };
    }

    const allowedNext = ALLOWED_CONTACT_STATUS_TRANSITIONS[currentStatus] || [];
    if (!allowedNext.includes(nextStatus)) {
      throw new BadRequestError(
        `Cannot transition contact from '${currentStatus}' to '${nextStatus}'`,
        COMPANY_CONTACT_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    // Explicitly guard primary contact deactivation/archival when other active contacts exist
    if (target.is_primary && nextStatus !== COMPANY_CONTACT_STATUS.ACTIVE) {
      const otherActiveCount = await CompanyContact.countDocuments({
        company_id: company._id,
        _id: { $ne: target._id },
        status: COMPANY_CONTACT_STATUS.ACTIVE,
        is_deleted: { $ne: true },
      });

      if (otherActiveCount > 0 && !replacementPrimaryContactId) {
        throw new BadRequestError(
          "Cannot deactivate or archive primary contact while other active contacts exist; assign a replacement primary contact first",
          COMPANY_CONTACT_ERROR_CODES.PRIMARY_CONTACT_CONFLICT,
        );
      }

      if (replacementPrimaryContactId) {
        assertValidId(replacementPrimaryContactId, "replacementPrimaryContactId");
        const replacement = await CompanyContact.findById(replacementPrimaryContactId);
        if (
          !replacement ||
          String(replacement.company_id) !== String(company._id) ||
          replacement.is_deleted ||
          replacement.status !== COMPANY_CONTACT_STATUS.ACTIVE
        ) {
          throw new BadRequestError(
            "Replacement primary contact must be an active contact belonging to the same company",
            COMPANY_CONTACT_ERROR_CODES.PRIMARY_CONTACT_CONFLICT,
          );
        }
      }
    }

    const updates = {
      status: nextStatus,
      updated_by_id: actor.userId,
    };
    if (nextStatus !== COMPANY_CONTACT_STATUS.ACTIVE) {
      updates.is_primary = false;
    }
    if (nextStatus === COMPANY_CONTACT_STATUS.ARCHIVED) {
      updates.is_deleted = true;
      updates.archived_at = new Date();
      updates.archived_by_id = actor.userId;
    }

    const updated = await runWithOptionalTransaction(async (sessionOpt) => {
      if (replacementPrimaryContactId && target.is_primary) {
        await CompanyContact.findByIdAndUpdate(
          target._id,
          { $set: { is_primary: false, updated_by_id: actor.userId } },
          sessionOpt,
        );
        await CompanyContact.findByIdAndUpdate(
          replacementPrimaryContactId,
          { $set: { is_primary: true, updated_by_id: actor.userId } },
          sessionOpt,
        );
      }
      return CompanyContact.findByIdAndUpdate(
        target._id,
        { $set: updates },
        { new: true, ...sessionOpt },
      );
    });

    await recordAuditLog(
      {
        actorId: actor.userId,
        actorRole: actor.role,
        targetUserId: updated._id,
        targetModel: "tbl_company_contact",
        targetId: updated._id,
        companyId: company._id,
        instituteId: updated.institute_id || null,
        action:
          nextStatus === COMPANY_CONTACT_STATUS.ARCHIVED
            ? "CONTACT_ARCHIVED"
            : "CONTACT_STATUS_CHANGED",
        changedFields: ["status", ...(updates.is_primary === false ? ["is_primary"] : [])],
        previousValues: { status: currentStatus, is_primary: Boolean(target.is_primary) },
        newValues: { company_id: company._id, status: nextStatus, is_primary: Boolean(updated.is_primary) },
        ipAddress: reqMeta.ip || "",
        userAgent: reqMeta.userAgent || "",
      },
      AuditLog,
    );

    if (replacementPrimaryContactId && target.is_primary) {
      await recordAuditLog(
        {
          actorId: actor.userId,
          actorRole: actor.role,
          targetUserId: replacementPrimaryContactId,
          targetModel: "tbl_company_contact",
          targetId: replacementPrimaryContactId,
          action: "CONTACT_PRIMARY_CHANGED",
          changedFields: ["is_primary"],
          previousValues: { previous_primary_id: target._id },
          newValues: { new_primary_id: replacementPrimaryContactId, company_id: company._id },
          ipAddress: reqMeta.ip || "",
          userAgent: reqMeta.userAgent || "",
        },
        AuditLog,
      );
    }

    return { contact: toCompanyContactDto(updated) };
  };

  const archiveContact = async (actor, contactId, body = {}, reqMeta = {}) =>
    changeContactStatus(
      actor,
      contactId,
      COMPANY_CONTACT_STATUS.ARCHIVED,
      { replacementPrimaryContactId: body?.replacement_primary_contact_id || null },
      reqMeta,
    );

  const getContactMeta = () => ({
    contact_types: COMPANY_CONTACT_TYPES,
    statuses: Object.values(COMPANY_CONTACT_STATUS),
    communication_methods: COMPANY_CONTACT_COMMUNICATION_METHODS,
  });

  return {
    getContactMeta,
    createContact,
    listContactsForCompany,
    getContactById,
    updateContact,
    setPrimaryContact,
    changeContactStatus,
    archiveContact,
  };
};

export const companyContactService = createCompanyContactService();
