import mongoose from "mongoose";
import tbl_mock_placement_campaign, {
  MOCK_CAMPAIGN_STATUS,
  MOCK_DECISION_STATUS,
  MOCK_OFFER_STATUS,
  MOCK_REGISTRATION_STATUS,
  tbl_mock_campaign_evaluation,
  tbl_mock_campaign_job,
  tbl_mock_campaign_offer,
  tbl_mock_campaign_progress,
  tbl_mock_campaign_registration,
  tbl_mock_campaign_stage,
  tbl_mock_campaign_stage_assignment,
} from "./mockCampaign.model.js";
import tbl_company from "../company/company.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_notification from "../notifications/notification.model.js";
import { buildStudentEligibilityContextFromData } from "../eligibility/eligibilityContext.service.js";
import { evaluateEligibilityRuleSet } from "../eligibility/eligibilityRule.engine.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import { toObjectId } from "../exam/aptitude.service.js";

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "findOne") {
  if (!model || typeof model[method] !== "function") return false;
  if (model[method].name !== method) return true;
  return mongoose.connection.readyState === 1;
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

async function resolveManagerInstitute(actor = {}, bodyOrQuery = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!["Admin", "TPO", "College"].includes(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College users can manage mock campaigns");
  }
  if (actor.role === "Admin") {
    const inst = bodyOrQuery.institute_id || bodyOrQuery.instituteId || actor.instituteId || null;
    return inst ? toObjectId(inst, "institute_id") : null;
  }
  if (actor.role === "TPO") {
    const tpo = isModelActive(tbl_tpo, "findById")
      ? await tbl_tpo.findById(actor.userId).lean()
      : null;
    const tpoInst = tpo ? resolveCanonicalTpoInstituteId(tpo) : actor.instituteId || null;
    if (!tpoInst) throw httpError(403, "TPO institute scope is not configured");
    const reqInst = bodyOrQuery.institute_id || bodyOrQuery.instituteId;
    if (reqInst && String(reqInst) !== String(tpoInst)) {
      throw httpError(403, "Cross-institute campaign access denied");
    }
    return toObjectId(tpoInst, "institute_id");
  }
  const collegeInst = actor.instituteId || actor.collegeId || actor.userId;
  if (!collegeInst) throw httpError(403, "College institute scope is not configured");
  return toObjectId(collegeInst, "institute_id");
}

function assertCampaignOwnership(campaign, actor, instituteId) {
  if (!campaign || campaign.is_deleted) throw httpError(404, "Mock placement campaign not found");
  if (actor.role !== "Admin" && instituteId && campaign.institute_id) {
    if (String(campaign.institute_id) !== String(instituteId)) {
      throw httpError(403, "Cross-institute campaign access denied");
    }
  }
}

async function sendNotificationSafe({ userId, title, message, meta = {} }) {
  if (!userId || !isModelActive(tbl_notification, "create")) return;
  try {
    await tbl_notification.create({
      user_id: userId,
      title,
      message,
      type: "INFO",
      metadata: { ...meta, is_simulated: true },
    });
  } catch {
    // Non-blocking notification
  }
}

// ==================== CAMPAIGN CRUD & LIFECYCLE ====================

export async function createMockCampaign(payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  if (!payload.campaign_title || !String(payload.campaign_title).trim()) {
    throw httpError(400, "campaign_title is required");
  }
  if (!payload.campaign_code || !String(payload.campaign_code).trim()) {
    throw httpError(400, "campaign_code is required");
  }
  const startDate = new Date(payload.start_date);
  const endDate = new Date(payload.end_date);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
    throw httpError(400, "Valid start_date and end_date (end_date > start_date) are required");
  }

  const code = String(payload.campaign_code).trim().toUpperCase();
  if (isModelActive(tbl_mock_placement_campaign, "findOne")) {
    const existing = await tbl_mock_placement_campaign.findOne({
      institute_id: instituteId,
      campaign_code: code,
      is_deleted: { $ne: true },
    });
    if (existing) {
      throw httpError(409, `Campaign code "${code}" already exists`, "DUPLICATE_CAMPAIGN_CODE");
    }
  }

  let companyName = payload.mock_company_name || "";
  let companyLogo = payload.mock_company_logo || "";
  let isSimulatedCompany = payload.is_simulated_company !== undefined ? Boolean(payload.is_simulated_company) : true;

  if (payload.company_id && isModelActive(tbl_company, "findById")) {
    const company = await resolveQuery(tbl_company.findById(toObjectId(payload.company_id, "company_id")));
    if (company) {
      companyName = company.display_name || company.company_name || companyName;
      companyLogo = company.logo_url || companyLogo;
      isSimulatedCompany = false;
    }
  }
  if (!companyName) throw httpError(400, "mock_company_name or valid company_id is required");

  const campaign = await tbl_mock_placement_campaign.create({
    institute_id: instituteId,
    campaign_title: String(payload.campaign_title).trim(),
    campaign_code: code,
    description: payload.description || "",
    objectives: payload.objectives || "",
    company_id: payload.company_id ? toObjectId(payload.company_id, "company_id") : null,
    is_simulated_company: isSimulatedCompany,
    mock_company_name: companyName,
    mock_company_logo: companyLogo,
    department_ids: Array.isArray(payload.department_ids) ? payload.department_ids : [],
    course_ids: Array.isArray(payload.course_ids) ? payload.course_ids : [],
    batches: Array.isArray(payload.batches) ? payload.batches : [],
    eligibility_rule_set: payload.eligibility_rule_set || null,
    start_date: startDate,
    end_date: endDate,
    registration_start_date: payload.registration_start_date ? new Date(payload.registration_start_date) : null,
    registration_deadline: payload.registration_deadline ? new Date(payload.registration_deadline) : null,
    max_capacity: payload.max_capacity ? Number(payload.max_capacity) : null,
    coordinator_id: actor.userId ? toObjectId(actor.userId, "coordinator_id") : null,
    status: MOCK_CAMPAIGN_STATUS.DRAFT,
    is_simulated: true,
  });

  if (Array.isArray(payload.jobs) && payload.jobs.length > 0) {
    await configureMockCampaignJobs(String(campaign._id), payload.jobs, actor);
  }
  if (Array.isArray(payload.stages) && payload.stages.length > 0) {
    await configureCampaignStages(String(campaign._id), payload.stages, actor);
  }

  return campaign;
}

export async function updateMockCampaign(campaignId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  const mutable = [
    "campaign_title",
    "description",
    "objectives",
    "mock_company_name",
    "department_ids",
    "course_ids",
    "batches",
    "eligibility_rule_set",
    "start_date",
    "end_date",
    "registration_start_date",
    "registration_deadline",
    "max_capacity",
    "status",
  ];
  for (const field of mutable) {
    if (payload[field] !== undefined) campaign[field] = payload[field];
  }
  if (typeof campaign.save === "function") await campaign.save();
  return campaign;
}

export async function publishMockCampaign(campaignId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);
  campaign.status = MOCK_CAMPAIGN_STATUS.REGISTRATION_OPEN;
  if (typeof campaign.save === "function") await campaign.save();
  return campaign;
}

export async function cancelMockCampaign(campaignId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);
  campaign.status = MOCK_CAMPAIGN_STATUS.CANCELLED;
  if (typeof campaign.save === "function") await campaign.save();
  return campaign;
}

export async function archiveMockCampaign(campaignId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);
  campaign.status = MOCK_CAMPAIGN_STATUS.ARCHIVED;
  if (typeof campaign.save === "function") await campaign.save();
  return campaign;
}

export async function listMockCampaigns(query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const filter = { is_deleted: { $ne: true } };
  if (instituteId) filter.institute_id = instituteId;
  if (query.status) filter.status = query.status;
  if (query.search) {
    filter.$or = [
      { campaign_title: { $regex: String(query.search).trim(), $options: "i" } },
      { campaign_code: { $regex: String(query.search).trim(), $options: "i" } },
      { mock_company_name: { $regex: String(query.search).trim(), $options: "i" } },
    ];
  }
  const campaigns = await resolveQuery(tbl_mock_placement_campaign.find(filter));
  return { campaigns };
}

export async function getMockCampaignDetails(campaignId) {
  const campaign = await resolveQuery(
    tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId")),
  );
  if (!campaign || campaign.is_deleted) throw httpError(404, "Mock placement campaign not found");

  const [jobs, stages] = await Promise.all([
    isModelActive(tbl_mock_campaign_job, "find")
      ? resolveQuery(tbl_mock_campaign_job.find({ campaign_id: campaign._id }))
      : [],
    isModelActive(tbl_mock_campaign_stage, "find")
      ? resolveQuery(tbl_mock_campaign_stage.find({ campaign_id: campaign._id }))
      : [],
  ]);

  return { campaign, jobs, stages: stages.sort((a, b) => a.stage_sequence - b.stage_sequence) };
}

export async function configureMockCampaignJobs(campaignId, jobs = [], actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  if (isModelActive(tbl_mock_campaign_job, "deleteMany")) {
    await tbl_mock_campaign_job.deleteMany({ campaign_id: campaign._id });
  }
  const created = [];
  for (const j of jobs) {
    if (!j.job_role) throw httpError(400, "Each campaign job requires job_role");
    created.push(
      await tbl_mock_campaign_job.create({
        campaign_id: campaign._id,
        job_id: j.job_id ? toObjectId(j.job_id, "job_id") : null,
        job_role: String(j.job_role).trim(),
        job_description: j.job_description || "",
        required_skills: Array.isArray(j.required_skills) ? j.required_skills : [],
        expected_package_lpa: Number(j.expected_package_lpa || 0),
        eligibility_rule_set: j.eligibility_rule_set || null,
      }),
    );
  }
  return created;
}

// ==================== STEP 4 ELIGIBILITY & REGISTRATION ====================

export function evaluateStudentCampaignEligibility(campaign, student) {
  const reasons = [];
  if (
    Array.isArray(campaign.department_ids) &&
    campaign.department_ids.length > 0 &&
    (!student.branch_id || !campaign.department_ids.map(String).includes(String(student.branch_id)))
  ) {
    reasons.push("Department is not targeted by this mock campaign");
  }
  if (
    Array.isArray(campaign.course_ids) &&
    campaign.course_ids.length > 0 &&
    (!student.degree_id || !campaign.course_ids.map(String).includes(String(student.degree_id)))
  ) {
    reasons.push("Course is not targeted by this mock campaign");
  }
  if (
    Array.isArray(campaign.batches) &&
    campaign.batches.length > 0 &&
    (!student.academic_batch || !campaign.batches.map(String).includes(String(student.academic_batch)))
  ) {
    reasons.push("Batch is not targeted by this mock campaign");
  }

  if (campaign.eligibility_rule_set) {
    const context = buildStudentEligibilityContextFromData({
      student,
      studentSkills: student.skills || [],
      studentCertifications: student.certifications || [],
    });
    const evalResult = evaluateEligibilityRuleSet(campaign.eligibility_rule_set, context);
    if (!evalResult.eligible) {
      reasons.push(...(evalResult.rejection_reasons || ["Eligibility criteria not met"]));
    }
  }

  return { eligible: reasons.length === 0, reasons };
}

export async function getCampaignEligibleStudents(campaignId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  const filter = instituteId ? { institute_id: instituteId } : {};
  const students = isModelActive(tbl_student, "find")
    ? await resolveQuery(tbl_student.find(filter))
    : [];

  const eligible = [];
  const ineligible = [];
  for (const stu of students) {
    const res = evaluateStudentCampaignEligibility(campaign, stu);
    if (res.eligible) eligible.push({ student: stu, reasons: [] });
    else ineligible.push({ student: stu, reasons: res.reasons });
  }
  return { eligible, ineligible };
}

export async function registerForMockCampaign(campaignId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const isSelf = actor.role === "Student";
  const studentId = toObjectId(isSelf ? actor.userId : payload.student_id || actor.userId, "student_id");
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  if (!campaign || campaign.is_deleted) throw httpError(404, "Mock placement campaign not found");

  if (
    ![
      MOCK_CAMPAIGN_STATUS.PUBLISHED,
      MOCK_CAMPAIGN_STATUS.REGISTRATION_OPEN,
      MOCK_CAMPAIGN_STATUS.ONGOING,
    ].includes(campaign.status)
  ) {
    throw httpError(403, "Registration is not open for this mock campaign");
  }
  if (campaign.registration_deadline && new Date() > new Date(campaign.registration_deadline)) {
    throw httpError(403, "Registration deadline has passed");
  }

  if (isModelActive(tbl_mock_campaign_registration, "findOne")) {
    const existing = await tbl_mock_campaign_registration.findOne({
      campaign_id: campaign._id,
      student_id: studentId,
    });
    if (existing && existing.status !== MOCK_REGISTRATION_STATUS.CANCELLED) {
      throw httpError(409, "Student is already registered for this mock campaign", "DUPLICATE_REGISTRATION");
    }
  }

  const student = isModelActive(tbl_student, "findById")
    ? await resolveQuery(tbl_student.findById(studentId))
    : null;
  let eligibilityStatus = "ELIGIBLE";
  let eligibilityReasons = [];
  if (student) {
    const evalRes = evaluateStudentCampaignEligibility(campaign, student);
    if (!evalRes.eligible) {
      if (isSelf || !payload.override_eligibility) {
        throw httpError(403, evalRes.reasons[0] || "Student is not eligible for this campaign");
      }
      eligibilityStatus = "OVERRIDDEN";
      eligibilityReasons = evalRes.reasons;
    }
  }

  let regStatus = MOCK_REGISTRATION_STATUS.REGISTERED;
  if (campaign.max_capacity && isModelActive(tbl_mock_campaign_registration, "countDocuments")) {
    const activeCount = await tbl_mock_campaign_registration.countDocuments({
      campaign_id: campaign._id,
      status: { $in: [MOCK_REGISTRATION_STATUS.REGISTERED, MOCK_REGISTRATION_STATUS.APPROVED] },
    });
    if (activeCount >= campaign.max_capacity) {
      regStatus = MOCK_REGISTRATION_STATUS.WAITLISTED;
    }
  }

  const registration = await tbl_mock_campaign_registration.create({
    campaign_id: campaign._id,
    institute_id: campaign.institute_id,
    student_id: studentId,
    job_id: payload.job_id ? toObjectId(payload.job_id, "job_id") : null,
    status: regStatus,
    eligibility_status: eligibilityStatus,
    eligibility_reasons: eligibilityReasons,
    override_reason: eligibilityStatus === "OVERRIDDEN" ? payload.override_reason || "Admin override" : "",
    overridden_by: eligibilityStatus === "OVERRIDDEN" ? toObjectId(actor.userId, "userId") : null,
    source: isSelf ? "SELF" : actor.role === "TPO" ? "TPO" : "ADMIN",
  });

  if (isModelActive(tbl_mock_campaign_progress, "create")) {
    await tbl_mock_campaign_progress.create({
      campaign_id: campaign._id,
      student_id: studentId,
      current_stage_sequence: 1,
      overall_status: "IN_PROGRESS",
      audit_trail: [
        {
          from_stage: 0,
          to_stage: 1,
          decision: regStatus,
          actor_id: toObjectId(actor.userId, "actor_id"),
          reason: "Campaign registration",
        },
      ],
    });
  }

  await sendNotificationSafe({
    userId: studentId,
    title: "Mock Campaign Registration",
    message: `Your registration status for "${campaign.campaign_title}" is ${regStatus}.`,
    meta: { campaign_id: String(campaign._id) },
  });

  return registration;
}

export async function bulkRegisterForMockCampaign(campaignId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  const ids = Array.isArray(payload.student_ids) ? payload.student_ids : [];
  let registeredCount = 0;
  for (const sId of ids) {
    try {
      await registerForMockCampaign(
        String(campaign._id),
        { student_id: sId, override_eligibility: Boolean(payload.override_eligibility) },
        actor,
      );
      registeredCount += 1;
    } catch {
      // Skip duplicates/ineligible
    }
  }
  return { registeredCount };
}

// ==================== STAGES, ASSESSMENTS, INTERVIEWS & EVALUATION ====================

export async function configureCampaignStages(campaignId, stages = [], actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  if (!Array.isArray(stages) || stages.length === 0) {
    throw httpError(400, "At least one stage is required");
  }

  if (isModelActive(tbl_mock_campaign_stage, "deleteMany")) {
    await tbl_mock_campaign_stage.deleteMany({ campaign_id: campaign._id });
  }

  const created = [];
  for (let i = 0; i < stages.length; i += 1) {
    const s = stages[i];
    created.push(
      await tbl_mock_campaign_stage.create({
        campaign_id: campaign._id,
        stage_name: String(s.stage_name || s.stage_type).trim(),
        stage_type: s.stage_type,
        stage_sequence: Number(s.stage_sequence || i + 1),
        is_enabled: s.is_enabled !== undefined ? Boolean(s.is_enabled) : true,
        is_mandatory: s.is_mandatory !== undefined ? Boolean(s.is_mandatory) : true,
        qualifying_marks: Number(s.qualifying_marks || 0),
        max_marks: Number(s.max_marks || 100),
        weightage: Number(s.weightage ?? 1),
        deadline: s.deadline ? new Date(s.deadline) : null,
        progression_mode: s.progression_mode || "MANUAL",
        mock_test_id: s.mock_test_id ? toObjectId(s.mock_test_id, "mock_test_id") : null,
        company_template_id: s.company_template_id
          ? toObjectId(s.company_template_id, "company_template_id")
          : null,
        test_series_id: s.test_series_id ? toObjectId(s.test_series_id, "test_series_id") : null,
        practice_schedule_id: s.practice_schedule_id
          ? toObjectId(s.practice_schedule_id, "practice_schedule_id")
          : null,
      }),
    );
  }
  return created;
}

export async function assignStageAssessment(campaignId, stageId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  const stage = await tbl_mock_campaign_stage.findById(toObjectId(stageId, "stageId"));
  if (!stage || String(stage.campaign_id) !== String(campaign._id)) {
    throw httpError(404, "Mock campaign stage not found");
  }

  if (payload.mock_test_id) stage.mock_test_id = toObjectId(payload.mock_test_id, "mock_test_id");
  if (payload.company_template_id)
    stage.company_template_id = toObjectId(payload.company_template_id, "company_template_id");
  if (payload.test_series_id) stage.test_series_id = toObjectId(payload.test_series_id, "test_series_id");
  if (payload.practice_schedule_id)
    stage.practice_schedule_id = toObjectId(payload.practice_schedule_id, "practice_schedule_id");
  if (typeof stage.save === "function") await stage.save();
  return stage;
}

export async function scheduleMockStageInterview(campaignId, stageId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  const stage = await tbl_mock_campaign_stage.findById(toObjectId(stageId, "stageId"));
  if (!stage || String(stage.campaign_id) !== String(campaign._id)) {
    throw httpError(404, "Mock campaign stage not found");
  }
  if (!payload.student_id || !payload.evaluator_id) {
    throw httpError(400, "student_id and evaluator_id are required");
  }

  const assignment = await tbl_mock_campaign_stage_assignment.create({
    campaign_id: campaign._id,
    stage_id: stage._id,
    student_id: toObjectId(payload.student_id, "student_id"),
    evaluator_id: toObjectId(payload.evaluator_id, "evaluator_id"),
    interview_mode: payload.interview_mode || "ONLINE",
    scheduled_at: payload.scheduled_at ? new Date(payload.scheduled_at) : new Date(),
    instructions: payload.instructions || "",
    status: "SCHEDULED",
  });

  await sendNotificationSafe({
    userId: payload.student_id,
    title: "Mock Interview Scheduled",
    message: `Your mock ${stage.stage_name} for "${campaign.campaign_title}" has been scheduled.`,
    meta: { campaign_id: String(campaign._id), stage_id: String(stage._id) },
  });

  return assignment;
}

export async function getEvaluatorMockAssignments(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const evalId = toObjectId(actor.userId, "evaluator_id");
  const assignments = isModelActive(tbl_mock_campaign_stage_assignment, "find")
    ? await resolveQuery(tbl_mock_campaign_stage_assignment.find({ evaluator_id: evalId }))
    : [];
  return { assignments };
}

export async function recordStageEvaluation(campaignId, stageId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const isManager = ["Admin", "TPO", "College"].includes(actor.role);
  const stage = await tbl_mock_campaign_stage.findById(toObjectId(stageId, "stageId"));
  if (!stage || String(stage.campaign_id) !== String(campaignId)) {
    throw httpError(404, "Mock campaign stage not found");
  }

  const studentId = toObjectId(payload.student_id, "student_id");
  const evaluatorId = toObjectId(actor.userId, "evaluator_id");

  if (!isManager && isModelActive(tbl_mock_campaign_stage_assignment, "findOne")) {
    const assigned = await tbl_mock_campaign_stage_assignment.findOne({
      stage_id: stage._id,
      student_id: studentId,
      evaluator_id: evaluatorId,
    });
    if (!assigned) {
      throw httpError(403, "Only assigned evaluators or Admin/TPO can submit stage evaluations");
    }
  }

  const score = Number(payload.score ?? 0);
  const maxScore = Number(payload.max_score || stage.max_marks || 100);
  const decision =
    payload.decision ||
    (score >= (stage.qualifying_marks || 0)
      ? MOCK_DECISION_STATUS.QUALIFIED
      : MOCK_DECISION_STATUS.REJECTED);

  const evaluation = await tbl_mock_campaign_evaluation.create({
    campaign_id: stage.campaign_id,
    stage_id: stage._id,
    student_id: studentId,
    evaluator_id: evaluatorId,
    score,
    max_score: maxScore,
    feedback: payload.feedback || "",
    decision,
  });

  if (stage.progression_mode === "AUTOMATIC" && isModelActive(tbl_mock_campaign_progress, "findOne")) {
    await advanceStudentStage(
      String(stage.campaign_id),
      String(studentId),
      {
        decision,
        reason: `Automatic stage progression (score ${score}/${maxScore})`,
      },
      actor,
    );
  }

  return evaluation;
}

export async function advanceStudentStage(campaignId, studentId, payload = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const cId = toObjectId(campaignId, "campaignId");
  const sId = toObjectId(studentId, "studentId");

  const progress = await tbl_mock_campaign_progress.findOne({
    campaign_id: cId,
    student_id: sId,
  });
  if (!progress) throw httpError(404, "Student campaign progress not found");

  const fromStage = progress.current_stage_sequence || 1;
  const decision = payload.decision || MOCK_DECISION_STATUS.QUALIFIED;
  let toStage = fromStage;

  if (decision === MOCK_DECISION_STATUS.QUALIFIED) {
    toStage = fromStage + 1;
    progress.current_stage_sequence = toStage;
    progress.overall_status = "IN_PROGRESS";
  } else if (decision === MOCK_DECISION_STATUS.REJECTED) {
    progress.overall_status = "REJECTED";
  } else if (decision === MOCK_DECISION_STATUS.ON_HOLD) {
    progress.overall_status = "ON_HOLD";
  } else if (decision === MOCK_DECISION_STATUS.MOCK_SELECTED) {
    progress.overall_status = "MOCK_SELECTED";
  }

  progress.audit_trail = Array.isArray(progress.audit_trail) ? progress.audit_trail : [];
  progress.audit_trail.push({
    from_stage: fromStage,
    to_stage: toStage,
    decision,
    actor_id: toObjectId(actor.userId, "actor_id"),
    reason: payload.reason || "Stage decision updated",
    timestamp: new Date(),
  });
  if (typeof progress.save === "function") await progress.save();

  await sendNotificationSafe({
    userId: sId,
    title: `Mock Stage Update: ${decision}`,
    message: `Your mock campaign status was updated to ${decision}.`,
    meta: { campaign_id: String(cId) },
  });

  return progress;
}

// ==================== SIMULATED MOCK OFFERS (ISOLATED) ====================

export async function generateMockOffer(campaignId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  if (!payload.student_id || !payload.job_role) {
    throw httpError(400, "student_id and job_role are required for mock offer");
  }

  const studentId = toObjectId(payload.student_id, "student_id");
  const offer = await tbl_mock_campaign_offer.create({
    campaign_id: campaign._id,
    student_id: studentId,
    mock_company_name: campaign.mock_company_name,
    job_role: String(payload.job_role).trim(),
    simulated_package_lpa: Number(payload.simulated_package_lpa || 0),
    valid_until: payload.valid_until ? new Date(payload.valid_until) : null,
    letter_content:
      payload.letter_content ||
      `[SIMULATED MOCK OFFER] Congratulations! This is a practice offer for ${payload.job_role} at ${campaign.mock_company_name}.`,
    status: MOCK_OFFER_STATUS.ISSUED,
    is_simulated: true,
  });

  if (isModelActive(tbl_mock_campaign_progress, "findOne")) {
    const prog = await tbl_mock_campaign_progress.findOne({
      campaign_id: campaign._id,
      student_id: studentId,
    });
    if (prog) {
      prog.overall_status = "MOCK_SELECTED";
      if (typeof prog.save === "function") await prog.save();
    }
  }

  await sendNotificationSafe({
    userId: studentId,
    title: "Simulated Mock Offer Released",
    message: `You received a simulated mock offer from ${campaign.mock_company_name} for ${payload.job_role}.`,
    meta: { campaign_id: String(campaign._id) },
  });

  return offer;
}

export async function respondToMockOffer(campaignId, action, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const offer = await tbl_mock_campaign_offer.findOne({
    campaign_id: toObjectId(campaignId, "campaignId"),
    student_id: studentId,
  });
  if (!offer) throw httpError(404, "Mock offer not found");

  const normalized = String(action || "").toUpperCase();
  if (!["ACCEPTED", "REJECTED"].includes(normalized)) {
    throw httpError(400, "action must be ACCEPTED or REJECTED");
  }
  offer.status = normalized;
  offer.responded_at = new Date();
  if (typeof offer.save === "function") await offer.save();
  return offer;
}

// ==================== STUDENT DASHBOARD & ANALYTICS ====================

export async function getStudentMockCampaignDashboard(query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const filter = {
    is_deleted: { $ne: true },
    status: {
      $in: [
        MOCK_CAMPAIGN_STATUS.PUBLISHED,
        MOCK_CAMPAIGN_STATUS.REGISTRATION_OPEN,
        MOCK_CAMPAIGN_STATUS.REGISTRATION_CLOSED,
        MOCK_CAMPAIGN_STATUS.ONGOING,
        MOCK_CAMPAIGN_STATUS.COMPLETED,
      ],
    },
  };
  if (query.search) {
    filter.$or = [
      { campaign_title: { $regex: String(query.search).trim(), $options: "i" } },
      { mock_company_name: { $regex: String(query.search).trim(), $options: "i" } },
    ];
  }

  const [campaigns, registrations, progresses, offers] = await Promise.all([
    resolveQuery(tbl_mock_placement_campaign.find(filter)),
    isModelActive(tbl_mock_campaign_registration, "find")
      ? resolveQuery(tbl_mock_campaign_registration.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_mock_campaign_progress, "find")
      ? resolveQuery(tbl_mock_campaign_progress.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_mock_campaign_offer, "find")
      ? resolveQuery(tbl_mock_campaign_offer.find({ student_id: studentId }))
      : [],
  ]);

  const regMap = new Map(registrations.map((r) => [String(r.campaign_id), r]));
  const progMap = new Map(progresses.map((p) => [String(p.campaign_id), p]));
  const offerMap = new Map(offers.map((o) => [String(o.campaign_id), o]));

  const items = campaigns.map((c) => {
    const reg = regMap.get(String(c._id)) || null;
    const prog = progMap.get(String(c._id)) || null;
    const offer = offerMap.get(String(c._id)) || null;
    return {
      ...c,
      is_registered: Boolean(reg && reg.status !== MOCK_REGISTRATION_STATUS.CANCELLED),
      registration_status: reg?.status || null,
      current_stage_sequence: prog?.current_stage_sequence || null,
      overall_status: prog?.overall_status || null,
      mock_offer: offer,
    };
  });

  return {
    available: items,
    registered: items.filter((i) => i.is_registered),
    ongoing: items.filter((i) => i.status === MOCK_CAMPAIGN_STATUS.ONGOING),
    completed: items.filter((i) => i.status === MOCK_CAMPAIGN_STATUS.COMPLETED),
  };
}

export async function getStudentMockCampaignProgress(campaignId, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const cId = toObjectId(campaignId, "campaignId");

  const [progress, stages, evaluations, assignments, offer] = await Promise.all([
    isModelActive(tbl_mock_campaign_progress, "findOne")
      ? resolveQuery(tbl_mock_campaign_progress.findOne({ campaign_id: cId, student_id: studentId }))
      : null,
    isModelActive(tbl_mock_campaign_stage, "find")
      ? resolveQuery(tbl_mock_campaign_stage.find({ campaign_id: cId }))
      : [],
    isModelActive(tbl_mock_campaign_evaluation, "find")
      ? resolveQuery(tbl_mock_campaign_evaluation.find({ campaign_id: cId, student_id: studentId }))
      : [],
    isModelActive(tbl_mock_campaign_stage_assignment, "find")
      ? resolveQuery(tbl_mock_campaign_stage_assignment.find({ campaign_id: cId, student_id: studentId }))
      : [],
    isModelActive(tbl_mock_campaign_offer, "findOne")
      ? resolveQuery(tbl_mock_campaign_offer.findOne({ campaign_id: cId, student_id: studentId }))
      : null,
  ]);

  return {
    progress,
    stages: stages.sort((a, b) => a.stage_sequence - b.stage_sequence),
    evaluations,
    assignments,
    mock_offer: offer,
  };
}

export async function getMockCampaignAnalytics(campaignId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const campaign = await tbl_mock_placement_campaign.findById(toObjectId(campaignId, "campaignId"));
  assertCampaignOwnership(campaign, actor, instituteId);

  const [registrations, stages, evaluations, progresses, offers] = await Promise.all([
    isModelActive(tbl_mock_campaign_registration, "find")
      ? resolveQuery(tbl_mock_campaign_registration.find({ campaign_id: campaign._id }))
      : [],
    isModelActive(tbl_mock_campaign_stage, "find")
      ? resolveQuery(tbl_mock_campaign_stage.find({ campaign_id: campaign._id }))
      : [],
    isModelActive(tbl_mock_campaign_evaluation, "find")
      ? resolveQuery(tbl_mock_campaign_evaluation.find({ campaign_id: campaign._id }))
      : [],
    isModelActive(tbl_mock_campaign_progress, "find")
      ? resolveQuery(tbl_mock_campaign_progress.find({ campaign_id: campaign._id }))
      : [],
    isModelActive(tbl_mock_campaign_offer, "find")
      ? resolveQuery(tbl_mock_campaign_offer.find({ campaign_id: campaign._id }))
      : [],
  ]);

  const totalRegistered = registrations.filter(
    (r) => r.status !== MOCK_REGISTRATION_STATUS.CANCELLED,
  ).length;
  const selectedCount = progresses.filter((p) => p.overall_status === "MOCK_SELECTED").length;
  const rejectedCount = progresses.filter((p) => p.overall_status === "REJECTED").length;

  return {
    campaign_id: String(campaign._id),
    campaign_title: campaign.campaign_title,
    is_simulated: true,
    total_registered: totalRegistered,
    waitlisted_count: registrations.filter((r) => r.status === MOCK_REGISTRATION_STATUS.WAITLISTED).length,
    total_stages: stages.length,
    total_evaluations: evaluations.length,
    mock_selected_count: selectedCount,
    rejected_count: rejectedCount,
    mock_offers_issued: offers.length,
    selection_ratio_percentage:
      totalRegistered > 0 ? Number(((selectedCount / totalRegistered) * 100).toFixed(2)) : 0,
  };
}
