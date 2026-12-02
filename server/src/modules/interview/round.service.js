import mongoose from "mongoose";
import tbl_jobpost from "../job/job.model.js";
import tbl_application from "../application/application.model.js";
import tbl_candidate_round from "./round.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import {
  INTERVIEW_MODE,
  ROUND_STATUS,
  ROUND_TYPE,
} from "../../utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";

const VALID_ROUND_TYPES = new Set(Object.values(ROUND_TYPE));
const VALID_ROUND_STATUSES = new Set(Object.values(ROUND_STATUS));
const VALID_INTERVIEW_MODES = new Set(Object.values(INTERVIEW_MODE));

const CONFIGURATOR_ROLES = new Set(["Admin", "Company", "Recruiter", "TPO", "College"]);
const READER_ROLES = new Set(["Admin", "Company", "Recruiter", "TPO", "College", "Student"]);

const IMMUTABLE_JOB_STATUSES = new Set(["CLOSED", "ARCHIVED", "CANCELLED"]);

function toObjectId(id, label = "ID") {
  if (!id || !mongoose.Types.ObjectId.isValid(String(id))) {
    throw new BadRequestError(`Invalid ${label}`);
  }
  return new mongoose.Types.ObjectId(String(id));
}

export function normalizeRoundKey(name = "", explicitKey = "") {
  const raw = String(explicitKey || name || "").trim().toUpperCase();
  const normalized = raw
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 100);
  return normalized;
}

export function normalizeRoundType(rawType = "") {
  const normalized = String(rawType || "").trim().toLowerCase();
  if (!normalized) return ROUND_TYPE.CUSTOM;
  if (VALID_ROUND_TYPES.has(normalized)) return normalized;
  throw new BadRequestError(
    `Invalid round_type '${rawType}'. Allowed: ${[...VALID_ROUND_TYPES].join(", ")}`,
  );
}

export function normalizeRoundStatus(rawStatus = "") {
  if (!rawStatus) return ROUND_STATUS.PENDING;
  const normalized = String(rawStatus).trim().toLowerCase();
  if (!VALID_ROUND_STATUSES.has(normalized)) {
    throw new BadRequestError(
      `Invalid round status '${rawStatus}'. Allowed: ${[...VALID_ROUND_STATUSES].join(", ")}`,
    );
  }
  return normalized;
}

export function normalizeInterviewMode(rawMode = "") {
  if (!rawMode) return INTERVIEW_MODE.NONE;
  const normalized = String(rawMode).trim().toLowerCase();
  if (!VALID_INTERVIEW_MODES.has(normalized)) {
    throw new BadRequestError(
      `Invalid interview_mode '${rawMode}'. Allowed: ${[...VALID_INTERVIEW_MODES].join(", ")}`,
    );
  }
  return normalized;
}

export function validateRoundPayload(input = {}, { isUpdate = false } = {}) {
  const out = {};

  if (!isUpdate || input.round_name !== undefined) {
    const name = typeof input.round_name === "string" ? input.round_name.trim() : "";
    if (!name || name.length > 120) {
      throw new BadRequestError("round_name must be between 1 and 120 characters");
    }
    out.round_name = name;
  }

  if (!isUpdate || input.round_type !== undefined) {
    out.round_type = normalizeRoundType(input.round_type || ROUND_TYPE.CUSTOM);
  }

  if (!isUpdate || input.round_key !== undefined || input.round_name !== undefined) {
    const key = normalizeRoundKey(out.round_name || input.round_name || "", input.round_key || "");
    if (!isUpdate && !key) {
      throw new BadRequestError("Valid round_key is required");
    }
    if (key) out.round_key = key;
  }

  if (!isUpdate || input.round_description !== undefined) {
    const desc = typeof input.round_description === "string" ? input.round_description.trim() : "";
    if (desc.length > 1000) {
      throw new BadRequestError("round_description must not exceed 1000 characters");
    }
    out.round_description = desc;
  }

  if (!isUpdate || input.pass_criteria !== undefined) {
    const criteria = typeof input.pass_criteria === "string" ? input.pass_criteria.trim() : "";
    if (criteria.length > 500) {
      throw new BadRequestError("pass_criteria must not exceed 500 characters");
    }
    out.pass_criteria = criteria;
  }

  if (!isUpdate || input.is_eliminatory !== undefined) {
    out.is_eliminatory = input.is_eliminatory !== undefined ? Boolean(input.is_eliminatory) : true;
  }

  if (!isUpdate || input.active !== undefined) {
    out.active = input.active !== undefined ? Boolean(input.active) : true;
  }

  if (!isUpdate || input.requires_attendance !== undefined) {
    out.requires_attendance = Boolean(input.requires_attendance);
  }

  if (!isUpdate || input.interview_mode !== undefined) {
    out.interview_mode = normalizeInterviewMode(input.interview_mode || INTERVIEW_MODE.NONE);
  }

  if (!isUpdate || input.duration_minutes !== undefined) {
    const dur = input.duration_minutes !== undefined ? Number(input.duration_minutes) : 60;
    if (!Number.isFinite(dur) || dur < 1 || dur > 1440) {
      throw new BadRequestError("duration_minutes must be between 1 and 1440");
    }
    out.duration_minutes = Math.round(dur);
  }

  if (!isUpdate || input.status !== undefined) {
    out.status = normalizeRoundStatus(input.status || ROUND_STATUS.PENDING);
  }

  if (input.scheduled_start_at !== undefined) {
    if (input.scheduled_start_at === null || input.scheduled_start_at === "") {
      out.scheduled_start_at = null;
    } else {
      const start = new Date(input.scheduled_start_at);
      if (Number.isNaN(start.getTime())) {
        throw new BadRequestError("Invalid scheduled_start_at date");
      }
      out.scheduled_start_at = start;
    }
  }

  if (input.scheduled_end_at !== undefined) {
    if (input.scheduled_end_at === null || input.scheduled_end_at === "") {
      out.scheduled_end_at = null;
    } else {
      const end = new Date(input.scheduled_end_at);
      if (Number.isNaN(end.getTime())) {
        throw new BadRequestError("Invalid scheduled_end_at date");
      }
      out.scheduled_end_at = end;
    }
  }

  if (out.scheduled_start_at && out.scheduled_end_at && out.scheduled_end_at < out.scheduled_start_at) {
    throw new BadRequestError("scheduled_end_at cannot be earlier than scheduled_start_at");
  }

  return out;
}

function getActorInstituteId(actor = {}) {
  return actor.instituteId || actor.collegeId || actor.college_id || actor.institute_id || null;
}

export function authorizeJobRoundActor(job, actor, { write = false } = {}) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }

  const allowedSet = write ? CONFIGURATOR_ROLES : READER_ROLES;
  if (!allowedSet.has(actor.role)) {
    throw new UnauthorizedError(`Role '${actor.role}' is not authorized to ${write ? "configure" : "view"} recruitment rounds`);
  }

  if (actor.role === "Admin") return;

  const actorInstitute = getActorInstituteId(actor);
  if (job.institute_id && actorInstitute && String(job.institute_id) !== String(actorInstitute)) {
    throw new UnauthorizedError("Cross-institute round access is forbidden");
  }

  if (actor.role === "TPO" || actor.role === "College") {
    if (!actorInstitute || !job.institute_id || String(job.institute_id) !== String(actorInstitute)) {
      throw new UnauthorizedError("TPO/College users can only manage rounds within their own institute");
    }
    return;
  }

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const actorCompanyId = actor.companyId || actor.company_id || actor.userId;
    if (job.job_company_id && actorCompanyId && String(job.job_company_id) !== String(actorCompanyId)) {
      throw new UnauthorizedError("Company/Recruiter can only manage rounds for their own jobs");
    }
    return;
  }

  if (actor.role === "Student" && write) {
    throw new UnauthorizedError("Students cannot configure recruitment rounds");
  }
}

function mapDriveStageToRound(stage, idx) {
  return {
    _id: stage.stage_id,
    round_number: stage.order || idx + 1,
    round_key: stage.key || normalizeRoundKey(stage.name),
    round_name: stage.name,
    round_type: normalizeRoundType(stage.type || ROUND_TYPE.CUSTOM),
    round_description: stage.description || "",
    pass_criteria: "",
    is_eliminatory: stage.is_eliminatory !== false,
    active: stage.active !== false,
    is_archived: Boolean(stage.is_archived),
    requires_attendance: Boolean(stage.requires_attendance),
    interview_mode: stage.interview_mode || INTERVIEW_MODE.NONE,
    duration_minutes: stage.duration_minutes || 60,
    scheduled_start_at: stage.scheduled_start_at || null,
    scheduled_end_at: stage.scheduled_end_at || null,
    status: stage.status || (stage.active === false ? ROUND_STATUS.ARCHIVED : ROUND_STATUS.ACTIVE),
    source: "placement_drive_stage",
  };
}

function sortAndRenumberActiveRounds(rounds = []) {
  const nonArchived = rounds
    .filter((r) => !r.is_archived)
    .sort((a, b) => (a.round_number || 0) - (b.round_number || 0))
    .map((r, idx) => ({ ...r, round_number: idx + 1 }));
  const archived = rounds
    .filter((r) => Boolean(r.is_archived))
    .map((r, idx) => ({ ...r, round_number: nonArchived.length + idx + 1 }));
  return [...nonArchived, ...archived];
}

function countActiveConfiguredRounds(rounds = []) {
  return rounds.filter((r) => !r.is_archived && r.active !== false && r.status !== ROUND_STATUS.ARCHIVED && r.status !== ROUND_STATUS.CANCELLED).length;
}

async function writeRoundAuditLog({ actor, job, action, changedFields = [], metadata = {} }) {
  try {
    if (!tbl_audit_log || typeof tbl_audit_log.create !== "function") return;
    await tbl_audit_log.create({
      actor_id: toObjectId(actor.userId || actor.id || job._id, "actorId"),
      actor_role: actor.role || "System",
      target_user_id: toObjectId(job.created_by_user_id || job.job_company_id || job._id, "targetUserId"),
      target_model: "tbl_jobpost",
      target_id: job._id,
      company_id: job.job_company_id || null,
      institute_id: job.institute_id || getActorInstituteId(actor) || null,
      action,
      event_category: "OTHER",
      related_entity_type: "RecruitmentRound",
      related_entity_id: job._id,
      changed_fields: changedFields,
      event_key: `S7_01_${action}`,
      metadata,
    });
  } catch {
    // Non-fatal audit failure should not break primary operation
  }
}

export async function syncApplicationRoundsForJob(jobId, totalActiveRounds) {
  if (!tbl_application || typeof tbl_application.updateMany !== "function") return;
  await tbl_application.updateMany(
    {
      job_id: toObjectId(jobId, "jobId"),
      round_status: { $nin: ["withdrawn", "eliminated", "all_cleared"] },
    },
    { $set: { total_rounds: totalActiveRounds } },
  );
}

export async function getJobRoundsConfig(jobId, actor, { includeArchived = false } = {}) {
  const jobObjectId = toObjectId(jobId, "jobId");
  const job = await tbl_jobpost.findOne({ _id: jobObjectId, is_deleted: { $ne: true } }).lean();
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  authorizeJobRoundActor(job, actor, { write: false });

  let rounds = Array.isArray(job.rounds) ? [...job.rounds] : [];
  let source = "job";

  // Bridge to S5-10 PlacementDrive.recruitment_stages when job has no custom rounds but links to a drive
  if (rounds.length === 0 && job.placement_drive_id) {
    const drive = await PlacementDrive.findOne({
      _id: job.placement_drive_id,
      is_deleted: { $ne: true },
    })
      .select("recruitment_stages stages_version")
      .lean();
    if (drive && Array.isArray(drive.recruitment_stages) && drive.recruitment_stages.length > 0) {
      rounds = drive.recruitment_stages
        .slice()
        .sort((a, b) => (a.order || 0) - (b.order || 0))
        .map(mapDriveStageToRound);
      source = "placement_drive_stage";
    }
  }

  rounds = rounds.sort((a, b) => (a.round_number || 0) - (b.round_number || 0));
  if (!includeArchived || actor.role === "Student") {
    rounds = rounds.filter((r) => !r.is_archived);
  }

  if (actor.role === "Student") {
    rounds = rounds
      .filter((r) => r.active !== false && r.status !== ROUND_STATUS.DRAFT && r.status !== ROUND_STATUS.ARCHIVED)
      .map((r) => ({
        _id: r._id,
        round_number: r.round_number,
        round_name: r.round_name,
        round_type: r.round_type,
        round_description: r.round_description || "",
        interview_mode: r.interview_mode || INTERVIEW_MODE.NONE,
        duration_minutes: r.duration_minutes || 60,
        requires_attendance: Boolean(r.requires_attendance),
        scheduled_start_at: r.scheduled_start_at || null,
        scheduled_end_at: r.scheduled_end_at || null,
        status: r.status,
      }));
  }

  return {
    job_id: String(job._id),
    job_title: job.job_title,
    job_type: job.job_type,
    institute_id: job.institute_id ? String(job.institute_id) : null,
    placement_drive_id: job.placement_drive_id ? String(job.placement_drive_id) : null,
    has_multiple_rounds: Boolean(job.has_multiple_rounds) || rounds.length > 1,
    rounds_version: job.rounds_version || 1,
    total_active_rounds: countActiveConfiguredRounds(rounds),
    source,
    rounds,
  };
}

export async function configureJobRounds(jobId, payload = {}, actor) {
  const jobObjectId = toObjectId(jobId, "jobId");
  const job = await tbl_jobpost.findOne({ _id: jobObjectId, is_deleted: { $ne: true } }).lean();
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  authorizeJobRoundActor(job, actor, { write: true });

  if (IMMUTABLE_JOB_STATUSES.has(String(job.lifecycle_status || "").toUpperCase())) {
    throw new BadRequestError(`Cannot configure rounds when job is ${job.lifecycle_status}`);
  }

  if (payload.expected_version !== undefined && Number(payload.expected_version) !== Number(job.rounds_version || 1)) {
    throw new ConflictError("Round configuration was modified concurrently. Please refresh and retry.");
  }

  const rawRounds = Array.isArray(payload.rounds) ? payload.rounds : null;
  if (!rawRounds || rawRounds.length === 0) {
    throw new BadRequestError("At least one recruitment round is required");
  }

  const seenKeys = new Set();
  const seenNames = new Set();
  const actorId = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  const now = new Date();

  const validatedRounds = rawRounds.map((item, idx) => {
    const clean = validateRoundPayload(item, { isUpdate: false });
    const keyUpper = clean.round_key;
    const nameLower = clean.round_name.toLowerCase();
    if (seenKeys.has(keyUpper) || seenNames.has(nameLower)) {
      throw new ConflictError(`Duplicate round '${clean.round_name}' (${keyUpper}) in configuration`);
    }
    seenKeys.add(keyUpper);
    seenNames.add(nameLower);

    return {
      _id: item._id && mongoose.Types.ObjectId.isValid(String(item._id))
        ? new mongoose.Types.ObjectId(String(item._id))
        : new mongoose.Types.ObjectId(),
      round_number: idx + 1,
      ...clean,
      is_archived: false,
      updated_by: actorId,
      updated_at: now,
    };
  });

  // Preserve protection: cannot remove rounds that already have candidate_round evaluations
  const existingRounds = Array.isArray(job.rounds) ? job.rounds : [];
  if (existingRounds.length > 0 && tbl_candidate_round && typeof tbl_candidate_round.distinct === "function") {
    const incomingIds = new Set(validatedRounds.map((r) => String(r._id)));
    const removedIds = existingRounds
      .filter((r) => !r.is_archived && !incomingIds.has(String(r._id)))
      .map((r) => r._id);
    if (removedIds.length > 0) {
      const referencedRoundIds = await tbl_candidate_round.distinct("round_id", {
        job_id: jobObjectId,
        round_id: { $in: removedIds },
      });
      if (referencedRoundIds && referencedRoundIds.length > 0) {
        throw new ConflictError(
          "Cannot delete rounds that already have candidate records; archive or deactivate them instead",
        );
      }
    }
  }

  const currentVersion = job.rounds_version || 1;
  const totalActive = countActiveConfiguredRounds(validatedRounds);

  const updated = await tbl_jobpost.findOneAndUpdate(
    { _id: jobObjectId, rounds_version: currentVersion },
    {
      $set: {
        has_multiple_rounds: validatedRounds.length > 0,
        rounds: validatedRounds,
      },
      $inc: { rounds_version: 1 },
    },
    { new: true, runValidators: true },
  );

  if (!updated) {
    throw new ConflictError("Concurrent update detected while saving round configuration");
  }

  await syncApplicationRoundsForJob(jobId, totalActive);
  await writeRoundAuditLog({
    actor,
    job: updated,
    action: "ROUNDS_CONFIGURED",
    changedFields: ["rounds", "has_multiple_rounds"],
    metadata: { count: validatedRounds.length, totalActive },
  });

  return {
    job: updated,
    rounds: updated.rounds,
    rounds_version: updated.rounds_version,
    total_active_rounds: totalActive,
  };
}

export async function addJobRound(jobId, payload = {}, actor) {
  const jobObjectId = toObjectId(jobId, "jobId");
  const job = await tbl_jobpost.findOne({ _id: jobObjectId, is_deleted: { $ne: true } }).lean();
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  authorizeJobRoundActor(job, actor, { write: true });

  if (IMMUTABLE_JOB_STATUSES.has(String(job.lifecycle_status || "").toUpperCase())) {
    throw new BadRequestError(`Cannot add rounds when job is ${job.lifecycle_status}`);
  }
  if (payload.expected_version !== undefined && Number(payload.expected_version) !== Number(job.rounds_version || 1)) {
    throw new ConflictError("Round configuration was modified concurrently. Please refresh and retry.");
  }

  const clean = validateRoundPayload(payload, { isUpdate: false });
  const existingRounds = Array.isArray(job.rounds) ? [...job.rounds] : [];
  const activeNonArchived = existingRounds.filter((r) => !r.is_archived);

  if (
    activeNonArchived.some(
      (r) =>
        normalizeRoundKey(r.round_name, r.round_key) === clean.round_key ||
        String(r.round_name).toLowerCase() === clean.round_name.toLowerCase(),
    )
  ) {
    throw new ConflictError(`Recruitment round '${clean.round_name}' already exists`);
  }

  const desiredNumber =
    Number.isInteger(Number(payload.round_number)) && Number(payload.round_number) >= 1
      ? Number(payload.round_number)
      : activeNonArchived.length + 1;

  const newRound = {
    _id: new mongoose.Types.ObjectId(),
    round_number: desiredNumber,
    ...clean,
    is_archived: false,
    updated_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    updated_at: new Date(),
  };

  const merged = sortAndRenumberActiveRounds([...existingRounds, newRound]);
  const currentVersion = job.rounds_version || 1;
  const totalActive = countActiveConfiguredRounds(merged);

  const updated = await tbl_jobpost.findOneAndUpdate(
    { _id: jobObjectId, rounds_version: currentVersion },
    {
      $set: {
        has_multiple_rounds: true,
        rounds: merged,
      },
      $inc: { rounds_version: 1 },
    },
    { new: true, runValidators: true },
  );

  if (!updated) {
    throw new ConflictError("Concurrent update detected while adding round");
  }

  await syncApplicationRoundsForJob(jobId, totalActive);
  await writeRoundAuditLog({
    actor,
    job: updated,
    action: "ROUND_ADDED",
    changedFields: ["rounds"],
    metadata: { round_name: newRound.round_name, round_key: newRound.round_key },
  });

  return {
    round: updated.rounds.find((r) => String(r._id) === String(newRound._id)) || newRound,
    rounds: updated.rounds.filter((r) => !r.is_archived),
    rounds_version: updated.rounds_version,
    total_active_rounds: totalActive,
  };
}

export async function updateJobRound(jobId, roundId, payload = {}, actor) {
  const jobObjectId = toObjectId(jobId, "jobId");
  const roundObjectId = toObjectId(roundId, "roundId");
  const job = await tbl_jobpost.findOne({ _id: jobObjectId, is_deleted: { $ne: true } }).lean();
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  authorizeJobRoundActor(job, actor, { write: true });

  if (IMMUTABLE_JOB_STATUSES.has(String(job.lifecycle_status || "").toUpperCase())) {
    throw new BadRequestError(`Cannot update rounds when job is ${job.lifecycle_status}`);
  }
  if (payload.expected_version !== undefined && Number(payload.expected_version) !== Number(job.rounds_version || 1)) {
    throw new ConflictError("Round configuration was modified concurrently. Please refresh and retry.");
  }

  const existingRounds = Array.isArray(job.rounds) ? [...job.rounds] : [];
  const targetIndex = existingRounds.findIndex((r) => String(r._id) === String(roundObjectId));
  if (targetIndex === -1) {
    throw new NotFoundError(`No round with id: ${roundId}`);
  }

  const clean = validateRoundPayload(payload, { isUpdate: true });
  const currentRound = existingRounds[targetIndex];
  const nextName = clean.round_name || currentRound.round_name;
  const nextKey = clean.round_key || normalizeRoundKey(nextName, currentRound.round_key);

  if (
    existingRounds.some(
      (r, idx) =>
        idx !== targetIndex &&
        !r.is_archived &&
        (normalizeRoundKey(r.round_name, r.round_key) === nextKey ||
          String(r.round_name).toLowerCase() === nextName.toLowerCase()),
    )
  ) {
    throw new ConflictError(`Another active round named '${nextName}' already exists`);
  }

  existingRounds[targetIndex] = {
    ...currentRound,
    ...clean,
    round_name: nextName,
    round_key: nextKey,
    updated_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    updated_at: new Date(),
  };

  const currentVersion = job.rounds_version || 1;
  const totalActive = countActiveConfiguredRounds(existingRounds);

  const updated = await tbl_jobpost.findOneAndUpdate(
    { _id: jobObjectId, rounds_version: currentVersion },
    {
      $set: { rounds: existingRounds },
      $inc: { rounds_version: 1 },
    },
    { new: true, runValidators: true },
  );

  if (!updated) {
    throw new ConflictError("Concurrent update detected while updating round");
  }

  await syncApplicationRoundsForJob(jobId, totalActive);
  await writeRoundAuditLog({
    actor,
    job: updated,
    action: "ROUND_UPDATED",
    changedFields: Object.keys(clean),
    metadata: { round_id: String(roundObjectId), round_name: nextName },
  });

  return {
    round: updated.rounds.find((r) => String(r._id) === String(roundObjectId)),
    rounds: updated.rounds.filter((r) => !r.is_archived),
    rounds_version: updated.rounds_version,
    total_active_rounds: totalActive,
  };
}

export async function reorderJobRounds(jobId, orderedRoundIds = [], expectedVersion, actor) {
  const jobObjectId = toObjectId(jobId, "jobId");
  const job = await tbl_jobpost.findOne({ _id: jobObjectId, is_deleted: { $ne: true } }).lean();
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  authorizeJobRoundActor(job, actor, { write: true });

  if (IMMUTABLE_JOB_STATUSES.has(String(job.lifecycle_status || "").toUpperCase())) {
    throw new BadRequestError(`Cannot reorder rounds when job is ${job.lifecycle_status}`);
  }
  if (expectedVersion !== undefined && Number(expectedVersion) !== Number(job.rounds_version || 1)) {
    throw new ConflictError("Round configuration was modified concurrently. Please refresh and retry.");
  }
  if (!Array.isArray(orderedRoundIds) || orderedRoundIds.length === 0) {
    throw new BadRequestError("ordered_round_ids array is required");
  }

  const existingRounds = Array.isArray(job.rounds) ? [...job.rounds] : [];
  const activeRounds = existingRounds.filter((r) => !r.is_archived);
  const archivedRounds = existingRounds.filter((r) => Boolean(r.is_archived));

  if (orderedRoundIds.length !== activeRounds.length) {
    throw new BadRequestError("ordered_round_ids must include all non-archived rounds");
  }

  const byId = new Map(activeRounds.map((r) => [String(r._id), r]));
  const reordered = [];
  const seen = new Set();

  for (let i = 0; i < orderedRoundIds.length; i += 1) {
    const idStr = String(orderedRoundIds[i]);
    if (seen.has(idStr) || !byId.has(idStr)) {
      throw new BadRequestError(`Invalid or duplicate round ID '${idStr}' in reorder list`);
    }
    seen.add(idStr);
    reordered.push({
      ...byId.get(idStr),
      round_number: i + 1,
      updated_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
      updated_at: new Date(),
    });
  }

  const merged = sortAndRenumberActiveRounds([...reordered, ...archivedRounds]);
  const currentVersion = job.rounds_version || 1;

  const updated = await tbl_jobpost.findOneAndUpdate(
    { _id: jobObjectId, rounds_version: currentVersion },
    {
      $set: { rounds: merged },
      $inc: { rounds_version: 1 },
    },
    { new: true, runValidators: true },
  );

  if (!updated) {
    throw new ConflictError("Concurrent update detected while reordering rounds");
  }

  await writeRoundAuditLog({
    actor,
    job: updated,
    action: "ROUNDS_REORDERED",
    changedFields: ["rounds"],
    metadata: { ordered_round_ids: orderedRoundIds.map(String) },
  });

  return {
    rounds: updated.rounds.filter((r) => !r.is_archived),
    rounds_version: updated.rounds_version,
  };
}

export async function archiveOrDeleteJobRound(jobId, roundId, { action = "archive", expected_version } = {}, actor) {
  const jobObjectId = toObjectId(jobId, "jobId");
  const roundObjectId = toObjectId(roundId, "roundId");
  const job = await tbl_jobpost.findOne({ _id: jobObjectId, is_deleted: { $ne: true } }).lean();
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);

  authorizeJobRoundActor(job, actor, { write: true });

  if (expected_version !== undefined && Number(expected_version) !== Number(job.rounds_version || 1)) {
    throw new ConflictError("Round configuration was modified concurrently. Please refresh and retry.");
  }

  const existingRounds = Array.isArray(job.rounds) ? [...job.rounds] : [];
  const target = existingRounds.find((r) => String(r._id) === String(roundObjectId));
  if (!target) {
    throw new NotFoundError(`No round with id: ${roundId}`);
  }

  const normalizedAction = String(action || "archive").toLowerCase();
  if (normalizedAction === "delete") {
    const candidateRefCount =
      tbl_candidate_round && typeof tbl_candidate_round.countDocuments === "function"
        ? await tbl_candidate_round.countDocuments({ job_id: jobObjectId, round_id: roundObjectId })
        : 0;
    const appRefCount =
      tbl_application && typeof tbl_application.countDocuments === "function"
        ? await tbl_application.countDocuments({ job_id: jobObjectId, current_round: target.round_number })
        : 0;

    if (candidateRefCount > 0 || appRefCount > 0) {
      throw new ConflictError(
        "Cannot delete a round referenced by existing applications or candidate evaluations; archive or deactivate it instead",
      );
    }

    const remaining = sortAndRenumberActiveRounds(
      existingRounds.filter((r) => String(r._id) !== String(roundObjectId)),
    );
    const totalActive = countActiveConfiguredRounds(remaining);
    const updated = await tbl_jobpost.findOneAndUpdate(
      { _id: jobObjectId, rounds_version: job.rounds_version || 1 },
      {
        $set: {
          rounds: remaining,
          has_multiple_rounds: remaining.filter((r) => !r.is_archived).length > 0,
        },
        $inc: { rounds_version: 1 },
      },
      { new: true, runValidators: true },
    );
    if (!updated) throw new ConflictError("Concurrent update detected while deleting round");
    await syncApplicationRoundsForJob(jobId, totalActive);
    await writeRoundAuditLog({
      actor,
      job: updated,
      action: "ROUND_DELETED",
      changedFields: ["rounds"],
      metadata: { round_id: String(roundObjectId), round_name: target.round_name },
    });
    return {
      deleted: true,
      rounds: updated.rounds.filter((r) => !r.is_archived),
      rounds_version: updated.rounds_version,
      total_active_rounds: totalActive,
    };
  }

  // Soft-archive (preserves historical references safely)
  const actorId = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  const nextRounds = sortAndRenumberActiveRounds(
    existingRounds.map((r) =>
      String(r._id) === String(roundObjectId)
        ? {
            ...r,
            active: false,
            is_archived: true,
            status: ROUND_STATUS.ARCHIVED,
            archived_at: new Date(),
            archived_by: actorId,
            updated_by: actorId,
            updated_at: new Date(),
          }
        : r,
    ),
  );

  const totalActive = countActiveConfiguredRounds(nextRounds);
  const updated = await tbl_jobpost.findOneAndUpdate(
    { _id: jobObjectId, rounds_version: job.rounds_version || 1 },
    {
      $set: {
        rounds: nextRounds,
        has_multiple_rounds: nextRounds.filter((r) => !r.is_archived).length > 0,
      },
      $inc: { rounds_version: 1 },
    },
    { new: true, runValidators: true },
  );

  if (!updated) throw new ConflictError("Concurrent update detected while archiving round");

  await syncApplicationRoundsForJob(jobId, totalActive);
  await writeRoundAuditLog({
    actor,
    job: updated,
    action: "ROUND_ARCHIVED",
    changedFields: ["rounds"],
    metadata: { round_id: String(roundObjectId), round_name: target.round_name },
  });

  return {
    archived: true,
    rounds: updated.rounds.filter((r) => !r.is_archived),
    rounds_version: updated.rounds_version,
    total_active_rounds: totalActive,
  };
}
