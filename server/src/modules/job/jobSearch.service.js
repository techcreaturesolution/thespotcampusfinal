import mongoose from "mongoose";
import {
  COMPANY_MASTER_STATUS,
  JOB_LIFECYCLE_STATUS,
  JOB_TYPE,
  STATUS,
  WORK_MODE,
} from "../../utils/constants.js";
import { BadRequestError } from "../../errors/customErrors.js";

export const MAX_JOB_SEARCH_LENGTH = 120;
export const DEFAULT_JOB_PAGE = 1;
export const DEFAULT_JOB_LIMIT = 20;
export const MAX_JOB_LIMIT = 50;

export const JOB_SORT_WHITELIST = Object.freeze({
  newest: { published_at: -1, createdAt: -1, _id: -1 },
  oldest: { createdAt: 1, _id: 1 },
  deadline: { application_deadline: 1, createdAt: -1, _id: -1 },
  stipend_desc: { stipend_amount: -1, createdAt: -1, _id: -1 },
  "a-z": { job_title: 1, _id: 1 },
  "z-a": { job_title: -1, _id: -1 },
  relevance: { published_at: -1, createdAt: -1, _id: -1 },
});

const VALID_JOB_TYPES = new Set(Object.values(JOB_TYPE));
const VALID_WORK_MODES = new Set(Object.values(WORK_MODE));

/**
 * Escapes regex metacharacters to prevent ReDoS and regex operator injection.
 */
export function escapeRegex(value = "") {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Normalizes keyword search input: trims, collapses spaces, and bounds length.
 */
export function normalizeSearchKeyword(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_JOB_SEARCH_LENGTH);
}

/**
 * Parses comma-separated or array query params safely, rejecting operator objects.
 */
export function parseMultiValueParam(raw, { maxItems = 15, maxLen = 60 } = {}) {
  if (raw === undefined || raw === null || raw === "") return [];
  if (typeof raw === "object" && !Array.isArray(raw)) {
    throw new BadRequestError("Malformed filter parameter");
  }
  const items = (Array.isArray(raw) ? raw : String(raw).split(","))
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((v) => v && v !== "all" && !v.startsWith("$"))
    .map((v) => v.slice(0, maxLen));
  return [...new Set(items)].slice(0, maxItems);
}

/**
 * Validates and normalizes all S3-12 search, filter, sort, and pagination parameters.
 */
export function validateAndParseJobSearchQuery(rawQuery = {}) {
  if (!rawQuery || typeof rawQuery !== "object" || Array.isArray(rawQuery)) {
    throw new BadRequestError("Invalid query parameters");
  }

  for (const key of Object.keys(rawQuery)) {
    if (key.startsWith("$")) {
      throw new BadRequestError("Invalid query operator");
    }
  }

  const rawKeyword = rawQuery.keyword !== undefined ? rawQuery.keyword : rawQuery.search;
  if (rawKeyword !== undefined && typeof rawKeyword !== "string") {
    throw new BadRequestError("Search keyword must be a string");
  }
  const keyword = normalizeSearchKeyword(rawKeyword || "");

  const jobTypes = parseMultiValueParam(
    rawQuery.job_type !== undefined ? rawQuery.job_type : rawQuery.type,
  );
  for (const jt of jobTypes) {
    if (!VALID_JOB_TYPES.has(jt)) {
      throw new BadRequestError(`Invalid job_type filter: ${jt}`);
    }
  }

  const workModes = parseMultiValueParam(
    rawQuery.work_mode !== undefined ? rawQuery.work_mode : rawQuery.job_work_mode,
  );
  for (const wm of workModes) {
    if (!VALID_WORK_MODES.has(wm)) {
      throw new BadRequestError(`Invalid work_mode filter: ${wm}`);
    }
  }

  const locations = parseMultiValueParam(rawQuery.location);
  const skills = parseMultiValueParam(rawQuery.skills);
  const experiences = parseMultiValueParam(
    rawQuery.exp !== undefined ? rawQuery.exp : rawQuery.experience,
  );

  let companyId = null;
  if (rawQuery.company_id !== undefined && rawQuery.company_id !== "") {
    if (
      typeof rawQuery.company_id !== "string" ||
      !mongoose.Types.ObjectId.isValid(rawQuery.company_id)
    ) {
      throw new BadRequestError("Invalid company_id filter");
    }
    companyId = new mongoose.Types.ObjectId(rawQuery.company_id);
  }

  let minStipend = null;
  if (rawQuery.min_stipend !== undefined && rawQuery.min_stipend !== "") {
    minStipend = Number(rawQuery.min_stipend);
    if (Number.isNaN(minStipend) || minStipend < 0) {
      throw new BadRequestError("min_stipend must be a non-negative number");
    }
  }

  let maxStipend = null;
  if (rawQuery.max_stipend !== undefined && rawQuery.max_stipend !== "") {
    maxStipend = Number(rawQuery.max_stipend);
    if (Number.isNaN(maxStipend) || maxStipend < 0) {
      throw new BadRequestError("max_stipend must be a non-negative number");
    }
  }
  if (minStipend !== null && maxStipend !== null && minStipend > maxStipend) {
    throw new BadRequestError("min_stipend cannot exceed max_stipend");
  }

  let deadlineBefore = null;
  if (rawQuery.deadline_before !== undefined && rawQuery.deadline_before !== "") {
    if (typeof rawQuery.deadline_before !== "string") {
      throw new BadRequestError("Invalid deadline_before filter");
    }
    const parsedDate = new Date(rawQuery.deadline_before);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new BadRequestError("Invalid deadline_before date");
    }
    deadlineBefore = parsedDate;
  }

  const rawSort = rawQuery.sort !== undefined && rawQuery.sort !== "" ? String(rawQuery.sort) : "newest";
  if (!Object.prototype.hasOwnProperty.call(JOB_SORT_WHITELIST, rawSort)) {
    throw new BadRequestError(`Unsupported sort option: ${rawSort}`);
  }

  let page = DEFAULT_JOB_PAGE;
  if (rawQuery.page !== undefined && rawQuery.page !== "") {
    page = Number(rawQuery.page);
    if (!Number.isInteger(page) || page < 1) {
      throw new BadRequestError("page must be an integer >= 1");
    }
  }

  let limit = DEFAULT_JOB_LIMIT;
  if (rawQuery.limit !== undefined && rawQuery.limit !== "") {
    limit = Number(rawQuery.limit);
    if (!Number.isInteger(limit) || limit < 1) {
      throw new BadRequestError("limit must be an integer >= 1");
    }
    limit = Math.min(limit, MAX_JOB_LIMIT);
  }

  return {
    keyword,
    jobTypes,
    workModes,
    locations,
    skills,
    experiences,
    companyId,
    minStipend,
    maxStipend,
    deadlineBefore,
    sortKey: rawSort,
    sortSpec: JOB_SORT_WHITELIST[rawSort],
    page,
    limit,
  };
}

/**
 * Builds MongoDB filter combining S3-11 public visibility + institute isolation + S3-12 filters.
 * Never trusts client-provided instituteId/tenant overrides.
 */
export function buildStudentJobSearchMongoFilter(
  params,
  { studentCollegeId = null, studentInstituteId = null, matchingCompanyIds = [] } = {},
  now = new Date(),
) {
  const andConditions = [
    {
      $or: [
        ...(studentCollegeId ? [{ approved_colleges: studentCollegeId }] : []),
        ...(studentInstituteId ? [{ institute_id: studentInstituteId }] : []),
      ],
    },
    {
      $or: [
        { lifecycle_status: JOB_LIFECYCLE_STATUS.PUBLISHED },
        { lifecycle_status: { $exists: false }, job_status: "1" },
      ],
    },
    {
      $or: [
        { application_deadline: null },
        { application_deadline: { $exists: false } },
        { application_deadline: { $gt: now } },
      ],
    },
  ];

  // Ensure student always has at least one institute condition so empty scope never matches all
  if (andConditions[0].$or.length === 0) {
    andConditions[0] = { _id: null };
  }

  if (params.keyword) {
    const safeRx = new RegExp(escapeRegex(params.keyword), "i");
    const keywordOr = [
      { job_title: safeRx },
      { job_position: safeRx },
      { job_desc: safeRx },
      { job_skills: safeRx },
      { "job_location.city": safeRx },
      { "job_location.state": safeRx },
    ];
    if (Array.isArray(matchingCompanyIds) && matchingCompanyIds.length > 0) {
      keywordOr.push({ job_company_id: { $in: matchingCompanyIds } });
    }
    andConditions.push({ $or: keywordOr });
  }

  if (params.jobTypes.length > 0) {
    andConditions.push({ job_type: { $in: params.jobTypes } });
  }

  if (params.workModes.length > 0) {
    andConditions.push({ job_work_mode: { $in: params.workModes } });
  }

  if (params.locations.length > 0) {
    const locOr = params.locations.flatMap((loc) => {
      const rx = new RegExp(escapeRegex(loc), "i");
      return [
        { "job_location.city": rx },
        { "job_location.state": rx },
        { "job_location.country": rx },
      ];
    });
    andConditions.push({ $or: locOr });
  }

  if (params.skills.length > 0) {
    const skillOr = params.skills.map((sk) => ({
      job_skills: new RegExp(escapeRegex(sk), "i"),
    }));
    andConditions.push({ $or: skillOr });
  }

  if (params.experiences.length > 0) {
    const expOr = params.experiences.map((exp) => ({
      job_exp: new RegExp(escapeRegex(exp), "i"),
    }));
    andConditions.push({ $or: expOr });
  }

  if (params.companyId) {
    andConditions.push({ job_company_id: params.companyId });
  }

  if (params.minStipend !== null || params.maxStipend !== null) {
    const stipendRange = {};
    if (params.minStipend !== null) stipendRange.$gte = params.minStipend;
    if (params.maxStipend !== null) stipendRange.$lte = params.maxStipend;
    andConditions.push({ stipend_amount: stipendRange });
  }

  if (params.deadlineBefore) {
    andConditions.push({
      application_deadline: { $gt: now, $lte: params.deadlineBefore },
    });
  }

  return { $and: andConditions };
}

/**
 * Active company query filter used during keyword lookup for company names.
 */
export function buildActiveCompanyNameQuery(keyword) {
  if (!keyword) return null;
  const rx = new RegExp(escapeRegex(keyword), "i");
  return {
    company_name: rx,
    $or: [
      { lifecycle_status: COMPANY_MASTER_STATUS.ACTIVE },
      { lifecycle_status: { $exists: false }, company_status: { $ne: STATUS.DEACTIVE } },
    ],
  };
}

/**
 * Optional deterministic relevance tie-breaker when sort=relevance with a keyword.
 */
export function scoreJobRelevance(job, keyword) {
  if (!keyword) return 0;
  const q = keyword.toLowerCase();
  const title = String(job.job_title || "").toLowerCase();
  const position = String(job.job_position || "").toLowerCase();
  const company = String(job.job_company_id?.company_name || "").toLowerCase();
  const skills = String(job.job_skills || "").toLowerCase();

  let score = 0;
  if (title === q) score += 100;
  else if (title.startsWith(q)) score += 60;
  else if (title.includes(q)) score += 40;
  if (position.includes(q)) score += 25;
  if (company.includes(q)) score += 20;
  if (skills.includes(q)) score += 15;
  return score;
}
