import mongoose from "mongoose";
import {
  PLACEMENT_DRIVE_MODES,
  PLACEMENT_DRIVE_TYPES,
} from "../../utils/constants.js";
import { BadRequestError } from "../../errors/customErrors.js";

const TIME_24H_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DRIVE_CODE_REGEX = /^[A-Z0-9_-]{2,40}$/;

const PROTECTED_CREATION_FIELDS = [
  "_id",
  "id",
  "institute_id",
  "college_id",
  "status",
  "created_by",
  "created_by_role",
  "created_at",
  "createdAt",
  "updated_at",
  "updatedAt",
  "updated_by",
  "is_deleted",
];

function isValidTimeZone(tz) {
  if (typeof tz !== "string" || !tz.trim()) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
    return true;
  } catch {
    return false;
  }
}

function isValidHttpUrl(val) {
  if (typeof val !== "string" || !val.trim()) return false;
  try {
    const parsed = new URL(val.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function parseDateOnly(raw, fieldName) {
  if (!raw) {
    throw new BadRequestError(`${fieldName} is required`);
  }
  const str = raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    throw new BadRequestError(`${fieldName} must be a valid YYYY-MM-DD date`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    throw new BadRequestError(`${fieldName} is not a valid calendar date`);
  }
  return { dateObj: dt, dateStr: `${match[1]}-${match[2]}-${match[3]}` };
}

export function validateCreatePlacementDrivePayload(payload = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new BadRequestError("Invalid placement drive payload");
  }

  for (const field of PROTECTED_CREATION_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(payload, field) && payload[field] !== undefined) {
      throw new BadRequestError(`Protected or server-managed field '${field}' is not allowed`);
    }
  }

  const name = typeof payload.name === "string" ? payload.name.trim() : "";
  if (name.length < 3 || name.length > 160) {
    throw new BadRequestError("Drive name must be between 3 and 160 characters");
  }

  let driveCode = null;
  if (payload.drive_code !== undefined && payload.drive_code !== null && String(payload.drive_code).trim() !== "") {
    driveCode = String(payload.drive_code).trim().toUpperCase();
    if (!DRIVE_CODE_REGEX.test(driveCode)) {
      throw new BadRequestError(
        "drive_code must be 2-40 characters using A-Z, 0-9, hyphens, or underscores",
      );
    }
  }

  const description = typeof payload.description === "string" ? payload.description.trim() : "";
  if (description.length > 3000) {
    throw new BadRequestError("Description must not exceed 3000 characters");
  }

  const driveType = String(payload.drive_type || "").trim().toUpperCase();
  if (!Object.values(PLACEMENT_DRIVE_TYPES).includes(driveType)) {
    throw new BadRequestError(
      `drive_type must be one of: ${Object.values(PLACEMENT_DRIVE_TYPES).join(", ")}`,
    );
  }

  if (!payload.company_id || !mongoose.Types.ObjectId.isValid(payload.company_id)) {
    throw new BadRequestError("Valid company_id is required");
  }

  let jobId = null;
  if (payload.job_id !== undefined && payload.job_id !== null && String(payload.job_id).trim() !== "") {
    if (!mongoose.Types.ObjectId.isValid(payload.job_id)) {
      throw new BadRequestError("Invalid job_id");
    }
    jobId = String(payload.job_id);
  }

  const jobIdsSet = new Set(jobId ? [jobId] : []);
  if (payload.job_ids !== undefined && payload.job_ids !== null) {
    if (!Array.isArray(payload.job_ids)) {
      throw new BadRequestError("job_ids must be an array of job IDs");
    }
    for (const rawId of payload.job_ids) {
      if (!rawId || !mongoose.Types.ObjectId.isValid(rawId)) {
        throw new BadRequestError("Invalid job_id in job_ids");
      }
      jobIdsSet.add(String(rawId));
    }
  }
  const jobIds = [...jobIdsSet];
  if (!jobId && jobIds.length > 0) {
    jobId = jobIds[0];
  }

  let recruiterId = null;
  if (
    payload.recruiter_id !== undefined &&
    payload.recruiter_id !== null &&
    String(payload.recruiter_id).trim() !== ""
  ) {
    if (!mongoose.Types.ObjectId.isValid(payload.recruiter_id)) {
      throw new BadRequestError("Invalid recruiter_id");
    }
    recruiterId = String(payload.recruiter_id);
  }

  const recruitmentStages = [];
  if (payload.recruitment_stages !== undefined && payload.recruitment_stages !== null) {
    if (!Array.isArray(payload.recruitment_stages)) {
      throw new BadRequestError("recruitment_stages must be an array");
    }
    const seenKeys = new Set();
    payload.recruitment_stages.forEach((stage, idx) => {
      const sName =
        typeof stage === "string"
          ? stage.trim()
          : typeof stage?.name === "string"
            ? stage.name.trim()
            : "";
      if (!sName || sName.length > 100) {
        throw new BadRequestError("Each recruitment stage must have a valid name (1-100 chars)");
      }
      const rawKey =
        typeof stage?.key === "string" && stage.key.trim()
          ? stage.key.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_")
          : sName.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_|_$/g, "");
      const sKey = rawKey || `STAGE_${idx + 1}`;
      if (seenKeys.has(sKey)) {
        throw new BadRequestError(`Duplicate recruitment stage '${sName}'`);
      }
      seenKeys.add(sKey);
      recruitmentStages.push({
        ...(stage?.stage_id && mongoose.Types.ObjectId.isValid(stage.stage_id)
          ? { stage_id: new mongoose.Types.ObjectId(stage.stage_id) }
          : { stage_id: new mongoose.Types.ObjectId() }),
        name: sName,
        key: sKey,
        order:
          Number.isInteger(Number(stage?.order)) && Number(stage.order) >= 1
            ? Number(stage.order)
            : idx + 1,
        type: typeof stage?.type === "string" && stage.type.trim() ? stage.type.trim().toUpperCase() : "CUSTOM",
        active: stage?.active !== undefined ? Boolean(stage.active) : true,
        required: Boolean(stage?.required),
        requires_attendance: Boolean(stage?.requires_attendance),
      });
    });
  }

  const startParsed = parseDateOnly(payload.start_date, "start_date");
  const endParsed = parseDateOnly(payload.end_date, "end_date");
  if (endParsed.dateObj.getTime() < startParsed.dateObj.getTime()) {
    throw new BadRequestError("end_date cannot be before start_date");
  }

  const startTime = typeof payload.start_time === "string" ? payload.start_time.trim() : "";
  const endTime = typeof payload.end_time === "string" ? payload.end_time.trim() : "";
  if (!TIME_24H_REGEX.test(startTime)) {
    throw new BadRequestError("start_time must be in HH:mm 24-hour format");
  }
  if (!TIME_24H_REGEX.test(endTime)) {
    throw new BadRequestError("end_time must be in HH:mm 24-hour format");
  }
  if (startParsed.dateStr === endParsed.dateStr && endTime <= startTime) {
    throw new BadRequestError("end_time must be after start_time when start_date equals end_date");
  }

  const timezone =
    payload.timezone !== undefined && String(payload.timezone).trim() !== ""
      ? String(payload.timezone).trim()
      : "Asia/Kolkata";
  if (!isValidTimeZone(timezone)) {
    throw new BadRequestError("Invalid IANA timezone");
  }

  const mode = String(payload.mode || "").trim().toUpperCase();
  if (!Object.values(PLACEMENT_DRIVE_MODES).includes(mode)) {
    throw new BadRequestError(
      `mode must be one of: ${Object.values(PLACEMENT_DRIVE_MODES).join(", ")}`,
    );
  }

  if (driveType === PLACEMENT_DRIVE_TYPES.VIRTUAL && mode === PLACEMENT_DRIVE_MODES.PHYSICAL) {
    throw new BadRequestError("VIRTUAL drive_type cannot use PHYSICAL mode");
  }
  if (driveType === PLACEMENT_DRIVE_TYPES.ON_CAMPUS && mode === PLACEMENT_DRIVE_MODES.VIRTUAL) {
    throw new BadRequestError("ON_CAMPUS drive_type requires PHYSICAL or HYBRID mode");
  }

  if (
    payload.location !== undefined &&
    payload.location !== null &&
    (typeof payload.location !== "object" || Array.isArray(payload.location))
  ) {
    throw new BadRequestError("location must be an object");
  }
  const rawLoc = payload.location || {};
  const location = {
    venue: typeof (rawLoc.venue ?? payload.venue) === "string" ? String(rawLoc.venue ?? payload.venue).trim() : "",
    address: typeof (rawLoc.address ?? payload.address) === "string" ? String(rawLoc.address ?? payload.address).trim() : "",
    city: typeof rawLoc.city === "string" ? rawLoc.city.trim() : "",
    state: typeof rawLoc.state === "string" ? rawLoc.state.trim() : "",
  };
  const meetingLink = typeof payload.meeting_link === "string" ? payload.meeting_link.trim() : "";
  const virtualPlatform =
    typeof payload.virtual_platform === "string" ? payload.virtual_platform.trim() : "";
  if (virtualPlatform.length > 100) {
    throw new BadRequestError("virtual_platform must not exceed 100 characters");
  }
  const assessmentLink =
    typeof payload.assessment_link === "string" ? payload.assessment_link.trim() : "";
  if (assessmentLink && !isValidHttpUrl(assessmentLink)) {
    throw new BadRequestError("assessment_link must be a valid http/https URL");
  }
  const joiningInstructions =
    typeof payload.joining_instructions === "string" ? payload.joining_instructions.trim() : "";
  if (joiningInstructions.length > 2000) {
    throw new BadRequestError("joining_instructions must not exceed 2000 characters");
  }

  let registrationDeadline = null;
  if (
    payload.registration_deadline !== undefined &&
    payload.registration_deadline !== null &&
    String(payload.registration_deadline).trim() !== ""
  ) {
    const parsedReg = parseDateOnly(payload.registration_deadline, "registration_deadline");
    if (parsedReg.dateObj.getTime() > endParsed.dateObj.getTime()) {
      throw new BadRequestError("registration_deadline cannot be after end_date");
    }
    registrationDeadline = parsedReg.dateObj;
  }

  if (
    (mode === PLACEMENT_DRIVE_MODES.PHYSICAL || mode === PLACEMENT_DRIVE_MODES.HYBRID) &&
    !location.venue &&
    !location.address
  ) {
    throw new BadRequestError("Venue or address is required for PHYSICAL or HYBRID drive mode");
  }

  if (mode === PLACEMENT_DRIVE_MODES.VIRTUAL || mode === PLACEMENT_DRIVE_MODES.HYBRID) {
    if (!meetingLink || !isValidHttpUrl(meetingLink)) {
      throw new BadRequestError("Valid http/https meeting_link is required for VIRTUAL or HYBRID mode");
    }
  } else if (meetingLink && !isValidHttpUrl(meetingLink)) {
    throw new BadRequestError("meeting_link must be a valid http/https URL");
  }

  let maximumCandidates = null;
  if (
    payload.maximum_candidates !== undefined &&
    payload.maximum_candidates !== null &&
    String(payload.maximum_candidates).trim() !== ""
  ) {
    const cap = Number(payload.maximum_candidates);
    if (!Number.isInteger(cap) || cap < 1 || cap > 50000) {
      throw new BadRequestError("maximum_candidates must be an integer between 1 and 50000");
    }
    maximumCandidates = cap;
  }

  return {
    name,
    drive_code: driveCode,
    description,
    drive_type: driveType,
    company_id: String(payload.company_id),
    job_id: jobId,
    job_ids: jobIds,
    recruiter_id: recruiterId,
    recruitment_stages: recruitmentStages,
    start_date: startParsed.dateObj,
    end_date: endParsed.dateObj,
    start_time: startTime,
    end_time: endTime,
    timezone,
    mode,
    location,
    meeting_link: meetingLink,
    virtual_platform: virtualPlatform,
    assessment_link: assessmentLink,
    joining_instructions: joiningInstructions,
    registration_deadline: registrationDeadline,
    maximum_candidates: maximumCandidates,
  };
}

export function validateUpdatePlacementDrivePayload(payload = {}, existingDrive = {}) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new BadRequestError("Invalid placement drive update payload");
  }
  for (const field of PROTECTED_CREATION_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(payload, field) && payload[field] !== undefined) {
      throw new BadRequestError(`Protected or server-managed field '${field}' is not allowed`);
    }
  }
  if (Object.prototype.hasOwnProperty.call(payload, "registrations")) {
    throw new BadRequestError("Protected field 'registrations' cannot be modified directly");
  }

  const merged = {
    name: payload.name !== undefined ? payload.name : existingDrive.name,
    drive_code: payload.drive_code !== undefined ? payload.drive_code : existingDrive.drive_code,
    description: payload.description !== undefined ? payload.description : existingDrive.description,
    drive_type: payload.drive_type !== undefined ? payload.drive_type : existingDrive.drive_type,
    company_id:
      payload.company_id !== undefined
        ? payload.company_id
        : existingDrive.company_id
          ? String(existingDrive.company_id)
          : undefined,
    job_id:
      payload.job_id !== undefined
        ? payload.job_id
        : existingDrive.job_id
          ? String(existingDrive.job_id)
          : undefined,
    job_ids:
      payload.job_ids !== undefined
        ? payload.job_ids
        : Array.isArray(existingDrive.job_ids)
          ? existingDrive.job_ids.map(String)
          : undefined,
    recruiter_id:
      payload.recruiter_id !== undefined
        ? payload.recruiter_id
        : existingDrive.recruiter_id
          ? String(existingDrive.recruiter_id)
          : undefined,
    recruitment_stages:
      payload.recruitment_stages !== undefined
        ? payload.recruitment_stages
        : existingDrive.recruitment_stages,
    start_date: payload.start_date !== undefined ? payload.start_date : existingDrive.start_date,
    end_date: payload.end_date !== undefined ? payload.end_date : existingDrive.end_date,
    start_time: payload.start_time !== undefined ? payload.start_time : existingDrive.start_time,
    end_time: payload.end_time !== undefined ? payload.end_time : existingDrive.end_time,
    timezone: payload.timezone !== undefined ? payload.timezone : existingDrive.timezone,
    mode: payload.mode !== undefined ? payload.mode : existingDrive.mode,
    location: payload.location !== undefined ? payload.location : existingDrive.location || {},
    meeting_link: payload.meeting_link !== undefined ? payload.meeting_link : existingDrive.meeting_link,
    virtual_platform:
      payload.virtual_platform !== undefined
        ? payload.virtual_platform
        : existingDrive.virtual_platform,
    assessment_link:
      payload.assessment_link !== undefined ? payload.assessment_link : existingDrive.assessment_link,
    joining_instructions:
      payload.joining_instructions !== undefined
        ? payload.joining_instructions
        : existingDrive.joining_instructions,
    registration_deadline:
      payload.registration_deadline !== undefined
        ? payload.registration_deadline
        : existingDrive.registration_deadline,
    maximum_candidates:
      payload.maximum_candidates !== undefined
        ? payload.maximum_candidates
        : existingDrive.maximum_candidates,
  };

  return validateCreatePlacementDrivePayload(merged);
}
