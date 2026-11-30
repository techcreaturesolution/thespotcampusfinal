/**
 * S2-10 — Company Access and Permissions
 * companyPolicy.js — Centralized Company authorization policy helpers.
 *
 * Rules:
 * - All institute isolation checks use `institute_id` (never `college_id`)
 * - Backend enforces ALL security; frontend guards are UX only
 * - No new RBAC system; reuses existing roles and permission constants
 * - Throws UnauthorizedError / NotFoundError — never 500 for auth failures
 */

import { UnauthorizedError, NotFoundError } from "../errors/customErrors.js";
import {
  COMPANY_MASTER_STATUS,
  COMPANY_MASTER_PERMISSIONS,
  COMPANY_MASTER_ROLE_PERMISSIONS,
  RECRUITER_PERMISSIONS,
} from "./constants.js";

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Returns true if the platform actor has the given COMPANY_MASTER_PERMISSIONS key.
 * @param {{ role: string }} actor
 * @param {string} permission — one of COMPANY_MASTER_PERMISSIONS values
 */
function platformActorHas(actor, permission) {
  const perms = COMPANY_MASTER_ROLE_PERMISSIONS[actor?.role] ?? [];
  return perms.includes(permission);
}

/**
 * Returns true if the recruiter actor has the given RECRUITER_PERMISSIONS key.
 * `actor.recruiterPermissions` is an array populated by requireCompanyPermission middleware.
 * @param {{ role: string, recruiterPermissions?: string[] }} actor
 * @param {string} permission — one of RECRUITER_PERMISSIONS values
 */
function recruiterActorHas(actor, permission) {
  if (actor?.role !== "Recruiter") return false;
  return Array.isArray(actor.recruiterPermissions) &&
    actor.recruiterPermissions.includes(permission);
}

/**
 * Returns true if the actor is a platform-level Admin.
 */
function isAdmin(actor) {
  return actor?.role === "Admin";
}

// ---------------------------------------------------------------------------
// Institute isolation
// ---------------------------------------------------------------------------

/**
 * Asserts that the actor belongs to the same institute as the company.
 * Skips the check for Admin role (they are cross-institute).
 *
 * @param {{ role: string, userId?: string, instituteId?: string, recruiterInstituteId?: string }} actor
 * @param {{ institute_id?: string | { toString: () => string } }} company
 * @param {string} [errorLabel="Company"] — used in the error message
 */
export function assertInstituteScope(actor, company, errorLabel = "Company") {
  if (isAdmin(actor)) return; // Admins are cross-institute

  const actorInstituteId =
    actor.recruiterInstituteId
      ? String(actor.recruiterInstituteId)
      : actor.instituteId
        ? String(actor.instituteId)
        : null;

  const companyInstituteId = company?.institute_id
    ? String(company.institute_id)
    : null;

  // If neither side has an institute_id, skip (might be legacy/unscoped record)
  if (!actorInstituteId || !companyInstituteId) return;

  if (actorInstituteId !== companyInstituteId) {
    // Return 404 (not 403) to avoid leaking existence of cross-institute records
    throw new NotFoundError(`${errorLabel} not found`);
  }
}

// ---------------------------------------------------------------------------
// Company existence guard
// ---------------------------------------------------------------------------

/**
 * Asserts that the company document exists and is not null.
 * @param {object|null} company
 * @param {string} [label="Company"]
 */
export function assertCompanyExists(company, label = "Company") {
  if (!company) throw new NotFoundError(`${label} not found`);
}

// ---------------------------------------------------------------------------
// View permission
// ---------------------------------------------------------------------------

/**
 * Asserts the actor can view the company record.
 * - Archived companies are hidden from non-Admin platform roles.
 * - Recruiters may view their own company (checked by middleware).
 *
 * @param {{ role: string }} actor
 * @param {{ lifecycle_status?: string }} company
 */
export function assertCanViewCompany(actor, company) {
  assertCompanyExists(company);

  // Archived companies → only Admin can view
  if (
    company.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED &&
    !isAdmin(actor)
  ) {
    throw new NotFoundError("Company not found");
  }

  // Recruiter: access is controlled by requireCompanyPermission middleware
  // which already called resolveCompanyRecruitmentActor. Trust the middleware.
  if (actor?.role === "Recruiter") return;

  if (!platformActorHas(actor, COMPANY_MASTER_PERMISSIONS.VIEW_COMPANY)) {
    throw new UnauthorizedError("You do not have permission to view this company");
  }
}

// ---------------------------------------------------------------------------
// Update permission
// ---------------------------------------------------------------------------

/**
 * Asserts the actor can update the company's profile fields.
 *
 * Rules:
 * - Admin: always
 * - Company role: only their own company document
 * - Recruiter with COMPANY_ADMIN role: their associated company
 * - TPO/College/University/Student: read-only → denied
 *
 * @param {{ role: string, userId?: string }} actor
 * @param {{ _id?: string, company_user_id?: string }} company
 */
export function assertCanUpdateCompany(actor, company) {
  assertCompanyExists(company);

  if (isAdmin(actor)) return;

  if (actor?.role === "Company") {
    // Company user can only edit their own record
    const companyUserId = company.company_user_id
      ? String(company.company_user_id)
      : company._id
        ? String(company._id)
        : null;
    const actorId = actor.userId ? String(actor.userId) : null;
    if (companyUserId && actorId && companyUserId !== actorId) {
      throw new UnauthorizedError("You can only update your own company profile");
    }
    return;
  }

  if (actor?.role === "Recruiter") {
    if (!recruiterActorHas(actor, RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS)) {
      // COMPANY_ADMIN recruiter role has full edit
      throw new UnauthorizedError("Insufficient recruiter permissions to update company");
    }
    return;
  }

  throw new UnauthorizedError("You do not have permission to update this company");
}

// ---------------------------------------------------------------------------
// Lifecycle management permission
// ---------------------------------------------------------------------------

/**
 * Asserts the actor can perform a lifecycle/state management action on a company.
 *
 * Rules:
 * - Admin: always (all transitions)
 * - TPO: can Activate / Deactivate (not Suspend / Archive / Restore)
 * - Company: cannot manage its own lifecycle
 * - Recruiter: cannot manage lifecycle (they are guests)
 *
 * @param {{ role: string }} actor
 * @param {{ lifecycle_status?: string }} company
 * @param {string} targetStatus — the requested new status
 */
export function assertCanManageLifecycle(actor, company, targetStatus) {
  assertCompanyExists(company);

  if (isAdmin(actor)) return;

  const privilegedTransitions = [
    COMPANY_MASTER_STATUS.SUSPENDED,
    COMPANY_MASTER_STATUS.ARCHIVED,
  ];

  if (actor?.role === "TPO") {
    if (privilegedTransitions.includes(targetStatus)) {
      throw new UnauthorizedError("TPO cannot suspend or archive a company");
    }
    return;
  }

  throw new UnauthorizedError(
    "Only Admin or TPO can manage company lifecycle status"
  );
}

// ---------------------------------------------------------------------------
// Contact management permission
// ---------------------------------------------------------------------------

/**
 * Asserts the actor can manage (create/update/archive) company contacts.
 *
 * @param {{ role: string, recruiterPermissions?: string[] }} actor
 * @param {{ lifecycle_status?: string }} company
 */
export function assertCanManageContacts(actor, company) {
  assertCompanyExists(company);

  if (
    company.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED ||
    company.lifecycle_status === COMPANY_MASTER_STATUS.SUSPENDED
  ) {
    if (!isAdmin(actor)) {
      throw new UnauthorizedError(
        "Cannot manage contacts for an archived or suspended company"
      );
    }
  }

  if (isAdmin(actor)) return;

  if (actor?.role === "Company") return;

  if (actor?.role === "Recruiter") {
    if (
      recruiterActorHas(actor, RECRUITER_PERMISSIONS.MANAGE_COMPANY_CONTACTS)
    ) {
      return;
    }
    throw new UnauthorizedError(
      "Insufficient recruiter permissions to manage contacts"
    );
  }

  if (actor?.role === "TPO") return;

  throw new UnauthorizedError("You do not have permission to manage company contacts");
}

// ---------------------------------------------------------------------------
// Recruiter management permission
// ---------------------------------------------------------------------------

/**
 * Asserts the actor can manage company recruiters (add/update/remove).
 *
 * @param {{ role: string, recruiterPermissions?: string[] }} actor
 * @param {{ lifecycle_status?: string }} company
 */
export function assertCanManageRecruiters(actor, company) {
  assertCompanyExists(company);

  if (
    company.lifecycle_status === COMPANY_MASTER_STATUS.ARCHIVED
  ) {
    if (!isAdmin(actor)) {
      throw new UnauthorizedError(
        "Cannot manage recruiters for an archived company"
      );
    }
  }

  if (isAdmin(actor)) return;

  if (actor?.role === "Company") return;

  if (actor?.role === "Recruiter") {
    if (recruiterActorHas(actor, RECRUITER_PERMISSIONS.MANAGE_RECRUITERS)) {
      return;
    }
    throw new UnauthorizedError(
      "Insufficient recruiter permissions to manage recruiters"
    );
  }

  throw new UnauthorizedError("You do not have permission to manage company recruiters");
}

// ---------------------------------------------------------------------------
// Related-data view permission (timeline, reminders, hiring history)
// ---------------------------------------------------------------------------

/**
 * Asserts the actor can view a specific category of company-related data.
 *
 * @param {{ role: string, recruiterPermissions?: string[] }} actor
 * @param {{ lifecycle_status?: string }} company
 * @param {string} permission — one of RECRUITER_PERMISSIONS (VIEW_ACTIVITY_TIMELINE, VIEW_HIRING_HISTORY, etc.)
 */
export function assertCanViewRelatedData(actor, company, permission) {
  assertCompanyExists(company);

  if (isAdmin(actor)) return;

  if (actor?.role === "Company") return;

  if (actor?.role === "TPO" || actor?.role === "College" || actor?.role === "University") {
    return; // Read access for institute staff
  }

  if (actor?.role === "Recruiter") {
    if (recruiterActorHas(actor, permission)) return;
    throw new UnauthorizedError(
      "Insufficient recruiter permissions to view this data"
    );
  }

  throw new UnauthorizedError("You do not have permission to view this data");
}

// ---------------------------------------------------------------------------
// Follow-up reminder permission
// ---------------------------------------------------------------------------

/**
 * Asserts the actor can manage follow-up reminders for a company.
 *
 * @param {{ role: string, userId?: string, recruiterPermissions?: string[] }} actor
 * @param {{ lifecycle_status?: string }} company
 * @param {{ assigned_to?: string }} [reminder] — existing reminder if checking ownership
 */
export function assertCanManageReminder(actor, company, reminder = null) {
  assertCompanyExists(company);

  if (isAdmin(actor)) return;

  if (actor?.role === "TPO" || actor?.role === "Company") return;

  if (actor?.role === "Recruiter") {
    if (recruiterActorHas(actor, RECRUITER_PERMISSIONS.MANAGE_FOLLOW_UPS)) {
      return;
    }
    // Recruiters can manage their own reminders even without MANAGE_FOLLOW_UPS
    if (reminder && actor.userId && String(reminder.assigned_to) === String(actor.userId)) {
      return;
    }
    throw new UnauthorizedError(
      "Insufficient recruiter permissions to manage follow-up reminders"
    );
  }

  throw new UnauthorizedError("You do not have permission to manage reminders");
}

// ---------------------------------------------------------------------------
// Hiring history write permission
// ---------------------------------------------------------------------------

/**
 * Asserts the actor can write (correct/archive) a hiring history record.
 *
 * @param {{ role: string, recruiterPermissions?: string[] }} actor
 * @param {{ lifecycle_status?: string }} company
 */
export function assertCanWriteHiringHistory(actor, company) {
  assertCompanyExists(company);

  if (isAdmin(actor)) return;

  if (actor?.role === "TPO") return;

  if (actor?.role === "Recruiter") {
    if (recruiterActorHas(actor, RECRUITER_PERMISSIONS.MANAGE_HIRING_HISTORY)) {
      return;
    }
    throw new UnauthorizedError(
      "Insufficient recruiter permissions to manage hiring history"
    );
  }

  throw new UnauthorizedError("You do not have permission to write hiring history records");
}

// ---------------------------------------------------------------------------
// Company search / list scope
// ---------------------------------------------------------------------------

/**
 * Returns the institute_id filter that should be applied to company listing queries
 * for the given actor, enforcing institute isolation at query level.
 *
 * Returns `null` for Admin (cross-institute access).
 *
 * @param {{ role: string, instituteId?: string, recruiterInstituteId?: string }} actor
 * @returns {string|null}
 */
export function getCompanyInstituteScope(actor) {
  if (isAdmin(actor)) return null;

  if (actor?.role === "Recruiter" && actor.recruiterInstituteId) {
    return String(actor.recruiterInstituteId);
  }

  if (actor?.instituteId) {
    return String(actor.instituteId);
  }

  return null;
}

// ---------------------------------------------------------------------------
// Mass-assignment guard (S2-10 layer)
// ---------------------------------------------------------------------------

/** Fields that must never be accepted from request body by any role */
const GLOBALLY_PROTECTED_FIELDS = Object.freeze([
  "institute_id",
  "_id",
  "__v",
  "createdAt",
  "updatedAt",
  "lifecycle_version",
  "lifecycle_history",
  "created_by",
]);

/**
 * Strips globally protected fields from a request body object.
 * Returns a new sanitized copy; does NOT mutate the input.
 *
 * @param {object} body
 * @returns {object}
 */
export function stripProtectedFields(body) {
  if (!body || typeof body !== "object") return body;
  const sanitized = { ...body };
  for (const field of GLOBALLY_PROTECTED_FIELDS) {
    delete sanitized[field];
  }
  // Also strip Mongo operator injection attempts
  for (const key of Object.keys(sanitized)) {
    if (key.startsWith("$")) {
      delete sanitized[key];
    }
  }
  return sanitized;
}

// ---------------------------------------------------------------------------
// Convenience: check without throwing (for frontend-style usage in service layer)
// ---------------------------------------------------------------------------

/**
 * Returns true if the actor can view the company (no throw).
 * @param {{ role: string }} actor
 * @param {{ lifecycle_status?: string }} company
 * @returns {boolean}
 */
export function canViewCompany(actor, company) {
  try {
    assertCanViewCompany(actor, company);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if the actor can update the company (no throw).
 */
export function canUpdateCompany(actor, company) {
  try {
    assertCanUpdateCompany(actor, company);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if the actor can manage lifecycle (no throw).
 */
export function canManageLifecycle(actor, company, targetStatus = "") {
  try {
    assertCanManageLifecycle(actor, company, targetStatus);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if the actor can manage contacts (no throw).
 */
export function canManageContacts(actor, company) {
  try {
    assertCanManageContacts(actor, company);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if the actor can manage recruiters (no throw).
 */
export function canManageRecruiters(actor, company) {
  try {
    assertCanManageRecruiters(actor, company);
    return true;
  } catch {
    return false;
  }
}

/**
 * Returns true if the actor can view related data with the given permission (no throw).
 */
export function canViewRelatedData(actor, company, permission) {
  try {
    assertCanViewRelatedData(actor, company, permission);
    return true;
  } catch {
    return false;
  }
}
