import mongoose from "mongoose";
import CompanyReminder, {
  isReminderOverdue,
  isValidIanaTimeZone,
} from "./companyReminder.model.js";
import ReminderNotification, {
  buildNotificationIdempotencyKey,
} from "./reminderNotification.model.js";
import tbl_company from "../company/company.model.js";
import tbl_company_contact from "../companyContacts/companyContact.model.js";
import tbl_company_recruiter from "../companyRecruiters/companyRecruiter.model.js";
import tbl_user from "../auth/user.model.js";
import tbl_admin from "../auth/admin.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_college from "../college/college.model.js";
import tbl_university from "../university/university.model.js";
import tbl_company_hiring_history from "../companyHiringHistory/companyHiringHistory.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { recordAuditLog, sanitizeAuditValues } from "../audit/audit.service.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import {
  BadRequestError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_VERIFICATION_STATUS,
  RECRUITER_PERMISSIONS,
  RECRUITER_STATUS,
  REMINDER_DELIVERY_STATUS,
  REMINDER_ERROR_CODES,
  REMINDER_NOTIFICATION_CHANNELS,
  REMINDER_NOTIFICATION_OFFSETS,
  REMINDER_STATUS,
  REMINDER_TARGET_TYPES,
} from "../../utils/constants.js";

class ConflictError extends Error {
  constructor(message, code = REMINDER_ERROR_CODES.INVALID_STATUS_TRANSITION) {
    super(message);
    this.name = "ConflictError";
    this.statusCode = 409;
    this.code = code;
  }
}

const MAX_LIMIT = 50;
const MIN_LIMIT = 1;
const RECRUITER_WRITE_PERMISSIONS = new Set([
  RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS,
  RECRUITER_PERMISSIONS.MANAGE_RECRUITERS,
  RECRUITER_PERMISSIONS.CREATE_JOBS,
  RECRUITER_PERMISSIONS.EDIT_JOBS,
  RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
  RECRUITER_PERMISSIONS.SCHEDULE_INTERVIEWS,
]);

const INSTITUTIONAL_ROLES = new Set(["College", "TPO", "University"]);

const assertNoUnsafePayloadKeys = (payload) => {
  if (!payload || typeof payload !== "object") return;
  const checkObject = (obj) => {
    if (!obj || typeof obj !== "object") return;
    if (Array.isArray(obj)) {
      for (const item of obj) checkObject(item);
      return;
    }
    for (const [key, value] of Object.entries(obj)) {
      if (key.startsWith("$") || key.includes(".")) {
        throw new BadRequestError(
          `Disallowed input key '${key}'`,
          REMINDER_ERROR_CODES.INVALID_NOTIFICATION_CONFIG,
        );
      }
      if (/^college_?id$/i.test(key)) {
        throw new BadRequestError(
          "Use institute_id instead of deprecated tenant keys",
          REMINDER_ERROR_CODES.INVALID_NOTIFICATION_CONFIG,
        );
      }
      if (value && typeof value === "object") checkObject(value);
    }
  };
  checkObject(payload);
};

export const parseAndValidateDueAt = (rawDueAt, now = new Date()) => {
  if (!rawDueAt) {
    throw new BadRequestError("due_at is required", REMINDER_ERROR_CODES.INVALID_DUE_AT);
  }
  const parsed = new Date(rawDueAt);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestError("due_at must be a valid ISO-8601 UTC timestamp", REMINDER_ERROR_CODES.INVALID_DUE_AT);
  }
  if (parsed.getTime() <= now.getTime()) {
    throw new BadRequestError(
      "Reminder due_at must be in the future",
      REMINDER_ERROR_CODES.INVALID_DUE_AT,
    );
  }
  return parsed;
};

export const parseAndValidateTimezone = (rawTimezone = "UTC") => {
  const tz = typeof rawTimezone === "string" && rawTimezone.trim() ? rawTimezone.trim() : "UTC";
  if (!isValidIanaTimeZone(tz)) {
    throw new BadRequestError(
      `Invalid timezone '${tz}'. Must be a valid IANA timezone.`,
      REMINDER_ERROR_CODES.INVALID_TIMEZONE,
    );
  }
  return tz;
};

export const parseNotificationConfig = ({
  notify_before_minutes = 30,
  notification_channels = REMINDER_NOTIFICATION_CHANNELS.BOTH,
  mute_notifications = false,
} = {}) => {
  const parsedOffset = Number(notify_before_minutes);
  if (
    !Number.isInteger(parsedOffset) ||
    parsedOffset < 0 ||
    parsedOffset > 10080 ||
    (!REMINDER_NOTIFICATION_OFFSETS.includes(parsedOffset) && parsedOffset % 5 !== 0)
  ) {
    throw new BadRequestError(
      `notify_before_minutes must be a supported offset (${REMINDER_NOTIFICATION_OFFSETS.join(", ")})`,
      REMINDER_ERROR_CODES.INVALID_NOTIFICATION_CONFIG,
    );
  }

  const channel = String(notification_channels || REMINDER_NOTIFICATION_CHANNELS.BOTH).toUpperCase();
  if (!Object.values(REMINDER_NOTIFICATION_CHANNELS).includes(channel)) {
    throw new BadRequestError(
      `notification_channels must be one of: ${Object.values(REMINDER_NOTIFICATION_CHANNELS).join(", ")}`,
      REMINDER_ERROR_CODES.INVALID_NOTIFICATION_CONFIG,
    );
  }

  return {
    notifyBeforeMinutes: parsedOffset,
    notificationChannels: channel,
    muteNotifications: Boolean(mute_notifications),
  };
};

export const computeScheduledFor = (dueAt, notifyBeforeMinutes, now = new Date()) => {
  const leadMs = Math.max(0, Number(notifyBeforeMinutes) || 0) * 60 * 1000;
  const targetMs = new Date(dueAt).getTime() - leadMs;
  return new Date(Math.max(now.getTime(), targetMs));
};

export const resolveNotificationChannels = (channelConfig) => {
  if (channelConfig === REMINDER_NOTIFICATION_CHANNELS.EMAIL) return ["EMAIL"];
  if (channelConfig === REMINDER_NOTIFICATION_CHANNELS.IN_APP) return ["IN_APP"];
  return ["IN_APP", "EMAIL"];
};

export const toCompanyReminderDto = (doc, { now = new Date(), namesMap = new Map() } = {}) => {
  if (!doc) return null;
  const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
  const assignedIdStr = obj.assigned_to_id ? String(obj.assigned_to_id) : "";
  const createdByIdStr = obj.created_by_id ? String(obj.created_by_id) : "";
  const companyIdStr = obj.company_id ? String(obj.company_id) : "";
  const targetIdStr = obj.target_entity_id ? String(obj.target_entity_id) : "";

  return {
    id: String(obj._id),
    _id: String(obj._id),
    company_id: companyIdStr,
    company_name: namesMap.get(`COMPANY:${companyIdStr}`) || "",
    institute_id: obj.institute_id ? String(obj.institute_id) : null,
    target_entity_type: obj.target_entity_type,
    target_entity_id: targetIdStr,
    target_label:
      namesMap.get(`${obj.target_entity_type}:${targetIdStr}`) ||
      (obj.target_entity_type === REMINDER_TARGET_TYPES.COMPANY
        ? namesMap.get(`COMPANY:${companyIdStr}`) || "Company"
        : ""),
    title: obj.title,
    description: obj.description || "",
    assigned_to_id: assignedIdStr,
    assigned_to_model: obj.assigned_to_model || "tbl_user",
    assigned_to_name: namesMap.get(`ASSIGNEE:${assignedIdStr}`) || "",
    created_by_id: createdByIdStr,
    created_by_role: obj.created_by_role || "",
    created_by_name: namesMap.get(`ASSIGNEE:${createdByIdStr}`) || "",
    due_at: obj.due_at ? new Date(obj.due_at).toISOString() : null,
    timezone: obj.timezone || "UTC",
    notify_before_minutes: obj.notify_before_minutes ?? 30,
    notification_channels: obj.notification_channels || REMINDER_NOTIFICATION_CHANNELS.BOTH,
    mute_notifications: Boolean(obj.mute_notifications),
    next_notification_at: obj.next_notification_at
      ? new Date(obj.next_notification_at).toISOString()
      : null,
    notification_delivery_status:
      obj.notification_delivery_status || REMINDER_DELIVERY_STATUS.SCHEDULED,
    schedule_version: obj.schedule_version || 1,
    status: obj.status,
    is_overdue: isReminderOverdue(obj, now),
    reschedule_history: Array.isArray(obj.reschedule_history) ? obj.reschedule_history : [],
    completed_at: obj.completed_at ? new Date(obj.completed_at).toISOString() : null,
    completed_by_id: obj.completed_by_id ? String(obj.completed_by_id) : null,
    cancelled_at: obj.cancelled_at ? new Date(obj.cancelled_at).toISOString() : null,
    cancelled_by_id: obj.cancelled_by_id ? String(obj.cancelled_by_id) : null,
    cancellation_reason: obj.cancellation_reason || "",
    created_at: obj.createdAt ? new Date(obj.createdAt).toISOString() : null,
    updated_at: obj.updatedAt ? new Date(obj.updatedAt).toISOString() : null,
  };
};

export const createCompanyReminderService = (deps = {}) => {
  const ReminderModel = deps.CompanyReminder || CompanyReminder;
  const NotificationModel = deps.ReminderNotification || ReminderNotification;
  const CompanyModel = deps.Company || tbl_company;
  const ContactModel = deps.CompanyContact || tbl_company_contact;
  const RecruiterModel = deps.CompanyRecruiter || tbl_company_recruiter;
  const UserModel = deps.User || tbl_user;
  const AdminModel = deps.Admin || tbl_admin;
  const TpoModel = deps.Tpo || tbl_tpo;
  const CollegeModel = deps.College || tbl_college;
  const UniversityModel = deps.University || tbl_university;
  const HiringHistoryModel = deps.CompanyHiringHistory || tbl_company_hiring_history;
  const AuditModel = deps.AuditLog || tbl_audit_log;
  const getNow = typeof deps.nowFn === "function" ? deps.nowFn : () => new Date();

  const assertObjectId = (id, label = "ID", code = REMINDER_ERROR_CODES.INVALID_TARGET_ENTITY) => {
    if (!id || !mongoose.isValidObjectId(id)) {
      throw new BadRequestError(`Invalid ${label} format`, code);
    }
  };

  const resolveInstitutionalContext = async (actor, requestedCompanyId, mode = "read") => {
    let actorInstituteId = null;
    if (actor.role === "College" || actor.role === "University") {
      actorInstituteId = actor.userId ? String(actor.userId) : null;
    } else if (actor.role === "TPO") {
      const tpoDoc = await TpoModel.findById(actor.userId).lean();
      actorInstituteId = tpoDoc?.tpo_college_id ? String(tpoDoc.tpo_college_id) : null;
    }

    if (!actorInstituteId || !mongoose.isValidObjectId(actorInstituteId)) {
      throw new UnauthorizedError(
        "No institute context bound to this account",
        REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
      );
    }

    let company = null;
    if (requestedCompanyId) {
      assertObjectId(requestedCompanyId, "companyId");
      company = await CompanyModel.findById(requestedCompanyId).lean();
      if (
        !company ||
        company.is_deleted ||
        (mode === "write" &&
          (company.lifecycle_status !== COMPANY_MASTER_STATUS.ACTIVE ||
            company.company_verified !== COMPANY_VERIFICATION_STATUS.APPROVED))
      ) {
        throw new NotFoundError("Company not found", "COMPANY_NOT_FOUND");
      }
      if (company.institute_id && String(company.institute_id) !== actorInstituteId) {
        throw new UnauthorizedError(
          "Cross-institute company access denied",
          REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
        );
      }
    }

    return {
      isAdmin: false,
      isInstitutional: true,
      actorUserId: String(actor.userId),
      actorRole: actor.role,
      effectiveCompanyId: company ? String(company._id) : null,
      company,
      instituteId: actorInstituteId,
      canAssignOthers: true,
      canManageTeamReminders: true,
      permissions: Object.values(RECRUITER_PERMISSIONS),
    };
  };

  const resolveActorContext = async (actor, { requestedCompanyId = null, mode = "read" } = {}) => {
    if (!actor || !actor.role || !actor.userId) {
      throw new UnauthorizedError(
        "Authentication required",
        REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
      );
    }

    if (INSTITUTIONAL_ROLES.has(actor.role)) {
      return resolveInstitutionalContext(actor, requestedCompanyId, mode);
    }

    if (!["Admin", "Company", "Recruiter"].includes(actor.role)) {
      throw new UnauthorizedError(
        "Role is not authorized to access company follow-up reminders",
        REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
      );
    }

    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId,
      requiredPermission: actor.role === "Recruiter" ? RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT : null,
      mode,
      deps: { Company: CompanyModel, User: UserModel, CompanyRecruiter: RecruiterModel },
    });

    if (actor.role === "Recruiter" && mode === "write") {
      const hasWritePerm = (ctx.permissions || []).some((p) => RECRUITER_WRITE_PERMISSIONS.has(p));
      if (ctx.recruiterRole === "VIEWER" || !hasWritePerm) {
        throw new UnauthorizedError(
          "Read-only recruiter role cannot create or modify follow-up reminders",
          REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
        );
      }
    }

    const canManageTeamReminders =
      ctx.isAdmin ||
      ctx.actorRole === "Company" ||
      ctx.recruiterRole === "COMPANY_ADMIN" ||
      (ctx.permissions || []).includes(RECRUITER_PERMISSIONS.MANAGE_RECRUITERS);

    return {
      ...ctx,
      isInstitutional: false,
      canAssignOthers: canManageTeamReminders,
      canManageTeamReminders,
    };
  };

  const assertReminderWriteScope = async (actor, reminderId, { requireTeamPrivilege = false } = {}) => {
    assertObjectId(reminderId, "reminderId");
    const existing = await ReminderModel.findOne({
      _id: reminderId,
      is_deleted: { $ne: true },
    }).lean();

    if (!existing) {
      throw new NotFoundError("Follow-up reminder not found", REMINDER_ERROR_CODES.REMINDER_NOT_FOUND);
    }

    const ctx = await resolveActorContext(actor, {
      requestedCompanyId: String(existing.company_id),
      mode: "write",
    });

    if (ctx.isInstitutional) {
      if (!existing.institute_id || String(existing.institute_id) !== String(ctx.instituteId)) {
        throw new UnauthorizedError(
          "Cross-institute reminder access denied",
          REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
        );
      }
    } else if (!ctx.isAdmin && String(existing.company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError(
        "Cross-company reminder access denied",
        REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
      );
    }

    const isOwnerOrAssignee =
      String(existing.assigned_to_id) === String(ctx.actorUserId) ||
      String(existing.created_by_id) === String(ctx.actorUserId);

    if (requireTeamPrivilege && !ctx.canManageTeamReminders) {
      throw new UnauthorizedError(
        "Insufficient permission to reassign follow-up reminders",
        REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
      );
    }

    if (!isOwnerOrAssignee && !ctx.canManageTeamReminders) {
      throw new UnauthorizedError(
        "You can only modify your own follow-up reminders",
        REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
      );
    }

    return { existing, ctx };
  };

  const assertReminderReadScope = async (actor, reminderId) => {
    assertObjectId(reminderId, "reminderId");
    const existing = await ReminderModel.findOne({
      _id: reminderId,
      is_deleted: { $ne: true },
    }).lean();

    if (!existing) {
      throw new NotFoundError("Follow-up reminder not found", REMINDER_ERROR_CODES.REMINDER_NOT_FOUND);
    }

    const ctx = await resolveActorContext(actor, {
      requestedCompanyId: String(existing.company_id),
      mode: "read",
    });

    if (ctx.isInstitutional) {
      if (!existing.institute_id || String(existing.institute_id) !== String(ctx.instituteId)) {
        throw new UnauthorizedError(
          "Cross-institute reminder access denied",
          REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
        );
      }
    }

    return { existing, ctx };
  };

  const resolveAndValidateTarget = async (companyId, targetType, rawTargetId) => {
    const type = String(targetType || REMINDER_TARGET_TYPES.COMPANY).toUpperCase();
    if (!Object.values(REMINDER_TARGET_TYPES).includes(type)) {
      throw new BadRequestError(
        `target_entity_type must be one of: ${Object.values(REMINDER_TARGET_TYPES).join(", ")}`,
        REMINDER_ERROR_CODES.INVALID_TARGET_ENTITY,
      );
    }

    const targetId = type === REMINDER_TARGET_TYPES.COMPANY && !rawTargetId ? companyId : rawTargetId;
    assertObjectId(targetId, "target_entity_id", REMINDER_ERROR_CODES.INVALID_TARGET_ENTITY);

    if (type === REMINDER_TARGET_TYPES.COMPANY) {
      if (String(targetId) !== String(companyId)) {
        throw new BadRequestError(
          "Target company ID must match route company ID",
          REMINDER_ERROR_CODES.INVALID_TARGET_ENTITY,
        );
      }
      return { targetEntityType: type, targetEntityId: String(companyId) };
    }

    if (type === REMINDER_TARGET_TYPES.CONTACT) {
      const contact = await ContactModel.findOne({
        _id: targetId,
        company_id: companyId,
        is_deleted: { $ne: true },
      }).lean();
      if (!contact) {
        throw new BadRequestError(
          "Target contact does not belong to this company",
          REMINDER_ERROR_CODES.INVALID_TARGET_ENTITY,
        );
      }
      return { targetEntityType: type, targetEntityId: String(contact._id) };
    }

    if (type === REMINDER_TARGET_TYPES.HIRING_HISTORY) {
      const historyDoc = await HiringHistoryModel.findOne({
        _id: targetId,
        company_id: companyId,
        is_archived: { $ne: true },
      }).lean();
      if (!historyDoc) {
        throw new BadRequestError(
          "Target hiring history record does not belong to this company",
          REMINDER_ERROR_CODES.INVALID_TARGET_ENTITY,
        );
      }
      return { targetEntityType: type, targetEntityId: String(historyDoc._id) };
    }

    const recruiter = await RecruiterModel.findOne({
      company_id: companyId,
      status: RECRUITER_STATUS.ACTIVE,
      is_deleted: { $ne: true },
      $or: [{ _id: targetId }, { user_id: targetId }],
    }).lean();

    if (!recruiter) {
      throw new BadRequestError(
        "Target recruiter is not active or does not belong to this company",
        REMINDER_ERROR_CODES.INVALID_TARGET_ENTITY,
      );
    }

    return { targetEntityType: type, targetEntityId: String(recruiter._id) };
  };

  const resolveAndValidateAssignee = async (company, requestedAssigneeId, ctx) => {
    const companyId = String(company._id);
    const targetAssigneeId = requestedAssigneeId ? String(requestedAssigneeId) : String(ctx.actorUserId);
    assertObjectId(targetAssigneeId, "assigned_to_id", REMINDER_ERROR_CODES.INVALID_ASSIGNEE);

    if (targetAssigneeId !== String(ctx.actorUserId) && !ctx.canAssignOthers) {
      throw new UnauthorizedError(
        "You do not have permission to assign reminders to other users",
        REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED,
      );
    }

    if (targetAssigneeId === companyId) {
      return {
        assignedToId: companyId,
        assignedToModel: "tbl_company",
        assigneeRole: "Company",
      };
    }

    const recruiterAssoc = await RecruiterModel.findOne({
      company_id: companyId,
      user_id: targetAssigneeId,
      status: RECRUITER_STATUS.ACTIVE,
      is_deleted: { $ne: true },
    }).lean();

    if (recruiterAssoc) {
      const userDoc = await UserModel.findById(targetAssigneeId).lean();
      if (!userDoc || userDoc.is_active === false || userDoc.status !== "Active") {
        throw new BadRequestError(
          "Assigned recruiter user account is inactive",
          REMINDER_ERROR_CODES.INVALID_ASSIGNEE,
        );
      }
      return {
        assignedToId: String(userDoc._id),
        assignedToModel: "tbl_user",
        assigneeRole: "Recruiter",
      };
    }

    // If self-assigning as Admin / Institutional (College, TPO, University)
    if (
      targetAssigneeId === String(ctx.actorUserId) &&
      (ctx.isAdmin || ctx.isInstitutional)
    ) {
      return {
        assignedToId: targetAssigneeId,
        assignedToModel: ctx.actorRole,
        assigneeRole: ctx.actorRole,
      };
    }

    throw new BadRequestError(
      "Assigned user must be the company owner or an active recruiter of this company",
      REMINDER_ERROR_CODES.INVALID_ASSIGNEE,
    );
  };

  const cancelPendingNotifications = async (reminderId, scheduleVersion = null) => {
    const filter = {
      reminder_id: reminderId,
      status: { $in: [REMINDER_DELIVERY_STATUS.SCHEDULED, REMINDER_DELIVERY_STATUS.FAILED, REMINDER_DELIVERY_STATUS.PROCESSING] },
    };
    if (scheduleVersion !== null) {
      filter.schedule_version = scheduleVersion;
    }
    await NotificationModel.updateMany(filter, {
      $set: {
        status: REMINDER_DELIVERY_STATUS.CANCELLED,
        locked_at: null,
        locked_by: null,
        next_retry_at: null,
      },
    });
  };

  const createNotificationsForReminder = async (reminder, { assigneeRole = "Recruiter", now = getNow() } = {}) => {
    if (!reminder || reminder.mute_notifications || reminder.status !== REMINDER_STATUS.PENDING) {
      return [];
    }

    const scheduledFor = computeScheduledFor(
      reminder.due_at,
      reminder.notify_before_minutes,
      now,
    );
    const channels = resolveNotificationChannels(reminder.notification_channels);
    const docs = [];

    for (const channel of channels) {
      const idempotencyKey = buildNotificationIdempotencyKey(
        reminder._id,
        channel,
        reminder.schedule_version || 1,
      );
      const payload = {
        reminder_id: reminder._id,
        company_id: reminder.company_id,
        institute_id: reminder.institute_id || null,
        recipient_user_id: reminder.assigned_to_id,
        recipient_role: assigneeRole,
        channel,
        schedule_version: reminder.schedule_version || 1,
        scheduled_for: scheduledFor,
        idempotency_key: idempotencyKey,
        title: `Follow-up: ${reminder.title}`,
        message: reminder.description || `Follow-up reminder scheduled for ${new Date(reminder.due_at).toISOString()}`,
        status: REMINDER_DELIVERY_STATUS.SCHEDULED,
        attempt_count: 0,
        max_attempts: 3,
        next_retry_at: scheduledFor,
      };
      try {
        const created = await NotificationModel.create(payload);
        docs.push(created);
      } catch (err) {
        if (err?.code === 11000) {
          continue;
        }
        throw err;
      }
    }

    return docs;
  };

  const hydrateNamesForReminders = async (reminders) => {
    const namesMap = new Map();
    if (!Array.isArray(reminders) || reminders.length === 0) return namesMap;

    const companyIds = [...new Set(reminders.map((r) => String(r.company_id)).filter(Boolean))];
    const userIds = [
      ...new Set(
        reminders.flatMap((r) => [r.assigned_to_id, r.created_by_id].filter(Boolean).map(String)),
      ),
    ];
    const contactIds = reminders
      .filter((r) => r.target_entity_type === REMINDER_TARGET_TYPES.CONTACT && r.target_entity_id)
      .map((r) => String(r.target_entity_id));
    const recruiterIds = reminders
      .filter((r) => r.target_entity_type === REMINDER_TARGET_TYPES.RECRUITER && r.target_entity_id)
      .map((r) => String(r.target_entity_id));
    const historyIds = reminders
      .filter((r) => r.target_entity_type === REMINDER_TARGET_TYPES.HIRING_HISTORY && r.target_entity_id)
      .map((r) => String(r.target_entity_id));

    const [companies, users, contacts, recruiters, histories] = await Promise.all([
      companyIds.length ? CompanyModel.find({ _id: { $in: companyIds } }).lean() : [],
      userIds.length ? UserModel.find({ _id: { $in: userIds } }).lean() : [],
      contactIds.length ? ContactModel.find({ _id: { $in: contactIds } }).lean() : [],
      recruiterIds.length ? RecruiterModel.find({ _id: { $in: recruiterIds } }).lean() : [],
      historyIds.length ? HiringHistoryModel.find({ _id: { $in: historyIds } }).lean() : [],
    ]);

    for (const c of companies) {
      const label = c.company_name || c.display_name || "Company";
      namesMap.set(`COMPANY:${String(c._id)}`, label);
      namesMap.set(`ASSIGNEE:${String(c._id)}`, label);
    }
    for (const u of users) {
      const label = u.full_name || u.email || "User";
      namesMap.set(`ASSIGNEE:${String(u._id)}`, label);
    }
    for (const ct of contacts) {
      const fullName = [ct.first_name, ct.last_name].filter(Boolean).join(" ").trim();
      namesMap.set(`CONTACT:${String(ct._id)}`, fullName || ct.email || "Contact");
    }
    for (const rec of recruiters) {
      const linkedUser = namesMap.get(`ASSIGNEE:${String(rec.user_id)}`);
      namesMap.set(
        `RECRUITER:${String(rec._id)}`,
        linkedUser || rec.recruiter_role || "Recruiter",
      );
    }
    for (const h of histories) {
      namesMap.set(
        `HIRING_HISTORY:${String(h._id)}`,
        `${h.role_title_snapshot || "Hiring Cycle"} (${h.hiring_year || ""})`.trim(),
      );
    }

    return namesMap;
  };

  const logReminderActivity = async ({
    ctx,
    reminder,
    action,
    changedFields = [],
    previousValues = {},
    newValues = {},
    requestMeta = {},
  }) => {
    await recordAuditLog(
      {
        actorId: ctx.actorUserId,
        actorRole: ctx.actorRole,
        targetUserId: reminder.assigned_to_id,
        targetModel: "tbl_company_reminder",
        targetId: reminder._id,
        companyId: reminder.company_id,
        instituteId: reminder.institute_id || null,
        action,
        relatedEntityType: "CompanyReminder",
        relatedEntityId: reminder._id,
        eventKey: `reminder:${reminder._id}:${action}:v${reminder.schedule_version || 1}:${Date.now()}`,
        changedFields,
        previousValues: sanitizeAuditValues({
          ...previousValues,
          company_id: String(reminder.company_id),
        }),
        newValues: sanitizeAuditValues({
          ...newValues,
          company_id: String(reminder.company_id),
          title: reminder.title,
        }),
        ipAddress: requestMeta.ipAddress || "",
        userAgent: requestMeta.userAgent || "",
      },
      AuditModel,
    );
  };

  const createReminder = async (actor, companyId, body = {}, requestMeta = {}) => {
    assertNoUnsafePayloadKeys(body);
    assertObjectId(companyId, "companyId");

    if (
      Object.prototype.hasOwnProperty.call(body, "status") &&
      String(body.status).toUpperCase() !== REMINDER_STATUS.PENDING
    ) {
      throw new BadRequestError(
        "New reminders must be created in PENDING status",
        REMINDER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    const ctx = await resolveActorContext(actor, { requestedCompanyId: companyId, mode: "write" });
    const company = ctx.company;
    if (!company || company.is_deleted) {
      throw new NotFoundError("Company not found", "COMPANY_NOT_FOUND");
    }

    const now = getNow();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title || title.length > 200) {
      throw new BadRequestError("Title is required (max 200 chars)", REMINDER_ERROR_CODES.INVALID_NOTIFICATION_CONFIG);
    }
    const description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "";
    const dueAt = parseAndValidateDueAt(body.due_at, now);
    const timezone = parseAndValidateTimezone(body.timezone);
    const { notifyBeforeMinutes, notificationChannels, muteNotifications } = parseNotificationConfig({
      notify_before_minutes: body.notify_before_minutes ?? 30,
      notification_channels: body.notification_channels ?? REMINDER_NOTIFICATION_CHANNELS.BOTH,
      mute_notifications: body.mute_notifications ?? false,
    });

    const { targetEntityType, targetEntityId } = await resolveAndValidateTarget(
      String(company._id),
      body.target_entity_type || REMINDER_TARGET_TYPES.COMPANY,
      body.target_entity_id,
    );

    const { assignedToId, assignedToModel, assigneeRole } = await resolveAndValidateAssignee(
      company,
      body.assigned_to_id,
      ctx,
    );

    const effectiveInstituteId = ctx.isInstitutional
      ? ctx.instituteId
      : company.institute_id || ctx.instituteId || null;

    const scheduledFor = muteNotifications
      ? null
      : computeScheduledFor(dueAt, notifyBeforeMinutes, now);

    const created = await ReminderModel.create({
      company_id: company._id,
      institute_id: effectiveInstituteId,
      target_entity_type: targetEntityType,
      target_entity_id: targetEntityId,
      title,
      description,
      assigned_to_id: assignedToId,
      assigned_to_model: assignedToModel,
      created_by_id: ctx.actorUserId,
      created_by_role: ctx.actorRole,
      due_at: dueAt,
      timezone,
      notify_before_minutes: notifyBeforeMinutes,
      notification_channels: notificationChannels,
      mute_notifications: muteNotifications,
      next_notification_at: scheduledFor,
      notification_delivery_status: muteNotifications
        ? REMINDER_DELIVERY_STATUS.CANCELLED
        : REMINDER_DELIVERY_STATUS.SCHEDULED,
      schedule_version: 1,
      status: REMINDER_STATUS.PENDING,
    });

    await createNotificationsForReminder(created, { assigneeRole, now });

    await logReminderActivity({
      ctx,
      reminder: created,
      action: "REMINDER_CREATED",
      changedFields: ["title", "due_at", "target_entity_type", "assigned_to_id"],
      newValues: {
        due_at: created.due_at,
        timezone: created.timezone,
        target_entity_type: created.target_entity_type,
        assigned_to_id: String(created.assigned_to_id),
      },
      requestMeta,
    });

    const namesMap = await hydrateNamesForReminders([created]);
    return toCompanyReminderDto(created, { now, namesMap });
  };

  const buildListQueryAndSort = ({ baseFilter, query = {}, now = getNow() }) => {
    const filter = { ...baseFilter, is_deleted: { $ne: true } };
    const statusParam = typeof query.status === "string" ? query.status.trim().toUpperCase() : "";

    if (statusParam === "OVERDUE") {
      filter.status = REMINDER_STATUS.PENDING;
      filter.due_at = { ...(filter.due_at || {}), $lt: now };
    } else if (statusParam === "UPCOMING") {
      filter.status = REMINDER_STATUS.PENDING;
      filter.due_at = { ...(filter.due_at || {}), $gte: now };
    } else if (Object.values(REMINDER_STATUS).includes(statusParam)) {
      filter.status = statusParam;
    }

    if (query.assigned_to_id && mongoose.isValidObjectId(query.assigned_to_id)) {
      filter.assigned_to_id = query.assigned_to_id;
    }
    if (query.target_entity_type && Object.values(REMINDER_TARGET_TYPES).includes(String(query.target_entity_type).toUpperCase())) {
      filter.target_entity_type = String(query.target_entity_type).toUpperCase();
    }
    if (query.target_entity_id && mongoose.isValidObjectId(query.target_entity_id)) {
      filter.target_entity_id = query.target_entity_id;
    }

    if (query.from) {
      const fromDate = new Date(query.from);
      if (Number.isNaN(fromDate.getTime())) {
        throw new BadRequestError("Invalid 'from' date", REMINDER_ERROR_CODES.INVALID_DUE_AT);
      }
      filter.due_at = { ...(filter.due_at || {}), $gte: fromDate };
    }
    if (query.to) {
      const toDate = new Date(query.to);
      if (Number.isNaN(toDate.getTime())) {
        throw new BadRequestError("Invalid 'to' date", REMINDER_ERROR_CODES.INVALID_DUE_AT);
      }
      filter.due_at = { ...(filter.due_at || {}), $lte: toDate };
    }
    if (query.search && String(query.search).trim()) {
      const regex = new RegExp(
        String(query.search)
          .trim()
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        "i",
      );
      filter.$or = [{ title: regex }, { description: regex }];
    }

    const parsedLimit = Number(query.limit);
    const limit =
      Number.isInteger(parsedLimit) && parsedLimit >= MIN_LIMIT && parsedLimit <= MAX_LIMIT
        ? parsedLimit
        : 20;
    const page = Number.isInteger(Number(query.page)) && Number(query.page) > 0 ? Number(query.page) : 1;
    const skip = (page - 1) * limit;

    return { filter, limit, page, skip };
  };

  const listCompanyReminders = async (actor, companyId, query = {}) => {
    assertObjectId(companyId, "companyId");
    const ctx = await resolveActorContext(actor, { requestedCompanyId: companyId, mode: "read" });
    const now = getNow();

    const baseFilter = { company_id: companyId };
    if (ctx.isInstitutional) {
      baseFilter.institute_id = ctx.instituteId;
    }

    const { filter, limit, page, skip } = buildListQueryAndSort({ baseFilter, query, now });

    const [items, total] = await Promise.all([
      ReminderModel.find(filter).sort({ due_at: 1, createdAt: -1 }).skip(skip).limit(limit).lean(),
      ReminderModel.countDocuments(filter),
    ]);

    const namesMap = await hydrateNamesForReminders(items);
    return {
      items: items.map((doc) => toCompanyReminderDto(doc, { now, namesMap })),
      pagination: {
        total,
        page,
        limit,
        total_pages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  };

  const listMyReminders = async (actor, query = {}) => {
    const ctx = await resolveActorContext(actor, { mode: "read" });
    const now = getNow();

    const baseFilter = { assigned_to_id: ctx.actorUserId };
    if (ctx.effectiveCompanyId) {
      baseFilter.company_id = ctx.effectiveCompanyId;
    }
    if (ctx.isInstitutional) {
      baseFilter.institute_id = ctx.instituteId;
    }

    const { filter, limit, page, skip } = buildListQueryAndSort({ baseFilter, query, now });

    const [items, total, overdueCount] = await Promise.all([
      ReminderModel.find(filter).sort({ due_at: 1, createdAt: -1 }).skip(skip).limit(limit).lean(),
      ReminderModel.countDocuments(filter),
      ReminderModel.countDocuments({
        ...baseFilter,
        status: REMINDER_STATUS.PENDING,
        due_at: { $lt: now },
        is_deleted: { $ne: true },
      }),
    ]);

    const namesMap = await hydrateNamesForReminders(items);
    return {
      items: items.map((doc) => toCompanyReminderDto(doc, { now, namesMap })),
      overdue_count: overdueCount,
      pagination: {
        total,
        page,
        limit,
        total_pages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  };

  const getReminderById = async (actor, reminderId) => {
    const { existing } = await assertReminderReadScope(actor, reminderId);
    const now = getNow();
    const namesMap = await hydrateNamesForReminders([existing]);
    return toCompanyReminderDto(existing, { now, namesMap });
  };

  const updateReminder = async (actor, reminderId, body = {}, requestMeta = {}) => {
    assertNoUnsafePayloadKeys(body);
    const DISALLOWED_UPDATE_FIELDS = [
      "status",
      "company_id",
      "institute_id",
      "created_by_id",
      "created_by_role",
      "completed_at",
      "completed_by_id",
      "cancelled_at",
      "cancelled_by_id",
      "schedule_version",
    ];
    for (const field of DISALLOWED_UPDATE_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        throw new BadRequestError(
          `Field '${field}' cannot be updated directly`,
          REMINDER_ERROR_CODES.INVALID_STATUS_TRANSITION,
        );
      }
    }
    const { existing, ctx } = await assertReminderWriteScope(actor, reminderId);

    if (existing.status !== REMINDER_STATUS.PENDING) {
      throw new ConflictError(
        `Only PENDING reminders can be edited (current status: ${existing.status})`,
        REMINDER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    const now = getNow();
    const updates = { updated_by_id: ctx.actorUserId };
    let needsNotificationResync = false;

    if (body.title !== undefined) {
      const nextTitle = typeof body.title === "string" ? body.title.trim() : "";
      if (!nextTitle || nextTitle.length > 200) {
        throw new BadRequestError("Title must be 1..200 characters", REMINDER_ERROR_CODES.INVALID_NOTIFICATION_CONFIG);
      }
      updates.title = nextTitle;
    }

    if (body.description !== undefined) {
      updates.description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "";
    }

    if (body.target_entity_type !== undefined || body.target_entity_id !== undefined) {
      const { targetEntityType, targetEntityId } = await resolveAndValidateTarget(
        String(existing.company_id),
        body.target_entity_type || existing.target_entity_type,
        body.target_entity_id || existing.target_entity_id,
      );
      updates.target_entity_type = targetEntityType;
      updates.target_entity_id = targetEntityId;
    }

    if (
      body.notify_before_minutes !== undefined ||
      body.notification_channels !== undefined ||
      body.mute_notifications !== undefined
    ) {
      const cfg = parseNotificationConfig({
        notify_before_minutes: body.notify_before_minutes ?? existing.notify_before_minutes,
        notification_channels: body.notification_channels ?? existing.notification_channels,
        mute_notifications: body.mute_notifications ?? existing.mute_notifications,
      });
      updates.notify_before_minutes = cfg.notifyBeforeMinutes;
      updates.notification_channels = cfg.notificationChannels;
      updates.mute_notifications = cfg.muteNotifications;
      updates.schedule_version = (existing.schedule_version || 1) + 1;
      updates.next_notification_at = cfg.muteNotifications
        ? null
        : computeScheduledFor(existing.due_at, cfg.notifyBeforeMinutes, now);
      updates.notification_delivery_status = cfg.muteNotifications
        ? REMINDER_DELIVERY_STATUS.CANCELLED
        : REMINDER_DELIVERY_STATUS.SCHEDULED;
      needsNotificationResync = true;
    }

    const updated = await ReminderModel.findOneAndUpdate(
      { _id: existing._id, status: REMINDER_STATUS.PENDING, is_deleted: { $ne: true } },
      { $set: updates },
      { new: true },
    );

    if (!updated) {
      throw new ConflictError(
        "Reminder state changed concurrently",
        REMINDER_ERROR_CODES.CONCURRENT_REMINDER_MODIFICATION,
      );
    }

    if (needsNotificationResync) {
      await cancelPendingNotifications(updated._id, existing.schedule_version || 1);
      await createNotificationsForReminder(updated, {
        assigneeRole: updated.assigned_to_model === "tbl_company" ? "Company" : "Recruiter",
        now,
      });
    }

    const namesMap = await hydrateNamesForReminders([updated]);
    return toCompanyReminderDto(updated, { now, namesMap });
  };

  const completeReminder = async (actor, reminderId, _body = {}, requestMeta = {}) => {
    const { existing, ctx } = await assertReminderWriteScope(actor, reminderId);
    const now = getNow();

    const updated = await ReminderModel.findOneAndUpdate(
      { _id: existing._id, status: REMINDER_STATUS.PENDING, is_deleted: { $ne: true } },
      {
        $set: {
          status: REMINDER_STATUS.COMPLETED,
          completed_at: now,
          completed_by_id: ctx.actorUserId,
          updated_by_id: ctx.actorUserId,
          next_notification_at: null,
          notification_delivery_status: REMINDER_DELIVERY_STATUS.CANCELLED,
        },
      },
      { new: true },
    );

    if (!updated) {
      throw new ConflictError(
        `Reminder cannot be completed from status '${existing.status}'`,
        REMINDER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    await cancelPendingNotifications(updated._id);

    await logReminderActivity({
      ctx,
      reminder: updated,
      action: "REMINDER_COMPLETED",
      changedFields: ["status", "completed_at"],
      previousValues: { status: existing.status },
      newValues: { status: REMINDER_STATUS.COMPLETED, completed_at: now },
      requestMeta,
    });

    const namesMap = await hydrateNamesForReminders([updated]);
    return toCompanyReminderDto(updated, { now, namesMap });
  };

  const cancelReminder = async (actor, reminderId, body = {}, requestMeta = {}) => {
    assertNoUnsafePayloadKeys(body);
    const { existing, ctx } = await assertReminderWriteScope(actor, reminderId);
    const now = getNow();
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";

    const updated = await ReminderModel.findOneAndUpdate(
      { _id: existing._id, status: REMINDER_STATUS.PENDING, is_deleted: { $ne: true } },
      {
        $set: {
          status: REMINDER_STATUS.CANCELLED,
          cancelled_at: now,
          cancelled_by_id: ctx.actorUserId,
          cancellation_reason: reason,
          updated_by_id: ctx.actorUserId,
          next_notification_at: null,
          notification_delivery_status: REMINDER_DELIVERY_STATUS.CANCELLED,
        },
      },
      { new: true },
    );

    if (!updated) {
      throw new ConflictError(
        `Reminder cannot be cancelled from status '${existing.status}'`,
        REMINDER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    await cancelPendingNotifications(updated._id);

    await logReminderActivity({
      ctx,
      reminder: updated,
      action: "REMINDER_CANCELLED",
      changedFields: ["status", "cancelled_at", ...(reason ? ["cancellation_reason"] : [])],
      previousValues: { status: existing.status },
      newValues: { status: REMINDER_STATUS.CANCELLED, reason },
      requestMeta,
    });

    const namesMap = await hydrateNamesForReminders([updated]);
    return toCompanyReminderDto(updated, { now, namesMap });
  };

  const rescheduleReminder = async (actor, reminderId, body = {}, requestMeta = {}) => {
    assertNoUnsafePayloadKeys(body);
    const { existing, ctx } = await assertReminderWriteScope(actor, reminderId);

    if (existing.status !== REMINDER_STATUS.PENDING) {
      throw new ConflictError(
        `Cannot reschedule reminder in status '${existing.status}'`,
        REMINDER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    const now = getNow();
    const nextDueAt = parseAndValidateDueAt(body.due_at, now);
    const nextTimezone = parseAndValidateTimezone(body.timezone ?? existing.timezone);
    const cfg = parseNotificationConfig({
      notify_before_minutes: body.notify_before_minutes ?? existing.notify_before_minutes,
      notification_channels: body.notification_channels ?? existing.notification_channels,
      mute_notifications: body.mute_notifications ?? existing.mute_notifications,
    });
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";

    const prevVersion = existing.schedule_version || 1;
    const nextVersion = prevVersion + 1;
    const nextNotificationAt = cfg.muteNotifications
      ? null
      : computeScheduledFor(nextDueAt, cfg.notifyBeforeMinutes, now);

    const historyEntry = {
      previous_due_at: existing.due_at,
      new_due_at: nextDueAt,
      previous_timezone: existing.timezone || "UTC",
      new_timezone: nextTimezone,
      reason,
      changed_by_id: ctx.actorUserId,
      changed_by_role: ctx.actorRole,
      changed_at: now,
    };

    const updated = await ReminderModel.findOneAndUpdate(
      {
        _id: existing._id,
        status: REMINDER_STATUS.PENDING,
        schedule_version: prevVersion,
        is_deleted: { $ne: true },
      },
      {
        $set: {
          due_at: nextDueAt,
          timezone: nextTimezone,
          notify_before_minutes: cfg.notifyBeforeMinutes,
          notification_channels: cfg.notificationChannels,
          mute_notifications: cfg.muteNotifications,
          schedule_version: nextVersion,
          next_notification_at: nextNotificationAt,
          notification_delivery_status: cfg.muteNotifications
            ? REMINDER_DELIVERY_STATUS.CANCELLED
            : REMINDER_DELIVERY_STATUS.SCHEDULED,
          updated_by_id: ctx.actorUserId,
        },
        $push: {
          reschedule_history: historyEntry,
        },
      },
      { new: true },
    );

    if (!updated) {
      throw new ConflictError(
        "Reminder was modified concurrently; please reload and retry reschedule",
        REMINDER_ERROR_CODES.CONCURRENT_REMINDER_MODIFICATION,
      );
    }

    await cancelPendingNotifications(updated._id, prevVersion);
    await createNotificationsForReminder(updated, {
      assigneeRole: updated.assigned_to_model === "tbl_company" ? "Company" : "Recruiter",
      now,
    });

    await logReminderActivity({
      ctx,
      reminder: updated,
      action: "REMINDER_RESCHEDULED",
      changedFields: ["due_at", "timezone", "schedule_version"],
      previousValues: { due_at: existing.due_at, timezone: existing.timezone },
      newValues: { due_at: nextDueAt, timezone: nextTimezone, reason },
      requestMeta,
    });

    const namesMap = await hydrateNamesForReminders([updated]);
    return toCompanyReminderDto(updated, { now, namesMap });
  };

  const reassignReminder = async (actor, reminderId, body = {}, requestMeta = {}) => {
    assertNoUnsafePayloadKeys(body);
    const { existing, ctx } = await assertReminderWriteScope(actor, reminderId, {
      requireTeamPrivilege: true,
    });

    if (existing.status !== REMINDER_STATUS.PENDING) {
      throw new ConflictError(
        `Cannot reassign reminder in status '${existing.status}'`,
        REMINDER_ERROR_CODES.INVALID_STATUS_TRANSITION,
      );
    }

    const company = ctx.company || (await CompanyModel.findById(existing.company_id).lean());
    if (!company || company.is_deleted) {
      throw new NotFoundError("Company not found", "COMPANY_NOT_FOUND");
    }

    const { assignedToId, assignedToModel, assigneeRole } = await resolveAndValidateAssignee(
      company,
      body.assigned_to_id,
      ctx,
    );

    const now = getNow();
    const prevVersion = existing.schedule_version || 1;
    const nextVersion = prevVersion + 1;

    const updated = await ReminderModel.findOneAndUpdate(
      { _id: existing._id, status: REMINDER_STATUS.PENDING, is_deleted: { $ne: true } },
      {
        $set: {
          assigned_to_id: assignedToId,
          assigned_to_model: assignedToModel,
          schedule_version: nextVersion,
          updated_by_id: ctx.actorUserId,
        },
      },
      { new: true },
    );

    if (!updated) {
      throw new ConflictError(
        "Reminder state changed concurrently",
        REMINDER_ERROR_CODES.CONCURRENT_REMINDER_MODIFICATION,
      );
    }

    await cancelPendingNotifications(updated._id, prevVersion);
    await createNotificationsForReminder(updated, { assigneeRole, now });

    await logReminderActivity({
      ctx,
      reminder: updated,
      action: "REMINDER_REASSIGNED",
      changedFields: ["assigned_to_id"],
      previousValues: { assigned_to_id: String(existing.assigned_to_id) },
      newValues: { assigned_to_id: assignedToId },
      requestMeta,
    });

    const namesMap = await hydrateNamesForReminders([updated]);
    return toCompanyReminderDto(updated, { now, namesMap });
  };

  const listMyInAppNotifications = async (actor, query = {}) => {
    if (!actor || !actor.userId) {
      throw new UnauthorizedError("Authentication required", REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED);
    }
    const filter = {
      recipient_user_id: actor.userId,
      channel: "IN_APP",
      status: { $in: [REMINDER_DELIVERY_STATUS.DELIVERED, REMINDER_DELIVERY_STATUS.SENT] },
    };
    if (String(query.unread_only) === "true") {
      filter.read_at = null;
    }
    const limit = Math.min(50, Math.max(1, Number(query.limit) || 20));
    const [items, unreadCount] = await Promise.all([
      NotificationModel.find(filter).sort({ createdAt: -1 }).limit(limit).lean(),
      NotificationModel.countDocuments({
        recipient_user_id: actor.userId,
        channel: "IN_APP",
        status: { $in: [REMINDER_DELIVERY_STATUS.DELIVERED, REMINDER_DELIVERY_STATUS.SENT] },
        read_at: null,
      }),
    ]);

    return {
      items: items.map((n) => ({
        id: String(n._id),
        reminder_id: String(n.reminder_id),
        company_id: String(n.company_id),
        title: n.title,
        message: n.message,
        scheduled_for: n.scheduled_for,
        sent_at: n.sent_at,
        read_at: n.read_at,
        status: n.status,
      })),
      unread_count: unreadCount,
    };
  };

  const markNotificationRead = async (actor, notificationId) => {
    if (!actor || !actor.userId) {
      throw new UnauthorizedError("Authentication required", REMINDER_ERROR_CODES.REMINDER_ACCESS_DENIED);
    }
    assertObjectId(notificationId, "notificationId");
    const now = getNow();
    const updated = await NotificationModel.findOneAndUpdate(
      {
        _id: notificationId,
        recipient_user_id: actor.userId,
        channel: "IN_APP",
      },
      { $set: { read_at: now } },
      { new: true },
    );
    if (!updated) {
      throw new NotFoundError("Notification not found", REMINDER_ERROR_CODES.REMINDER_NOT_FOUND);
    }
    return {
      id: String(updated._id),
      read_at: updated.read_at,
    };
  };

  const getReminderMeta = () => ({
    statuses: Object.values(REMINDER_STATUS),
    target_types: Object.values(REMINDER_TARGET_TYPES),
    notification_offsets: REMINDER_NOTIFICATION_OFFSETS,
    notification_channels: Object.values(REMINDER_NOTIFICATION_CHANNELS),
    delivery_statuses: Object.values(REMINDER_DELIVERY_STATUS),
  });

  return {
    getReminderMeta,
    createReminder,
    listCompanyReminders,
    listMyReminders,
    getReminderById,
    updateReminder,
    completeReminder,
    cancelReminder,
    rescheduleReminder,
    reassignReminder,
    listMyInAppNotifications,
    markNotificationRead,
    resolveRecipientLookupModels: {
      UserModel,
      CompanyModel,
      AdminModel,
      TpoModel,
      CollegeModel,
      UniversityModel,
    },
  };
};

export const companyReminderService = createCompanyReminderService();
export default companyReminderService;
