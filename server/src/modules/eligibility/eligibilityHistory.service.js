import mongoose from "mongoose";
import EligibilityHistory, {
  ELIGIBILITY_CHANGE_SOURCE,
  ELIGIBILITY_HISTORY_EVENT_TYPES,
} from "./eligibilityHistory.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import { doesJobMatchInstitute, resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import { RECRUITER_PERMISSIONS } from "../../utils/constants.js";
import { BadRequestError, NotFoundError, UnauthorizedError } from "../../errors/customErrors.js";

const SENSITIVE_META_KEYS = new Set([
  "password",
  "token",
  "token_hash",
  "rawtoken",
  "secret",
  "jwt",
  "authorization",
  "cookie",
]);

function canExecuteModelOp(model, methodName) {
  if (mongoose.connection.readyState === 1) return true;
  return model[methodName] !== mongoose.Model[methodName];
}

export function sanitizeHistoryMetadata(metadata) {
  if (!metadata || typeof metadata !== "object") return {};
  const clean = {};
  for (const [k, v] of Object.entries(metadata)) {
    if (SENSITIVE_META_KEYS.has(k.toLowerCase())) continue;
    clean[k] = v;
  }
  return clean;
}

export function buildStateSnapshot(record) {
  if (!record || typeof record !== "object") return null;
  const reasons = Array.isArray(record.rejection_reasons)
    ? record.rejection_reasons
    : Array.isArray(record.automatic_rejection_reasons)
      ? record.automatic_rejection_reasons
      : [];
  const codes = reasons
    .map((r) => (typeof r === "string" ? r : r?.code))
    .filter(Boolean);

  const autoEligible =
    record.automatic_result?.eligible !== undefined
      ? Boolean(record.automatic_result.eligible)
      : Boolean(record.eligible);
  const autoStatus = record.automatic_result?.status || record.status || null;
  const effEligible =
    record.effective_result?.eligible !== undefined
      ? Boolean(record.effective_result.eligible)
      : Boolean(record.eligible);
  const effStatus = record.effective_result?.status || record.status || null;

  return {
    eligible: effEligible,
    status: effStatus,
    automatic_eligible: autoEligible,
    automatic_status: autoStatus,
    effective_eligible: effEligible,
    effective_status: effStatus,
    override_active: Boolean(record.override?.active),
    rejection_reason_codes: [...new Set(codes)],
    rejection_reasons: reasons.map((r) =>
      typeof r === "string"
        ? { code: r, message: r }
        : {
            condition_type: r.condition_type,
            code: r.code,
            message: r.message,
          },
    ),
  };
}

function sameCodeLists(a = [], b = []) {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((v, idx) => v === sortedB[idx]);
}

export function classifyCalculationTransition(previous, next, { changeSource = null } = {}) {
  const prevSnapshot = buildStateSnapshot(previous);
  const nextSnapshot = buildStateSnapshot(next);

  if (!prevSnapshot) {
    return {
      event_type: ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_CALCULATED,
      change_source: changeSource || ELIGIBILITY_CHANGE_SOURCE.AUTOMATIC_CALCULATION,
      previous_state: null,
      new_state: nextSnapshot,
    };
  }

  const ruleChanged =
    Number(previous.rules_version || 1) !== Number(next.rules_version || 1) ||
    (previous.rules_hash && next.rules_hash && previous.rules_hash !== next.rules_hash);

  const resultChanged =
    prevSnapshot.automatic_eligible !== nextSnapshot.automatic_eligible ||
    prevSnapshot.automatic_status !== nextSnapshot.automatic_status;

  const reasonsChanged = !sameCodeLists(
    prevSnapshot.rejection_reason_codes,
    nextSnapshot.rejection_reason_codes,
  );

  let eventType = ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_RECALCULATED;
  if (resultChanged) {
    eventType = ELIGIBILITY_HISTORY_EVENT_TYPES.ELIGIBILITY_RESULT_CHANGED;
  } else if (reasonsChanged) {
    eventType = ELIGIBILITY_HISTORY_EVENT_TYPES.REJECTION_REASONS_CHANGED;
  }

  const resolvedSource =
    changeSource ||
    (ruleChanged
      ? ELIGIBILITY_CHANGE_SOURCE.ELIGIBILITY_RULE_CHANGE
      : resultChanged || reasonsChanged
        ? ELIGIBILITY_CHANGE_SOURCE.STUDENT_DATA_CHANGE
        : ELIGIBILITY_CHANGE_SOURCE.SYSTEM_RECALCULATION);

  return {
    event_type: eventType,
    change_source: resolvedSource,
    previous_state: prevSnapshot,
    new_state: nextSnapshot,
  };
}

function resolveServerActor(actor = null) {
  if (!actor || !actor.role || actor.role === "System") {
    return { actor_type: "SYSTEM", actor_id: null, actor_role: "System" };
  }
  const actorId =
    actor.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;
  return {
    actor_type: actorId ? "HUMAN" : "SYSTEM",
    actor_id: actorId,
    actor_role: actor.role,
  };
}

/**
 * Records a single immutable EligibilityHistory event with optional idempotency key.
 */
export async function recordEligibilityHistoryEvent({
  instituteId = null,
  opportunityId,
  studentId,
  eventType,
  changeSource = ELIGIBILITY_CHANGE_SOURCE.AUTOMATIC_CALCULATION,
  previousState = null,
  newState,
  rulesVersion = 1,
  rulesHash = "",
  reason = "",
  actor = null,
  eventKey = null,
  metadata = {},
} = {}) {
  if (!opportunityId || !studentId || !eventType || !newState) {
    return null;
  }
  if (!canExecuteModelOp(EligibilityHistory, "create")) {
    return null;
  }

  const actorInfo = resolveServerActor(actor);
  try {
    return await EligibilityHistory.create({
      institute_id: instituteId || null,
      opportunity_id: opportunityId,
      student_id: studentId,
      event_type: eventType,
      change_source: changeSource,
      previous_state: previousState,
      new_state: newState,
      rules_version: Number(rulesVersion || 1),
      rules_hash: rulesHash || "",
      reason: reason || "",
      ...actorInfo,
      performed_at: new Date(),
      event_key: eventKey ? String(eventKey).slice(0, 120) : null,
      metadata: sanitizeHistoryMetadata(metadata),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return null;
    }
    console.error("[S4-16] recordEligibilityHistoryEvent error:", err?.message || err);
    return null;
  }
}

/**
 * Efficiently records a batch of immutable EligibilityHistory events via insertMany.
 */
export async function recordEligibilityHistoryEventsBulk(events = []) {
  if (!Array.isArray(events) || events.length === 0) return [];
  if (!canExecuteModelOp(EligibilityHistory, "insertMany")) return [];

  const now = new Date();
  const docs = events
    .filter((ev) => ev && ev.opportunityId && ev.studentId && ev.eventType && ev.newState)
    .map((ev) => ({
      institute_id: ev.instituteId || null,
      opportunity_id: ev.opportunityId,
      student_id: ev.studentId,
      event_type: ev.eventType,
      change_source: ev.changeSource || ELIGIBILITY_CHANGE_SOURCE.SYSTEM_RECALCULATION,
      previous_state: ev.previousState || null,
      new_state: ev.newState,
      rules_version: Number(ev.rulesVersion || 1),
      rules_hash: ev.rulesHash || "",
      reason: ev.reason || "",
      ...resolveServerActor(ev.actor),
      performed_at: now,
      event_key: ev.eventKey ? String(ev.eventKey).slice(0, 120) : null,
      metadata: sanitizeHistoryMetadata(ev.metadata),
    }));

  if (docs.length === 0) return [];

  try {
    return await EligibilityHistory.insertMany(docs, { ordered: false });
  } catch (err) {
    if (err?.code === 11000 || err?.writeErrors?.every((e) => e.code === 11000)) {
      return [];
    }
    console.error("[S4-16] recordEligibilityHistoryEventsBulk error:", err?.message || err);
    return [];
  }
}

export function sanitizeHistoryEntryForStudent(entry) {
  if (!entry || typeof entry !== "object") return entry;
  const plain = typeof entry.toObject === "function" ? entry.toObject() : { ...entry };
  return {
    opportunity_id: plain.opportunity_id ? String(plain.opportunity_id) : null,
    student_id: plain.student_id ? String(plain.student_id) : null,
    event_type: plain.event_type,
    change_source: plain.change_source,
    previous_state: plain.previous_state || null,
    new_state: plain.new_state,
    rules_version: plain.rules_version || 1,
    reason: plain.reason || "",
    actor_type: plain.actor_type || "SYSTEM",
    performed_at: plain.performed_at,
  };
}

async function resolveActorInstituteId(actor) {
  if (actor?.role === "College") {
    return actor.instituteId || actor.userId || null;
  }
  if (actor?.role === "TPO") {
    if (actor.instituteId) return actor.instituteId;
    if (!canExecuteModelOp(tbl_tpo, "findById")) return null;
    const tpo = await tbl_tpo.findById(actor.userId).select("institute_id tpo_college_id").lean();
    return resolveCanonicalTpoInstituteId(tpo);
  }
  return null;
}

async function loadAndAuthorizeHistoryJob(opportunityId, actor, { allowStudent = false } = {}) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (actor.role === "Student" && !allowStudent) {
    throw new UnauthorizedError("Students cannot list opportunity-wide eligibility history");
  }
  if (!opportunityId || !mongoose.Types.ObjectId.isValid(opportunityId)) {
    throw new BadRequestError("Invalid opportunity ID");
  }

  const job = canExecuteModelOp(tbl_jobpost, "findById")
    ? await tbl_jobpost.findById(opportunityId).lean()
    : null;
  if (!job) {
    throw new NotFoundError(`No opportunity with id: ${opportunityId}`);
  }

  if (actor.role === "Admin" || actor.role === "Student") {
    return job;
  }

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
      mode: "read",
    });
    if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied");
    }
    return job;
  }

  const instId = await resolveActorInstituteId(actor);
  if (!instId || !doesJobMatchInstitute(job, instId)) {
    throw new NotFoundError("Opportunity not found");
  }
  return job;
}

function buildHistoryQueryFilter(job, { studentId = null, query = {} } = {}) {
  const filter = { opportunity_id: job._id };
  if (job.institute_id) {
    filter.institute_id = job.institute_id;
  }
  if (studentId) {
    filter.student_id = new mongoose.Types.ObjectId(studentId);
  }
  if (query.event_type) {
    filter.event_type = String(query.event_type).trim().toUpperCase();
  }
  if (query.change_source) {
    filter.change_source = String(query.change_source).trim().toUpperCase();
  }
  if (query.actor_id && mongoose.Types.ObjectId.isValid(query.actor_id)) {
    filter.actor_id = new mongoose.Types.ObjectId(query.actor_id);
  }
  if (query.from || query.to) {
    filter.performed_at = {};
    if (query.from) filter.performed_at.$gte = new Date(query.from);
    if (query.to) filter.performed_at.$lte = new Date(query.to);
  }
  return filter;
}

export async function getEligibilityHistory(opportunityId, requestedStudentId, actor, query = {}) {
  const job = await loadAndAuthorizeHistoryJob(opportunityId, actor, { allowStudent: true });
  let targetStudentId = requestedStudentId;

  if (actor.role === "Student") {
    if (requestedStudentId && String(requestedStudentId) !== String(actor.userId)) {
      throw new UnauthorizedError("Students can only view their own eligibility history");
    }
    targetStudentId = actor.userId;
  }

  if (!targetStudentId || !mongoose.Types.ObjectId.isValid(targetStudentId)) {
    throw new BadRequestError("Valid studentId is required");
  }

  if (!canExecuteModelOp(EligibilityHistory, "find")) {
    return { events: [], total: 0, page: 1, limit: 25 };
  }

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);
  const filter = buildHistoryQueryFilter(job, { studentId: targetStudentId, query });

  const [docs, total] = await Promise.all([
    EligibilityHistory.find(filter)
      .sort({ performed_at: -1, _id: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    canExecuteModelOp(EligibilityHistory, "countDocuments")
      ? EligibilityHistory.countDocuments(filter)
      : Promise.resolve(0),
  ]);

  const events =
    actor.role === "Student" ? docs.map(sanitizeHistoryEntryForStudent) : docs;

  return { events, total, page: safePage, limit: safeLimit };
}

export async function getOpportunityEligibilityHistory(opportunityId, actor, query = {}) {
  const job = await loadAndAuthorizeHistoryJob(opportunityId, actor, { allowStudent: false });

  if (!canExecuteModelOp(EligibilityHistory, "find")) {
    return { events: [], total: 0, page: 1, limit: 25 };
  }

  const safeLimit = Math.min(Math.max(Number(query.limit) || 25, 1), 100);
  const safePage = Math.max(Number(query.page) || 1, 1);
  const filter = buildHistoryQueryFilter(job, { query });

  const [events, total] = await Promise.all([
    EligibilityHistory.find(filter)
      .sort({ performed_at: -1, _id: -1 })
      .skip((safePage - 1) * safeLimit)
      .limit(safeLimit)
      .lean(),
    canExecuteModelOp(EligibilityHistory, "countDocuments")
      ? EligibilityHistory.countDocuments(filter)
      : Promise.resolve(0),
  ]);

  return { events, total, page: safePage, limit: safeLimit };
}
