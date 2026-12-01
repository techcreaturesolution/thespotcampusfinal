import mongoose from "mongoose";
import EligibilityRuleSet from "./eligibilityRule.model.js";
import EligibilityResult from "./eligibilityResult.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_student from "../student/student.model.js";
import tbl_branch from "../branch/branch.model.js";
import tbl_degree from "../degree/degree.model.js";
import Skill from "../skills/skill.model.js";
import {
  assertCanViewJob,
  resolveEffectiveLifecycleStatus,
} from "../job/jobLifecycle.service.js";
import { validateEligibilityRuleSetPayload } from "./eligibilityRule.validation.js";
import { evaluateEligibilityRuleSet } from "./eligibilityRule.engine.js";
import {
  loadBatchStudentEligibilityContexts,
  loadStudentEligibilityContext,
} from "./eligibilityContext.service.js";
import { listRegisteredRuleTypes } from "./eligibilityRule.registry.js";
import {
  getStoredEligibilityResult,
  getStoredEligibilityResults,
  markOpportunityEligibilityResultsStale,
  persistBulkEligibilityResults,
  persistEligibilityResult,
} from "./eligibilityResult.service.js";
import { sanitizeEligibilityResultForStudent } from "./rejectionReason.service.js";
import { computeEffectiveEligibility } from "./eligibilityOverride.service.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import {
  doesJobMatchInstitute,
  resolveCanonicalStudentInstituteId,
  resolveCanonicalTpoInstituteId,
} from "../../utils/instituteScope.js";
import { recordAuditLog } from "../audit/audit.service.js";
import { JOB_LIFECYCLE_STATUS, RECRUITER_PERMISSIONS } from "../../utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";

const LOCKED_RULE_EDIT_STATES = new Set([
  JOB_LIFECYCLE_STATUS.ARCHIVED,
  JOB_LIFECYCLE_STATUS.CLOSED,
  JOB_LIFECYCLE_STATUS.CANCELLED,
  JOB_LIFECYCLE_STATUS.EXPIRED,
  JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
]);

async function resolveActorInstituteId(actor) {
  if (!actor) return null;
  if (actor.role === "College") return actor.userId ? String(actor.userId) : null;
  if (actor.role === "TPO") {
    const tpo = await tbl_tpo.findById(actor.userId).select("institute_id tpo_college_id").lean();
    return resolveCanonicalTpoInstituteId(tpo);
  }
  return null;
}

async function authorizeEligibilityRuleWrite(job, actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (!["Admin", "Company", "Recruiter", "TPO", "College"].includes(actor.role)) {
    throw new UnauthorizedError(`Role ${actor.role} cannot modify eligibility rules`);
  }

  const currentStatus = resolveEffectiveLifecycleStatus(job);
  if (LOCKED_RULE_EDIT_STATES.has(currentStatus) && actor.role !== "Admin") {
    throw new ConflictError(`Cannot modify eligibility rules while job is in ${currentStatus} state`);
  }
  if (currentStatus === JOB_LIFECYCLE_STATUS.REVIEW && actor.role !== "Admin") {
    throw new ConflictError("Cannot modify eligibility rules while job is under REVIEW");
  }

  if (actor.role === "Admin") return;

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
      mode: "write",
    });
    if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied: job belongs to another company");
    }
    return;
  }

  const actorInstituteId = await resolveActorInstituteId(actor);
  if (!actorInstituteId || !doesJobMatchInstitute(job, actorInstituteId)) {
    throw new NotFoundError("Opportunity not found");
  }
}

async function loadJobOrThrow(jobId) {
  if (!jobId || !mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid job ID");
  }
  const job = await tbl_jobpost.findById(jobId).lean();
  if (!job) throw new NotFoundError(`No job with id: ${jobId}`);
  return job;
}

export function getEligibilityRegistryMeta() {
  return listRegisteredRuleTypes();
}

export async function getJobEligibilityRules(jobId, actor) {
  const job = await loadJobOrThrow(jobId);

  let viewerActor = actor;
  if (actor?.role === "Student") {
    const student = await tbl_student
      .findById(actor.userId)
      .select("institute_id college_id")
      .lean();
    viewerActor = {
      ...actor,
      institute_id: resolveCanonicalStudentInstituteId(student),
    };
  }
  await assertCanViewJob(job, viewerActor);

  const ruleSet = await EligibilityRuleSet.findOne({ job_id: job._id }).lean();
  if (!ruleSet) {
    return {
      job_id: job._id,
      active: true,
      ruleSetVersion: 1,
      rootGroup: { group_id: "root", logic: "AND", rules: [], groups: [] },
    };
  }
  return ruleSet;
}

function collectDepartmentIdsFromGroup(group, out = []) {
  if (!group || typeof group !== "object") return out;
  for (const rule of group.rules || []) {
    if (String(rule?.rule_type || "").toUpperCase() === "DEPARTMENT") {
      const vals = Array.isArray(rule.value) ? rule.value : [rule.value];
      for (const v of vals) {
        if (v !== undefined && v !== null && String(v).trim() !== "") {
          out.push(String(v).trim());
        }
      }
    }
  }
  for (const child of group.groups || []) {
    collectDepartmentIdsFromGroup(child, out);
  }
  return out;
}

/**
 * Pure tenant/lifecycle validator for department IDs resolved from DB.
 */
export function validateDepartmentScope(departments, requestedIds, jobInstituteId) {
  const byId = new Map((departments || []).map((d) => [String(d._id), d]));
  for (const rawId of requestedIds) {
    const dept = byId.get(String(rawId));
    if (!dept || dept.is_deleted === true) {
      throw new BadRequestError(`Department '${rawId}' does not exist or is deleted`);
    }
    const status = String(dept.branch_status || dept.status || "").trim().toLowerCase();
    if (status === "inactive" || status === "deactive" || status === "archived") {
      throw new BadRequestError(`Department '${rawId}' is inactive and cannot be configured`);
    }
    if (jobInstituteId) {
      const deptInstId = dept.institute_id || dept.college_id || null;
      if (!deptInstId || String(deptInstId) !== String(jobInstituteId)) {
        throw new UnauthorizedError("Selected department does not belong to this institution");
      }
    }
  }
}

async function validateDepartmentRulesAgainstTenant(rootGroup, job) {
  const deptIds = [...new Set(collectDepartmentIdsFromGroup(rootGroup))];
  if (deptIds.length === 0) return;

  for (const id of deptIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestError(`Invalid department ID format: '${id}'`);
    }
  }

  const branches = await tbl_branch
    .find({ _id: { $in: deptIds } })
    .select("_id college_id institute_id branch_name branch_status status is_deleted")
    .lean();

  const jobInstituteId = job?.institute_id || null;
  validateDepartmentScope(branches, deptIds, jobInstituteId);
}

function collectCourseIdsFromGroup(group, out = []) {
  if (!group || typeof group !== "object") return out;
  for (const rule of group.rules || []) {
    if (String(rule?.rule_type || "").toUpperCase() === "COURSE") {
      const vals = Array.isArray(rule.value) ? rule.value : [rule.value];
      for (const v of vals) {
        if (v !== undefined && v !== null && String(v).trim() !== "") {
          out.push(String(v).trim());
        }
      }
    }
  }
  for (const child of group.groups || []) {
    collectCourseIdsFromGroup(child, out);
  }
  return out;
}

/**
 * Pure tenant/lifecycle validator for course/degree IDs resolved from DB.
 */
export function validateCourseScope(courses, requestedIds, jobInstituteId) {
  const byId = new Map((courses || []).map((c) => [String(c._id), c]));
  for (const rawId of requestedIds) {
    const course = byId.get(String(rawId));
    if (!course || course.is_deleted === true) {
      throw new BadRequestError(`Course '${rawId}' does not exist or is deleted`);
    }
    const status = String(course.degree_status || course.course_status || course.status || "")
      .trim()
      .toLowerCase();
    if (status === "inactive" || status === "deactive" || status === "archived") {
      throw new BadRequestError(`Course '${rawId}' is inactive and cannot be configured`);
    }
    if (jobInstituteId) {
      const courseInstId = course.institute_id || course.college_id || null;
      if (!courseInstId || String(courseInstId) !== String(jobInstituteId)) {
        throw new UnauthorizedError("Selected course does not belong to this institution");
      }
    }
  }
}

async function validateCourseRulesAgainstTenant(rootGroup, job) {
  const courseIds = [...new Set(collectCourseIdsFromGroup(rootGroup))];
  if (courseIds.length === 0) return;

  for (const id of courseIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestError(`Invalid course ID format: '${id}'`);
    }
  }

  const courses = await tbl_degree
    .find({ _id: { $in: courseIds } })
    .select("_id college_id institute_id degree_name degree_status status is_deleted")
    .lean();

  const jobInstituteId = job?.institute_id || null;
  validateCourseScope(courses, courseIds, jobInstituteId);
}

function collectSkillIdsFromGroup(group, out = []) {
  if (!group || typeof group !== "object") return out;
  for (const rule of group.rules || []) {
    const rt = String(rule?.rule_type || "").toUpperCase();
    if (rt === "SKILLS") {
      const vals = Array.isArray(rule.value) ? rule.value : [rule.value];
      for (const v of vals) {
        if (v !== undefined && v !== null && String(v).trim() !== "") {
          out.push(String(v).trim());
        }
      }
    }
  }
  for (const child of group.groups || []) {
    collectSkillIdsFromGroup(child, out);
  }
  return out;
}

/**
 * Pure lifecycle & tenant validator for canonical Skill IDs resolved from tbl_skill.
 */
export function validateSkillsScope(skills, requestedIds, jobInstituteId) {
  const byId = new Map((skills || []).map((s) => [String(s._id), s]));
  for (const rawId of requestedIds) {
    const skill = byId.get(String(rawId));
    if (!skill || skill.is_deleted === true) {
      throw new BadRequestError(`Skill '${rawId}' does not exist or is deleted`);
    }
    if (skill.is_active === false) {
      throw new BadRequestError(`Skill '${rawId}' is inactive and cannot be configured`);
    }
    const skillInstId = skill.institute_id || null;
    if (skillInstId && jobInstituteId && String(skillInstId) !== String(jobInstituteId)) {
      throw new UnauthorizedError("Selected skill does not belong to this institution");
    }
  }
}

async function validateSkillRulesAgainstMaster(rootGroup, job) {
  const skillIds = [...new Set(collectSkillIdsFromGroup(rootGroup))];
  if (skillIds.length === 0) return;

  for (const id of skillIds) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new BadRequestError(`Invalid skill ID format: '${id}'`);
    }
  }

  const skills = await Skill.find({ _id: { $in: skillIds } })
    .select("_id name is_active is_deleted institute_id")
    .lean();

  const jobInstituteId = job?.institute_id || null;
  validateSkillsScope(skills, skillIds, jobInstituteId);
}

export async function upsertJobEligibilityRules(jobId, payload, actor) {
  const job = await loadJobOrThrow(jobId);
  await authorizeEligibilityRuleWrite(job, actor);

  const validated = validateEligibilityRuleSetPayload(payload);
  await validateDepartmentRulesAgainstTenant(validated.rootGroup, job);
  await validateCourseRulesAgainstTenant(validated.rootGroup, job);
  await validateSkillRulesAgainstMaster(validated.rootGroup, job);
  const actorObjectId =
    actor?.userId && mongoose.Types.ObjectId.isValid(actor.userId)
      ? new mongoose.Types.ObjectId(actor.userId)
      : null;

  const existing = await EligibilityRuleSet.findOne({ job_id: job._id }).lean();
  const nextVersion = existing ? Number(existing.ruleSetVersion || 1) + 1 : 1;

  const saved = await EligibilityRuleSet.findOneAndUpdate(
    { job_id: job._id },
    {
      $set: {
        job_id: job._id,
        institute_id: job.institute_id || null,
        company_id: job.job_company_id || null,
        active: validated.active,
        rootGroup: validated.rootGroup,
        ruleSetVersion: nextVersion,
        updatedBy: actorObjectId,
      },
      $setOnInsert: {
        createdBy: actorObjectId,
      },
    },
    { new: true, upsert: true },
  );

  await markOpportunityEligibilityResultsStale(job._id, job.institute_id || null);

  await recordAuditLog({
    actorId: actorObjectId,
    actorRole: actor?.role || "System",
    targetModel: "Job",
    targetId: job._id,
    companyId: job.job_company_id || null,
    instituteId: job.institute_id || null,
    action: "ELIGIBILITY_RULES_UPDATED",
    relatedEntityType: "Job",
    relatedEntityId: job._id,
    previousValues: existing
      ? {
        ruleSetVersion: existing.ruleSetVersion,
        active: existing.active,
        logic: existing.rootGroup?.logic || "AND",
        rulesCount: (existing.rootGroup?.rules || []).length,
        groupsCount: (existing.rootGroup?.groups || []).length,
      }
      : null,
    newValues: {
      ruleSetVersion: nextVersion,
      active: validated.active,
      logic: validated.rootGroup?.logic || "AND",
      rulesCount: (validated.rootGroup?.rules || []).length,
      groupsCount: (validated.rootGroup?.groups || []).length,
    },
  });

  return saved;
}

export async function upsertSingleEligibilityRule(jobId, ruleId, rawRule, actor) {
  const job = await loadJobOrThrow(jobId);
  await authorizeEligibilityRuleWrite(job, actor);

  const existing = await EligibilityRuleSet.findOne({ job_id: job._id }).lean();
  const currentRoot = existing?.rootGroup || {
    group_id: "root",
    logic: "AND",
    rules: [],
    groups: [],
  };

  const targetRule = { ...rawRule, rule_id: ruleId || rawRule?.rule_id };
  const existingRules = Array.isArray(currentRoot.rules) ? [...currentRoot.rules] : [];
  const idx = existingRules.findIndex((r) => r.rule_id === targetRule.rule_id);
  if (idx >= 0) {
    existingRules[idx] = targetRule;
  } else {
    existingRules.push(targetRule);
  }

  return upsertJobEligibilityRules(
    jobId,
    {
      active: existing?.active !== false,
      rootGroup: { ...currentRoot, rules: existingRules },
    },
    actor,
  );
}

function removeRuleFromGroup(group, targetRuleId) {
  let removed = false;
  const filteredRules = (group.rules || []).filter((r) => {
    if (r.rule_id === targetRuleId) {
      removed = true;
      return false;
    }
    return true;
  });
  const updatedChildren = (group.groups || []).map((child) => {
    const childRes = removeRuleFromGroup(child, targetRuleId);
    if (childRes.removed) removed = true;
    return childRes.group;
  });
  return {
    removed,
    group: { ...group, rules: filteredRules, groups: updatedChildren },
  };
}

export async function deleteSingleEligibilityRule(jobId, ruleId, actor) {
  const job = await loadJobOrThrow(jobId);
  await authorizeEligibilityRuleWrite(job, actor);

  const existing = await EligibilityRuleSet.findOne({ job_id: job._id }).lean();
  if (!existing) {
    throw new NotFoundError(`Eligibility rule '${ruleId}' not found`);
  }

  const { removed, group: nextRoot } = removeRuleFromGroup(existing.rootGroup, ruleId);
  if (!removed) {
    throw new NotFoundError(`Eligibility rule '${ruleId}' not found`);
  }

  return upsertJobEligibilityRules(
    jobId,
    { active: existing.active, rootGroup: nextRoot },
    actor,
  );
}

function formatStructuredEligibilityResult(evalResult, { studentId, opportunityId }) {
  const conditions = (evalResult.evaluatedRules || []).map((r) => ({
    ruleId: r.ruleId,
    condition: r.ruleType,
    operator: r.operator,
    result:
      r.outcome === "PASSED"
        ? "PASS"
        : r.outcome === "MISSING_DATA"
          ? "MISSING_DATA"
          : "FAIL",
    reason: r.reason,
  }));

  return {
    student_id: studentId ? String(studentId) : null,
    opportunity_id: opportunityId ? String(opportunityId) : null,
    eligible: evalResult.eligible,
    result: evalResult.status,
    status: evalResult.status,
    conditions,
    rejection_reasons: Array.isArray(evalResult.rejection_reasons)
      ? evalResult.rejection_reasons
      : [],
    ...evalResult,
  };
}

export async function evaluateStudentEligibilityForJob(jobId, requestedStudentId, actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }

  const job = await loadJobOrThrow(jobId);

  let targetStudentId = requestedStudentId;
  if (actor.role === "Student") {
    if (requestedStudentId && String(requestedStudentId) !== String(actor.userId)) {
      throw new UnauthorizedError("Students can only evaluate their own eligibility");
    }
    targetStudentId = actor.userId;
  }

  if (!targetStudentId) {
    throw new BadRequestError("studentId is required for eligibility evaluation");
  }

  const [studentContext, ruleSet] = await Promise.all([
    loadStudentEligibilityContext(targetStudentId),
    EligibilityRuleSet.findOne({ job_id: job._id }).lean(),
  ]);

  if (
    job.institute_id &&
    studentContext.institute?.id &&
    String(studentContext.institute.id) !== String(job.institute_id)
  ) {
    throw new UnauthorizedError("Student does not belong to this opportunity's institute");
  }

  if (actor.role === "Student") {
    await assertCanViewJob(job, { ...actor, institute_id: studentContext.institute.id });
  } else if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
      mode: "read",
    });
    if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied");
    }
  } else if (actor.role === "TPO" || actor.role === "College") {
    const instId = await resolveActorInstituteId(actor);
    if (!instId || !doesJobMatchInstitute(job, instId)) {
      throw new NotFoundError("Opportunity not found");
    }
  }

  const evalResult = evaluateEligibilityRuleSet(ruleSet, studentContext, { now: new Date() });
  const structured = formatStructuredEligibilityResult(evalResult, {
    studentId: targetStudentId,
    opportunityId: job._id,
  });

  const persisted = await persistEligibilityResult({
    instituteId: job.institute_id || null,
    opportunityId: job._id,
    studentId: targetStudentId,
    evalResult: structured,
    ruleSet,
    studentInstituteId: studentContext.institute?.id || null,
    actor,
  });

  if (persisted?.override?.active === true) {
    const effective = computeEffectiveEligibility(persisted);
    return {
      ...structured,
      ...effective,
      result: effective.status,
      rules_version: Number(ruleSet?.ruleSetVersion || 1),
      is_current: true,
    };
  }

  return {
    ...structured,
    rules_version: Number(ruleSet?.ruleSetVersion || 1),
    is_current: true,
  };
}

/**
 * S4-12 — Bulk automatic eligibility calculation for an opportunity (zero N+1 queries, institute-scoped).
 */
export async function calculateEligibleStudentsForJob(
  jobId,
  actor,
  { studentIds = null, onlyEligible = false } = {},
) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (actor.role === "Student") {
    throw new UnauthorizedError("Students cannot perform bulk eligibility calculations");
  }

  const job = await loadJobOrThrow(jobId);

  if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
      mode: "read",
    });
    if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied");
    }
  } else if (actor.role === "TPO" || actor.role === "College") {
    const instId = await resolveActorInstituteId(actor);
    if (!instId || !doesJobMatchInstitute(job, instId)) {
      throw new NotFoundError("Opportunity not found");
    }
  }

  const instituteId = job.institute_id || null;
  const [ruleSet, studentContexts] = await Promise.all([
    EligibilityRuleSet.findOne({ job_id: job._id }).lean(),
    loadBatchStudentEligibilityContexts({ studentIds, instituteId }),
  ]);

  const canReadOverrides =
    mongoose.connection.readyState === 1 || EligibilityResult.find !== mongoose.Model.find;
  const activeOverrides = canReadOverrides
    ? await EligibilityResult.find({
      opportunity_id: job._id,
      ...(instituteId ? { institute_id: instituteId } : {}),
      "override.active": true,
    }).lean()
    : [];
  const overrideMap = new Map(
    (activeOverrides || []).map((ov) => [String(ov.student_id), ov.override]),
  );

  const now = new Date();
  const allResults = studentContexts.map((ctx) => {
    const evalResult = evaluateEligibilityRuleSet(ruleSet, ctx, { now });
    const structured = formatStructuredEligibilityResult(evalResult, {
      studentId: ctx.studentId,
      opportunityId: job._id,
    });
    const activeOv = overrideMap.get(String(ctx.studentId));
    if (activeOv?.active) {
      const effective = computeEffectiveEligibility({ ...structured, override: activeOv });
      return { ...structured, ...effective, result: effective.status };
    }
    return structured;
  });

  await persistBulkEligibilityResults({
    instituteId,
    opportunityId: job._id,
    evaluations: allResults,
    ruleSet,
  });

  const eligibleResults = allResults.filter((r) => r.eligible);
  return {
    opportunity_id: String(job._id),
    institute_id: instituteId ? String(instituteId) : null,
    ruleSetVersion: ruleSet?.ruleSetVersion || 1,
    totalEvaluated: allResults.length,
    eligibleCount: eligibleResults.length,
    eligibleStudentIds: eligibleResults.map((r) => r.student_id),
    results: onlyEligible ? eligibleResults : allResults,
  };
}

function hasConfiguredRulesInGroup(group) {
  if (!group || typeof group !== "object") return false;
  if (Array.isArray(group.rules) && group.rules.length > 0) return true;
  if (Array.isArray(group.groups)) {
    return group.groups.some((g) => hasConfiguredRulesInGroup(g));
  }
  return false;
}

/**
 * S4-12 — Authoritative automatic eligibility check used by application/drive submission flows.
 */
export async function evaluateJobApplicationEligibility(job, studentId) {
  const ruleSet = await EligibilityRuleSet.findOne({ job_id: job._id, active: true }).lean();
  const canReadOverride =
    mongoose.connection.readyState === 1 || EligibilityResult.findOne !== mongoose.Model.findOne;
  if (!ruleSet || !hasConfiguredRulesInGroup(ruleSet.rootGroup)) {
    const baseAuto = {
      student_id: String(studentId),
      opportunity_id: String(job._id),
      eligible: true,
      result: "ELIGIBLE",
      status: "ELIGIBLE",
      conditions: [],
      rejection_reasons: [],
    };
    if (canReadOverride) {
      const existingOv = await EligibilityResult.findOne({
        opportunity_id: job._id,
        student_id: studentId,
        "override.active": true,
      }).lean();
      if (existingOv?.override?.active) {
        const effective = computeEffectiveEligibility({ ...baseAuto, override: existingOv.override });
        return { ...baseAuto, ...effective, result: effective.status };
      }
    }
    return baseAuto;
  }
  const studentContext = await loadStudentEligibilityContext(studentId);
  const evalResult = evaluateEligibilityRuleSet(ruleSet, studentContext, { now: new Date() });
  const structured = formatStructuredEligibilityResult(evalResult, {
    studentId,
    opportunityId: job._id,
  });
  const persisted = await persistEligibilityResult({
    instituteId: job.institute_id || null,
    opportunityId: job._id,
    studentId,
    evalResult: structured,
    ruleSet,
    studentInstituteId: studentContext.institute?.id || null,
  });
  if (persisted?.override?.active === true) {
    const effective = computeEffectiveEligibility(persisted);
    return { ...structured, ...effective, result: effective.status };
  }
  return structured;
}

export async function getOpportunityEligibilityResults(jobId, actor, query = {}) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  if (actor.role === "Student") {
    throw new UnauthorizedError("Students cannot list opportunity eligibility results");
  }

  const job = await loadJobOrThrow(jobId);
  if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
      mode: "read",
    });
    if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied");
    }
  } else if (actor.role === "TPO" || actor.role === "College") {
    const instId = await resolveActorInstituteId(actor);
    if (!instId || !doesJobMatchInstitute(job, instId)) {
      throw new NotFoundError("Opportunity not found");
    }
  }

  const currentRuleSet = await EligibilityRuleSet.findOne({ job_id: job._id }).lean();
  const eligibleFilter =
    query.eligible === "true" || query.eligible === true
      ? true
      : query.eligible === "false" || query.eligible === false
        ? false
        : null;

  return getStoredEligibilityResults(job._id, {
    instituteId: job.institute_id || null,
    status: query.status || null,
    eligible: eligibleFilter,
    page: query.page || 1,
    limit: query.limit || 50,
    currentRuleSet,
  });
}

export async function getStudentOpportunityEligibilityResult(jobId, requestedStudentId, actor) {
  if (!actor || !actor.role) {
    throw new UnauthorizedError("Authentication required");
  }
  const job = await loadJobOrThrow(jobId);
  let targetStudentId = requestedStudentId;

  if (actor.role === "Student") {
    if (requestedStudentId && String(requestedStudentId) !== String(actor.userId)) {
      throw new UnauthorizedError("Students can only view their own eligibility result");
    }
    targetStudentId = actor.userId;
  } else if (actor.role === "Company" || actor.role === "Recruiter") {
    const ctx = await resolveCompanyRecruitmentActor(actor, {
      requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
      mode: "read",
    });
    if (!job.job_company_id || String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError("Access denied");
    }
  } else if (actor.role === "TPO" || actor.role === "College") {
    const instId = await resolveActorInstituteId(actor);
    if (!instId || !doesJobMatchInstitute(job, instId)) {
      throw new NotFoundError("Opportunity not found");
    }
  }

  if (!targetStudentId || !mongoose.Types.ObjectId.isValid(targetStudentId)) {
    throw new BadRequestError("Valid studentId is required");
  }

  const currentRuleSet = await EligibilityRuleSet.findOne({ job_id: job._id }).lean();
  const stored = await getStoredEligibilityResult(job._id, targetStudentId, {
    instituteId: job.institute_id || null,
    currentRuleSet,
  });
  if (!stored) return null;
  return actor.role === "Student" ? sanitizeEligibilityResultForStudent(stored) : stored;
}
