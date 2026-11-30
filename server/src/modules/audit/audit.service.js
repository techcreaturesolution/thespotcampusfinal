import tbl_audit_log from "./auditLog.model.js";
import {
  COMPANY_ACTIVITY_EVENTS,
  COMPANY_ACTIVITY_VISIBILITY,
} from "../../utils/constants.js";

const SENSITIVE_KEYS = new Set([
  "password",
  "student_password",
  "admin_password",
  "company_password",
  "college_password",
  "university_password",
  "tpo_password",
  "token",
  "token_hash",
  "rawtoken",
  "invite_token",
  "secret",
  "jwt",
]);

/**
 * Remove sensitive authentication keys before persisting audit snapshots.
 */
export const sanitizeAuditValues = (values) => {
  if (!values || typeof values !== "object") return {};
  const cleaned = {};
  for (const [key, val] of Object.entries(values)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) continue;
    cleaned[key] = val;
  }
  return cleaned;
};

/**
 * Record an audit log entry (and derived company activity timeline classification)
 * without blocking core business flows on transient log errors or duplicate retries.
 */
export const recordAuditLog = async (
  {
    actorId,
    actorRole,
    targetUserId,
    targetModel,
    targetId,
    companyId = null,
    instituteId = null,
    collegeId = null,
    universityId = null,
    action,
    eventCategory = null,
    relatedEntityType = "",
    relatedEntityId = null,
    visibility = null,
    eventTimestamp = null,
    eventKey = null,
    changedFields = [],
    previousValues = {},
    newValues = {},
    ipAddress = "",
    userAgent = "",
  },
  AuditModel = tbl_audit_log,
) => {
  try {
    const eventMeta = COMPANY_ACTIVITY_EVENTS[action] || null;
    const derivedCompanyId =
      companyId ||
      (targetModel === "tbl_company" ? targetId : null) ||
      newValues?.company_id ||
      previousValues?.company_id ||
      null;
    const derivedVisibility =
      visibility ||
      eventMeta?.defaultVisibility ||
      COMPANY_ACTIVITY_VISIBILITY.ADMIN_AUDIT_ONLY;

    return await AuditModel.create({
      actor_id: actorId,
      actor_role: actorRole,
      target_user_id: targetUserId,
      target_model: targetModel,
      target_id: targetId,
      company_id: derivedCompanyId || null,
      institute_id: instituteId || null,
      college_id: collegeId || null,
      university_id: universityId || null,
      action,
      event_category: eventCategory || eventMeta?.category || "OTHER",
      related_entity_type: relatedEntityType || eventMeta?.entityType || "",
      related_entity_id: relatedEntityId || targetId || null,
      visibility: derivedVisibility,
      event_timestamp: eventTimestamp || new Date(),
      event_key: eventKey ? String(eventKey).slice(0, 120) : null,
      changed_fields: changedFields,
      previous_values: sanitizeAuditValues(previousValues),
      new_values: sanitizeAuditValues(newValues),
      ip_address: ipAddress,
      user_agent: userAgent,
    });
  } catch (err) {
    if (err?.code === 11000) {
      // Idempotent duplicate event_key ignored safely
      return null;
    }
    console.error("Audit log error:", err.message);
    return null;
  }
};
