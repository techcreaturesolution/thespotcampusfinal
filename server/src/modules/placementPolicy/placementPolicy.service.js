import {
  tbl_placement_eligibility_evaluation,
  tbl_placement_policy,
  tbl_placement_policy_audit_log,
  tbl_placement_policy_version,
} from "./placementPolicy.model.js";

const SCOPE_PRECEDENCE = {
  DRIVE_SPECIFIC: 5,
  BATCH: 4,
  BRANCH: 3,
  PROGRAM: 2,
  INSTITUTION: 1,
};

function createHttpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function resolveInstituteScope(user) {
  const inst = user?.institute_id || user?.college_id || user?.instituteId || null;
  if (!inst) {
    throw createHttpError(403, "Authenticated user is missing institution context");
  }
  return String(inst);
}

function validatePolicyDates(effectiveFrom, effectiveTo) {
  const from = new Date(effectiveFrom);
  if (Number.isNaN(from.getTime())) {
    throw createHttpError(400, "Valid effective_from date is required");
  }
  if (effectiveTo) {
    const to = new Date(effectiveTo);
    if (Number.isNaN(to.getTime()) || to <= from) {
      throw createHttpError(400, "effective_to must be after effective_from");
    }
  }
}

async function logAudit(policyId, instituteId, actorId, action, details = {}) {
  await tbl_placement_policy_audit_log.create({
    policy_id: policyId,
    institute_id: instituteId,
    actor_id: actorId,
    action,
    details,
  });
}

export async function createPolicy({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  validatePolicyDates(payload.effective_from || new Date(), payload.effective_to);

  const policy = await tbl_placement_policy.create({
    institute_id: instituteId,
    name: payload.name,
    description: payload.description || "",
    academic_year: payload.academic_year || "2026-27",
    applicability_scope: payload.applicability_scope || "INSTITUTION",
    program: payload.program || "",
    branch: payload.branch || "",
    batch: payload.batch || "",
    semester: payload.semester ?? null,
    drive_id: payload.drive_id || null,
    effective_from: payload.effective_from || new Date(),
    effective_to: payload.effective_to || null,
    status: "DRAFT",
    eligibility_rules: payload.eligibility_rules || {},
    restrictions: payload.restrictions || {},
    created_by: user._id || user.id,
  });

  await logAudit(policy._id, instituteId, user._id || user.id, "CREATED", { name: policy.name });
  return policy;
}

export async function listPolicies({ user, query = {} }) {
  const instituteId = resolveInstituteScope(user);
  const filter = { institute_id: instituteId };
  if (query.status) filter.status = query.status;
  if (query.academic_year) filter.academic_year = query.academic_year;
  if (query.applicability_scope) filter.applicability_scope = query.applicability_scope;
  return tbl_placement_policy.find(filter).sort({ updatedAt: -1 }).lean();
}

export async function getPolicyById({ user, policyId }) {
  const instituteId = resolveInstituteScope(user);
  const policy = await tbl_placement_policy.findOne({ _id: policyId, institute_id: instituteId }).lean();
  if (!policy) throw createHttpError(404, "Placement policy not found");
  return policy;
}

export async function updatePolicy({ user, policyId, payload }) {
  const instituteId = resolveInstituteScope(user);
  const policy = await tbl_placement_policy.findOne({ _id: policyId, institute_id: instituteId });
  if (!policy) throw createHttpError(404, "Placement policy not found");
  if (!["DRAFT", "REJECTED"].includes(policy.status)) {
    throw createHttpError(400, "Only DRAFT or returned policies can be edited directly");
  }
  if (payload.effective_from || payload.effective_to) {
    validatePolicyDates(payload.effective_from || policy.effective_from, payload.effective_to ?? policy.effective_to);
  }
  const allowedFields = [
    "name",
    "description",
    "academic_year",
    "applicability_scope",
    "program",
    "branch",
    "batch",
    "semester",
    "drive_id",
    "effective_from",
    "effective_to",
    "eligibility_rules",
    "restrictions",
  ];
  for (const field of allowedFields) {
    if (payload[field] !== undefined) policy[field] = payload[field];
  }
  await policy.save();
  await logAudit(policy._id, instituteId, user._id || user.id, "UPDATED");
  return policy;
}

export async function submitPolicy({ user, policyId }) {
  const instituteId = resolveInstituteScope(user);
  const policy = await tbl_placement_policy.findOne({ _id: policyId, institute_id: instituteId });
  if (!policy) throw createHttpError(404, "Placement policy not found");
  if (policy.status !== "DRAFT") throw createHttpError(400, "Only DRAFT policies can be submitted");
  policy.status = "PENDING_APPROVAL";
  await policy.save();
  await logAudit(policy._id, instituteId, user._id || user.id, "SUBMITTED_FOR_APPROVAL");
  return policy;
}

export async function approvePolicy({ user, policyId, remarks = "" }) {
  const instituteId = resolveInstituteScope(user);
  const policy = await tbl_placement_policy.findOne({ _id: policyId, institute_id: instituteId });
  if (!policy) throw createHttpError(404, "Placement policy not found");
  if (policy.status !== "PENDING_APPROVAL") throw createHttpError(400, "Policy must be PENDING_APPROVAL");
  policy.status = "APPROVED";
  policy.approved_by = user._id || user.id;
  policy.approval_remarks = remarks;
  await policy.save();
  await logAudit(policy._id, instituteId, user._id || user.id, "APPROVED", { remarks });
  return policy;
}

export async function rejectPolicy({ user, policyId, reason = "" }) {
  const instituteId = resolveInstituteScope(user);
  const policy = await tbl_placement_policy.findOne({ _id: policyId, institute_id: instituteId });
  if (!policy) throw createHttpError(404, "Placement policy not found");
  if (policy.status !== "PENDING_APPROVAL") throw createHttpError(400, "Policy must be PENDING_APPROVAL");
  policy.status = "DRAFT";
  policy.rejection_reason = reason;
  await policy.save();
  await logAudit(policy._id, instituteId, user._id || user.id, "REJECTED", { reason });
  return policy;
}

export async function publishPolicy({ user, policyId, changeSummary = "Initial publish" }) {
  const instituteId = resolveInstituteScope(user);
  const policy = await tbl_placement_policy.findOne({ _id: policyId, institute_id: instituteId });
  if (!policy) throw createHttpError(404, "Placement policy not found");
  if (policy.status !== "APPROVED") throw createHttpError(400, "Only APPROVED policies can be published");

  policy.status = "PUBLISHED";
  policy.published_by = user._id || user.id;
  const versionNumber = policy.current_version || 1;
  await policy.save();

  await tbl_placement_policy_version.create({
    policy_id: policy._id,
    institute_id: instituteId,
    version_number: versionNumber,
    change_summary: changeSummary,
    snapshot: policy.toObject(),
    created_by: policy.created_by,
    approved_by: policy.approved_by,
    published_by: policy.published_by,
    effective_from: policy.effective_from,
  });

  await logAudit(policy._id, instituteId, user._id || user.id, "PUBLISHED", { versionNumber, changeSummary });
  return policy;
}

export async function deactivatePolicy({ user, policyId, reason }) {
  if (!reason || !String(reason).trim()) {
    throw createHttpError(400, "Deactivation reason is mandatory");
  }
  const instituteId = resolveInstituteScope(user);
  const policy = await tbl_placement_policy.findOne({ _id: policyId, institute_id: instituteId });
  if (!policy) throw createHttpError(404, "Placement policy not found");
  policy.status = "DEACTIVATED";
  policy.deactivation_reason = reason;
  await policy.save();
  await logAudit(policy._id, instituteId, user._id || user.id, "DEACTIVATED", { reason });
  return policy;
}

export function evaluateStudentAgainstPolicy(policy, studentEvidence = {}) {
  const rules = policy?.eligibility_rules || {};
  const combinator = String(rules.combinator || "AND").toUpperCase();
  const criteriaResults = [];
  const missingEvidence = [];

  if (rules.min_cgpa !== null && rules.min_cgpa !== undefined) {
    if (studentEvidence.cgpa === null || studentEvidence.cgpa === undefined) {
      missingEvidence.push("cgpa");
      criteriaResults.push({ criterion: "min_cgpa", status: "PENDING_VERIFICATION", required: rules.min_cgpa, actual: null });
    } else {
      const passed = Number(studentEvidence.cgpa) >= Number(rules.min_cgpa);
      criteriaResults.push({
        criterion: "min_cgpa",
        status: passed ? "ELIGIBLE" : "INELIGIBLE",
        required: rules.min_cgpa,
        actual: studentEvidence.cgpa,
      });
    }
  }

  if (rules.max_active_backlogs !== null && rules.max_active_backlogs !== undefined) {
    if (studentEvidence.active_backlogs === null || studentEvidence.active_backlogs === undefined) {
      missingEvidence.push("active_backlogs");
      criteriaResults.push({
        criterion: "max_active_backlogs",
        status: "PENDING_VERIFICATION",
        required: rules.max_active_backlogs,
        actual: null,
      });
    } else {
      const passed = Number(studentEvidence.active_backlogs) <= Number(rules.max_active_backlogs);
      criteriaResults.push({
        criterion: "max_active_backlogs",
        status: passed ? "ELIGIBLE" : "INELIGIBLE",
        required: rules.max_active_backlogs,
        actual: studentEvidence.active_backlogs,
      });
    }
  }

  if (rules.max_historical_backlogs !== null && rules.max_historical_backlogs !== undefined) {
    if (studentEvidence.historical_backlogs !== null && studentEvidence.historical_backlogs !== undefined) {
      const passed = Number(studentEvidence.historical_backlogs) <= Number(rules.max_historical_backlogs);
      criteriaResults.push({
        criterion: "max_historical_backlogs",
        status: passed ? "ELIGIBLE" : "INELIGIBLE",
        required: rules.max_historical_backlogs,
        actual: studentEvidence.historical_backlogs,
      });
    }
  }

  if (rules.min_attendance !== null && rules.min_attendance !== undefined) {
    if (studentEvidence.attendance_percentage !== null && studentEvidence.attendance_percentage !== undefined) {
      const passed = Number(studentEvidence.attendance_percentage) >= Number(rules.min_attendance);
      criteriaResults.push({
        criterion: "min_attendance",
        status: passed ? "ELIGIBLE" : "INELIGIBLE",
        required: rules.min_attendance,
        actual: studentEvidence.attendance_percentage,
      });
    }
  }

  if (Array.isArray(rules.required_skills) && rules.required_skills.length > 0 && Array.isArray(studentEvidence.skills)) {
    const owned = new Set(studentEvidence.skills.map((s) => String(s).toLowerCase()));
    const missing = rules.required_skills.filter((reqSkill) => !owned.has(String(reqSkill).toLowerCase()));
    criteriaResults.push({
      criterion: "required_skills",
      status: missing.length === 0 ? "ELIGIBLE" : "INELIGIBLE",
      required: rules.required_skills,
      actual: studentEvidence.skills,
    });
  }

  const restrictions = policy?.restrictions || {};
  if (
    restrictions.max_applications_per_student !== null &&
    restrictions.max_applications_per_student !== undefined &&
    studentEvidence.active_applications_count !== undefined
  ) {
    const passed = Number(studentEvidence.active_applications_count) < Number(restrictions.max_applications_per_student);
    criteriaResults.push({
      criterion: "max_applications_per_student",
      status: passed ? "ELIGIBLE" : "INELIGIBLE",
      required: `< ${restrictions.max_applications_per_student}`,
      actual: studentEvidence.active_applications_count,
    });
  }

  if (
    restrictions.max_offers_allowed !== null &&
    restrictions.max_offers_allowed !== undefined &&
    studentEvidence.offers_count !== undefined
  ) {
    const passed = Number(studentEvidence.offers_count) < Number(restrictions.max_offers_allowed);
    criteriaResults.push({
      criterion: "max_offers_allowed",
      status: passed ? "ELIGIBLE" : "INELIGIBLE",
      required: `< ${restrictions.max_offers_allowed}`,
      actual: studentEvidence.offers_count,
    });
  }

  const hasIneligible = criteriaResults.some((c) => c.status === "INELIGIBLE");
  const hasEligible = criteriaResults.some((c) => c.status === "ELIGIBLE");
  const hasPending = missingEvidence.length > 0;

  let status = "ELIGIBLE";
  if (combinator === "OR") {
    if (hasEligible) status = "ELIGIBLE";
    else if (hasPending) status = "PENDING_VERIFICATION";
    else if (hasIneligible) status = "INELIGIBLE";
  } else {
    if (hasIneligible) status = "INELIGIBLE";
    else if (hasPending) status = "PENDING_VERIFICATION";
  }

  return {
    policy_id: policy._id,
    policy_version: policy.current_version || 1,
    applicability_scope: policy.applicability_scope,
    precedence_rank: SCOPE_PRECEDENCE[policy.applicability_scope] || 1,
    status,
    criteria_results: criteriaResults,
    missing_evidence: missingEvidence,
  };
}

export async function evaluateEligibility({ user, payload }) {
  const instituteId = resolveInstituteScope(user);
  const policies = await tbl_placement_policy
    .find({ institute_id: instituteId, status: "PUBLISHED" })
    .lean();

  if (!policies.length) {
    throw createHttpError(404, "No published placement policy found for this institution");
  }

  const sorted = [...policies].sort(
    (a, b) => (SCOPE_PRECEDENCE[b.applicability_scope] || 0) - (SCOPE_PRECEDENCE[a.applicability_scope] || 0),
  );
  const selectedPolicy = sorted[0];
  const evaluation = evaluateStudentAgainstPolicy(selectedPolicy, payload.student_evidence || {});

  const saved = await tbl_placement_eligibility_evaluation.create({
    policy_id: selectedPolicy._id,
    policy_version: evaluation.policy_version,
    institute_id: instituteId,
    student_id: payload.student_id || user.student_id || user._id || user.id,
    drive_id: payload.drive_id || null,
    status: evaluation.status,
    criteria_results: evaluation.criteria_results,
    missing_evidence: evaluation.missing_evidence,
  });

  return { ...evaluation, evaluation_id: saved._id };
}

export async function getPolicyVersions({ user, policyId }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_placement_policy_version
    .find({ policy_id: policyId, institute_id: instituteId })
    .sort({ version_number: -1 })
    .lean();
}

export async function getPolicyAuditLogs({ user, policyId }) {
  const instituteId = resolveInstituteScope(user);
  return tbl_placement_policy_audit_log
    .find({ policy_id: policyId, institute_id: instituteId })
    .sort({ createdAt: -1 })
    .lean();
}
