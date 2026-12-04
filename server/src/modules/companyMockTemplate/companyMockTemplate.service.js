import mongoose from "mongoose";
import tbl_company_mock_template, {
  COMPANY_MOCK_STATUS,
  QUESTION_SELECTION_MODE,
  tbl_company_mock_attempt_mapping,
  tbl_company_mock_question_rule,
  tbl_company_mock_section,
  tbl_company_mock_template_version,
} from "./companyMockTemplate.model.js";
import tbl_company from "../company/company.model.js";
import MockTest from "../preparation/mocktest/mocktest.model.js";
import Question from "../preparation/question/question.model.js";
import TestAttempt from "../preparation/mocktest/testattempt.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_practice_schedule from "../scheduledPractice/scheduledPractice.model.js";
import { createPracticeSchedule } from "../scheduledPractice/scheduledPractice.service.js";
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
  if (model[method].name !== method) return true; // stubbed in unit tests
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
    throw httpError(403, "Only Admin, TPO, or College users can manage company mock templates");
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
      throw httpError(403, "Cross-institute template access denied");
    }
    return toObjectId(tpoInst, "institute_id");
  }
  const collegeInst = actor.instituteId || actor.collegeId || actor.userId;
  if (!collegeInst) throw httpError(403, "College institute scope is not configured");
  return toObjectId(collegeInst, "institute_id");
}

function assertTemplateOwnership(template, actor, instituteId) {
  if (!template || template.is_deleted) throw httpError(404, "Company mock template not found");
  if (actor.role !== "Admin" && instituteId && template.institute_id) {
    if (String(template.institute_id) !== String(instituteId)) {
      throw httpError(403, "Cross-institute template access denied");
    }
  }
}

function sanitizeQuestionsForStudent(questions = [], shuffleOptions = false) {
  return questions.map((q) => {
    const obj = typeof q.toObject === "function" ? q.toObject() : { ...q };
    delete obj.correct_option_index;
    delete obj.explanation;
    if (Array.isArray(obj.options)) {
      const opts = obj.options.map((opt) => ({ _id: opt._id, text: opt.text }));
      if (shuffleOptions && opts.length > 1) {
        for (let i = opts.length - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1));
          [opts[i], opts[j]] = [opts[j], opts[i]];
        }
      }
      obj.options = opts;
    }
    return obj;
  });
}

function shuffleArray(arr = []) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ==================== TEMPLATE CRUD & VERSIONING ====================

export async function createCompanyMockTemplate(payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  if (!payload.template_name || !String(payload.template_name).trim()) {
    throw httpError(400, "template_name is required");
  }
  if (!payload.template_code || !String(payload.template_code).trim()) {
    throw httpError(400, "template_code is required");
  }
  if (!payload.company_id) {
    throw httpError(400, "company_id is required");
  }

  const companyId = toObjectId(payload.company_id, "company_id");
  const company = isModelActive(tbl_company, "findById")
    ? await resolveQuery(tbl_company.findById(companyId))
    : null;
  if (!company) throw httpError(404, "Selected company not found");

  const code = String(payload.template_code).trim().toUpperCase();
  if (isModelActive(tbl_company_mock_template, "findOne")) {
    const existing = await tbl_company_mock_template.findOne({
      institute_id: instituteId,
      template_code: code,
      is_deleted: { $ne: true },
    });
    if (existing) {
      throw httpError(409, `Template code "${code}" already exists`, "DUPLICATE_TEMPLATE_CODE");
    }
  }

  const totalQuestions = Number(payload.total_questions || 0);
  const totalMarks = Number(payload.total_marks || 0);
  const totalDuration = Number(payload.total_duration_minutes || 0);
  if (totalQuestions < 1 || totalMarks < 1 || totalDuration < 1) {
    throw httpError(400, "total_questions, total_marks, and total_duration_minutes must be >= 1");
  }

  const template = await tbl_company_mock_template.create({
    institute_id: instituteId,
    company_id: companyId,
    company_name: company.display_name || company.company_name || payload.company_name || "Company",
    company_logo: company.logo_url || payload.company_logo || "",
    template_name: String(payload.template_name).trim(),
    template_code: code,
    description: payload.description || "",
    instructions: payload.instructions || "",
    recruitment_category: payload.recruitment_category || "ONLINE_ASSESSMENT",
    job_role: payload.job_role || "",
    job_domain: payload.job_domain || "",
    difficulty_level: payload.difficulty_level || "mixed",
    total_questions: totalQuestions,
    total_marks: totalMarks,
    total_duration_minutes: totalDuration,
    passing_percentage: payload.passing_percentage ?? 40,
    negative_marking: Boolean(payload.negative_marking),
    negative_mark_value: Number(payload.negative_mark_value ?? 0.25),
    max_attempts: Number(payload.max_attempts || 3),
    shuffle_questions: payload.shuffle_questions !== undefined ? Boolean(payload.shuffle_questions) : true,
    shuffle_options: Boolean(payload.shuffle_options),
    show_results_immediately:
      payload.show_results_immediately !== undefined ? Boolean(payload.show_results_immediately) : true,
    associated_drive_ids: Array.isArray(payload.associated_drive_ids)
      ? payload.associated_drive_ids.map((id) => toObjectId(id, "drive_id"))
      : [],
    status: COMPANY_MOCK_STATUS.DRAFT,
    current_version: 1,
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  });

  if (isModelActive(tbl_company_mock_template_version, "create")) {
    await tbl_company_mock_template_version.create({
      template_id: template._id,
      version_number: 1,
      status: COMPANY_MOCK_STATUS.DRAFT,
      snapshot: typeof template.toObject === "function" ? template.toObject() : { ...template },
      created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    });
  }

  if (Array.isArray(payload.sections) && payload.sections.length > 0) {
    await configureTemplateSections(String(template._id), payload.sections, actor);
  }

  return template;
}

export async function updateCompanyMockTemplate(templateId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const template = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  assertTemplateOwnership(template, actor, instituteId);

  if (template.status === COMPANY_MOCK_STATUS.ARCHIVED) {
    throw httpError(400, "Archived template cannot be modified; duplicate it instead");
  }

  const mutableFields = [
    "template_name",
    "description",
    "instructions",
    "recruitment_category",
    "job_role",
    "job_domain",
    "difficulty_level",
    "total_questions",
    "total_marks",
    "total_duration_minutes",
    "passing_percentage",
    "negative_marking",
    "negative_mark_value",
    "max_attempts",
    "shuffle_questions",
    "shuffle_options",
    "show_results_immediately",
  ];

  // If template is already PUBLISHED, create a new version and archive previous version snapshot
  if (template.status === COMPANY_MOCK_STATUS.PUBLISHED) {
    const prevVersion = template.current_version || 1;
    if (isModelActive(tbl_company_mock_template_version, "findOne")) {
      const prevDoc = await tbl_company_mock_template_version.findOne({
        template_id: template._id,
        version_number: prevVersion,
      });
      if (prevDoc) {
        prevDoc.status = COMPANY_MOCK_STATUS.ARCHIVED;
        if (typeof prevDoc.save === "function") await prevDoc.save();
      }
    }
    template.current_version = prevVersion + 1;
    template.status = COMPANY_MOCK_STATUS.DRAFT;
  }

  for (const field of mutableFields) {
    if (payload[field] !== undefined) {
      template[field] = payload[field];
    }
  }
  if (typeof template.save === "function") await template.save();

  if (isModelActive(tbl_company_mock_template_version, "create")) {
    const existingVer = isModelActive(tbl_company_mock_template_version, "findOne")
      ? await tbl_company_mock_template_version.findOne({
          template_id: template._id,
          version_number: template.current_version,
        })
      : null;
    if (existingVer) {
      existingVer.snapshot =
        typeof template.toObject === "function" ? template.toObject() : { ...template };
      if (typeof existingVer.save === "function") await existingVer.save();
    } else {
      await tbl_company_mock_template_version.create({
        template_id: template._id,
        version_number: template.current_version,
        status: template.status,
        snapshot: typeof template.toObject === "function" ? template.toObject() : { ...template },
        created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
      });
    }
  }

  return template;
}

export async function configureTemplateSections(templateId, sections = [], actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const template = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  assertTemplateOwnership(template, actor, instituteId);

  if (!Array.isArray(sections) || sections.length === 0) {
    throw httpError(400, "At least one section is required");
  }

  let totalSectionQuestions = 0;
  let totalSectionMarks = 0;
  let totalSectionDuration = 0;

  const docs = sections.map((sec, idx) => {
    const qCount = Number(sec.question_count || 0);
    const marks = Number(sec.marks_per_question ?? 1);
    const neg = Number(sec.negative_marks ?? 0);
    const dur = Number(sec.section_duration_minutes ?? 10);
    if (qCount < 1) throw httpError(400, "Each section must have question_count >= 1");

    const dist = sec.difficulty_distribution || {};
    const distSum = Number(dist.easy || 0) + Number(dist.medium || 0) + Number(dist.hard || 0);
    if (distSum > qCount) {
      throw httpError(
        400,
        `Section "${sec.section_name}" difficulty distribution exceeds question_count`,
      );
    }

    totalSectionQuestions += qCount;
    totalSectionMarks += qCount * marks;
    totalSectionDuration += dur;

    return {
      template_id: template._id,
      version_number: template.current_version || 1,
      section_name: String(sec.section_name || `Section ${idx + 1}`).trim(),
      section_sequence: Number(sec.section_sequence || idx + 1),
      question_count: qCount,
      marks_per_question: marks,
      negative_marks: neg,
      section_duration_minutes: dur,
      is_mandatory: sec.is_mandatory !== undefined ? Boolean(sec.is_mandatory) : true,
      difficulty_distribution: {
        easy: Number(dist.easy || 0),
        medium: Number(dist.medium || 0),
        hard: Number(dist.hard || 0),
      },
    };
  });

  if (totalSectionQuestions !== template.total_questions) {
    throw httpError(
      400,
      `Sum of section questions (${totalSectionQuestions}) must match template total_questions (${template.total_questions})`,
    );
  }
  if (totalSectionMarks > template.total_marks) {
    throw httpError(
      400,
      `Sum of section marks (${totalSectionMarks}) cannot exceed template total_marks (${template.total_marks})`,
    );
  }
  if (totalSectionDuration > template.total_duration_minutes) {
    throw httpError(
      400,
      `Sum of section durations (${totalSectionDuration}m) cannot exceed template total_duration_minutes (${template.total_duration_minutes}m)`,
    );
  }

  if (isModelActive(tbl_company_mock_section, "deleteMany")) {
    await tbl_company_mock_section.deleteMany({
      template_id: template._id,
      version_number: template.current_version || 1,
    });
  }

  const created = [];
  for (const d of docs) {
    created.push(await tbl_company_mock_section.create(d));
  }
  return created;
}

export async function assignQuestionRules(templateId, rules = [], actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const template = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  assertTemplateOwnership(template, actor, instituteId);

  if (!Array.isArray(rules) || rules.length === 0) {
    throw httpError(400, "At least one question rule is required");
  }

  if (isModelActive(tbl_company_mock_question_rule, "deleteMany")) {
    await tbl_company_mock_question_rule.deleteMany({
      template_id: template._id,
      version_number: template.current_version || 1,
    });
  }

  const created = [];
  for (const r of rules) {
    const count = Number(r.question_count || 0);
    if (count < 1) throw httpError(400, "Rule question_count must be >= 1");
    created.push(
      await tbl_company_mock_question_rule.create({
        template_id: template._id,
        section_id: r.section_id ? toObjectId(r.section_id, "section_id") : null,
        version_number: template.current_version || 1,
        selection_mode: r.selection_mode || QUESTION_SELECTION_MODE.RANDOM,
        fixed_question_ids: Array.isArray(r.fixed_question_ids)
          ? r.fixed_question_ids.map((id) => toObjectId(id, "question_id"))
          : [],
        subject_ids: Array.isArray(r.subject_ids)
          ? r.subject_ids.map((id) => toObjectId(id, "subject_id"))
          : [],
        topics: Array.isArray(r.topics) ? r.topics : [],
        difficulties: Array.isArray(r.difficulties) ? r.difficulties : [],
        question_types: Array.isArray(r.question_types) ? r.question_types : [],
        question_count: count,
        avoid_duplicates: r.avoid_duplicates !== undefined ? Boolean(r.avoid_duplicates) : true,
      }),
    );
  }
  return created;
}

export async function generateMockExamFromTemplate(templateId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const template = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  assertTemplateOwnership(template, actor, instituteId);

  const version = template.current_version || 1;
  const rules = isModelActive(tbl_company_mock_question_rule, "find")
    ? await resolveQuery(
        tbl_company_mock_question_rule.find({
          template_id: template._id,
          version_number: version,
        }),
      )
    : [];

  const chosenIds = [];
  const seenIds = new Set();

  function addQuestions(list = [], limit = Infinity) {
    let added = 0;
    for (const q of list) {
      if (added >= limit) break;
      const idStr = String(q._id || q);
      if (seenIds.has(idStr)) continue;
      seenIds.add(idStr);
      chosenIds.push(q._id || q);
      added += 1;
    }
  }

  for (const rule of rules) {
    if (
      rule.selection_mode === QUESTION_SELECTION_MODE.FIXED &&
      Array.isArray(rule.fixed_question_ids) &&
      rule.fixed_question_ids.length > 0
    ) {
      const fixedQs = await resolveQuery(
        Question.find({ _id: { $in: rule.fixed_question_ids }, is_active: { $ne: false } }),
      );
      addQuestions(fixedQs, rule.question_count);
    } else {
      const qFilter = { is_active: { $ne: false } };
      if (Array.isArray(rule.subject_ids) && rule.subject_ids.length > 0) {
        qFilter.subject_id = { $in: rule.subject_ids };
      }
      if (Array.isArray(rule.difficulties) && rule.difficulties.length > 0) {
        qFilter.difficulty = { $in: rule.difficulties };
      }
      if (Array.isArray(rule.topics) && rule.topics.length > 0) {
        qFilter.$or = [
          { category: { $in: rule.topics } },
          { tags: { $in: rule.topics } },
        ];
      }
      const candidates = await resolveQuery(Question.find(qFilter));
      const ordered =
        rule.selection_mode === QUESTION_SELECTION_MODE.RANDOM ? shuffleArray(candidates) : candidates;
      addQuestions(ordered, rule.question_count);
    }
  }

  // Fallback fill from Question Bank (prefer company questions, then general)
  if (chosenIds.length < template.total_questions && isModelActive(Question, "find")) {
    const remaining = template.total_questions - chosenIds.length;
    const pool = await resolveQuery(Question.find({ is_active: { $ne: false } }));
    addQuestions(template.shuffle_questions ? shuffleArray(pool) : pool, remaining);
  }

  const finalQuestionIds = template.shuffle_questions ? shuffleArray(chosenIds) : chosenIds;
  const marksPerQuestion =
    finalQuestionIds.length > 0
      ? Number((template.total_marks / finalQuestionIds.length).toFixed(2))
      : 1;

  const mockTest = await MockTest.create({
    title: `${template.company_name} — ${template.template_name} (v${version})`,
    description: template.description || "",
    test_type: "company",
    company_name: template.company_name,
    questions: finalQuestionIds,
    total_questions: finalQuestionIds.length || template.total_questions,
    duration_minutes: template.total_duration_minutes,
    negative_marking: Boolean(template.negative_marking),
    negative_mark_value: Number(template.negative_mark_value || 0.25),
    marks_per_question: marksPerQuestion,
    passing_percentage: template.passing_percentage ?? 40,
    randomize_questions: Boolean(template.shuffle_questions),
    is_active: true,
  });

  template.generated_mock_test_id = mockTest._id;
  if (typeof template.save === "function") await template.save();

  return { template, mockTest, questionCount: finalQuestionIds.length };
}

export async function publishCompanyMockTemplate(templateId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const template = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  assertTemplateOwnership(template, actor, instituteId);

  if (!template.generated_mock_test_id) {
    await generateMockExamFromTemplate(String(template._id), actor);
  }

  template.status = COMPANY_MOCK_STATUS.PUBLISHED;
  template.published_at = new Date();
  if (typeof template.save === "function") await template.save();

  if (isModelActive(tbl_company_mock_template_version, "findOne")) {
    const verDoc = await tbl_company_mock_template_version.findOne({
      template_id: template._id,
      version_number: template.current_version || 1,
    });
    if (verDoc) {
      verDoc.status = COMPANY_MOCK_STATUS.PUBLISHED;
      verDoc.published_at = template.published_at;
      verDoc.generated_mock_test_id = template.generated_mock_test_id;
      verDoc.snapshot =
        typeof template.toObject === "function" ? template.toObject() : { ...template };
      if (typeof verDoc.save === "function") await verDoc.save();
    }
  }

  return template;
}

export async function archiveCompanyMockTemplate(templateId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const template = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  assertTemplateOwnership(template, actor, instituteId);

  template.status = COMPANY_MOCK_STATUS.ARCHIVED;
  template.archived_at = new Date();
  if (typeof template.save === "function") await template.save();
  return template;
}

export async function duplicateCompanyMockTemplate(templateId, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, {});
  const source = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  assertTemplateOwnership(source, actor, instituteId);

  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  const cloned = await tbl_company_mock_template.create({
    institute_id: source.institute_id,
    company_id: source.company_id,
    company_name: source.company_name,
    company_logo: source.company_logo,
    template_name: `${source.template_name} (Copy)`,
    template_code: `${source.template_code}_${suffix}`,
    description: source.description,
    instructions: source.instructions,
    recruitment_category: source.recruitment_category,
    job_role: source.job_role,
    job_domain: source.job_domain,
    difficulty_level: source.difficulty_level,
    total_questions: source.total_questions,
    total_marks: source.total_marks,
    total_duration_minutes: source.total_duration_minutes,
    passing_percentage: source.passing_percentage,
    negative_marking: source.negative_marking,
    negative_mark_value: source.negative_mark_value,
    max_attempts: source.max_attempts,
    shuffle_questions: source.shuffle_questions,
    shuffle_options: source.shuffle_options,
    show_results_immediately: source.show_results_immediately,
    status: COMPANY_MOCK_STATUS.DRAFT,
    current_version: 1,
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  });

  return cloned;
}

export async function listCompanyMockTemplates(query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const filter = { is_deleted: { $ne: true } };
  if (instituteId) filter.institute_id = instituteId;
  if (query.company_id) filter.company_id = toObjectId(query.company_id, "company_id");
  if (query.status) filter.status = query.status;
  if (query.difficulty_level) filter.difficulty_level = query.difficulty_level;
  if (query.search) {
    filter.$or = [
      { template_name: { $regex: String(query.search).trim(), $options: "i" } },
      { template_code: { $regex: String(query.search).trim(), $options: "i" } },
      { company_name: { $regex: String(query.search).trim(), $options: "i" } },
    ];
  }
  const templates = await resolveQuery(tbl_company_mock_template.find(filter));
  return { templates };
}

export async function getCompanyMockTemplateDetails(templateId, actor = {}) {
  const template = await resolveQuery(
    tbl_company_mock_template.findById(toObjectId(templateId, "templateId")),
  );
  if (!template || template.is_deleted) throw httpError(404, "Company mock template not found");

  if (actor.role === "Student" && template.status !== COMPANY_MOCK_STATUS.PUBLISHED) {
    throw httpError(403, "Unpublished template is not accessible to students");
  }

  const [sections, rules, versions] = await Promise.all([
    isModelActive(tbl_company_mock_section, "find")
      ? resolveQuery(
          tbl_company_mock_section.find({
            template_id: template._id,
            version_number: template.current_version || 1,
          }),
        )
      : [],
    actor.role !== "Student" && isModelActive(tbl_company_mock_question_rule, "find")
      ? resolveQuery(
          tbl_company_mock_question_rule.find({
            template_id: template._id,
            version_number: template.current_version || 1,
          }),
        )
      : [],
    actor.role !== "Student" && isModelActive(tbl_company_mock_template_version, "find")
      ? resolveQuery(tbl_company_mock_template_version.find({ template_id: template._id }))
      : [],
  ]);

  return { template, sections, rules, versions };
}

// ==================== STUDENT DASHBOARD & ATTEMPT MANAGEMENT ====================

export async function getStudentCompanyMockDashboard(query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const filter = {
    is_deleted: { $ne: true },
    status: COMPANY_MOCK_STATUS.PUBLISHED,
  };
  if (query.company_id) filter.company_id = toObjectId(query.company_id, "company_id");
  if (query.difficulty_level) filter.difficulty_level = query.difficulty_level;
  if (query.recruitment_category) filter.recruitment_category = query.recruitment_category;
  if (query.job_role) filter.job_role = { $regex: String(query.job_role).trim(), $options: "i" };
  if (query.search) {
    filter.$or = [
      { template_name: { $regex: String(query.search).trim(), $options: "i" } },
      { company_name: { $regex: String(query.search).trim(), $options: "i" } },
      { job_role: { $regex: String(query.search).trim(), $options: "i" } },
    ];
  }

  const [templates, mappings, attempts, schedules] = await Promise.all([
    resolveQuery(tbl_company_mock_template.find(filter)),
    isModelActive(tbl_company_mock_attempt_mapping, "find")
      ? resolveQuery(tbl_company_mock_attempt_mapping.find({ student_id: studentId }))
      : [],
    isModelActive(TestAttempt, "find")
      ? resolveQuery(TestAttempt.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_practice_schedule, "find")
      ? resolveQuery(
          tbl_practice_schedule.find({
            is_deleted: { $ne: true },
            status: "PUBLISHED",
          }),
        )
      : [],
  ]);

  const attemptById = new Map(attempts.map((a) => [String(a._id), a]));
  const companiesMap = new Map();

  const enriched = templates.map((tpl) => {
    const tplMappings = mappings.filter((m) => String(m.template_id) === String(tpl._id));
    const tplAttempts = tplMappings
      .map((m) => attemptById.get(String(m.attempt_id)))
      .filter(Boolean);
    const completed = tplAttempts.filter((a) => a.status === "completed");
    const inProgress = tplAttempts.find((a) => a.status === "in_progress") || null;
    const bestScore =
      completed.length > 0 ? Math.max(...completed.map((a) => Number(a.score || 0))) : null;
    const lastAttemptAt =
      tplAttempts.length > 0
        ? tplAttempts
            .map((a) => new Date(a.completed_at || a.started_at || 0).getTime())
            .sort((a, b) => b - a)[0]
        : null;

    if (!companiesMap.has(String(tpl.company_id))) {
      companiesMap.set(String(tpl.company_id), {
        company_id: String(tpl.company_id),
        company_name: tpl.company_name,
        company_logo: tpl.company_logo || "",
        template_count: 0,
      });
    }
    companiesMap.get(String(tpl.company_id)).template_count += 1;

    return {
      ...tpl,
      attempts_used: completed.length,
      max_attempts: tpl.max_attempts || 3,
      best_score: bestScore,
      last_attempt_at: lastAttemptAt ? new Date(lastAttemptAt) : null,
      has_in_progress: Boolean(inProgress),
      in_progress_attempt_id: inProgress ? String(inProgress._id) : null,
    };
  });

  const mockIdsSet = new Set(
    templates.map((t) => (t.generated_mock_test_id ? String(t.generated_mock_test_id) : null)).filter(Boolean),
  );
  const upcomingScheduled = schedules.filter(
    (s) => s.mock_test_id && mockIdsSet.has(String(s.mock_test_id)),
  );

  return {
    companies: Array.from(companiesMap.values()),
    templates: enriched,
    recommended: enriched.filter((t) => t.attempts_used === 0),
    in_progress: enriched.filter((t) => t.has_in_progress),
    completed: enriched.filter((t) => t.attempts_used > 0),
    recently_attempted: enriched
      .filter((t) => t.last_attempt_at)
      .sort((a, b) => new Date(b.last_attempt_at) - new Date(a.last_attempt_at)),
    upcoming_scheduled: upcomingScheduled,
  };
}

export async function startCompanyMockAttempt(templateId, actor = {}, now = new Date()) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const template = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  if (!template || template.is_deleted) throw httpError(404, "Company mock template not found");

  if (template.status !== COMPANY_MOCK_STATUS.PUBLISHED) {
    throw httpError(403, "This company mock template is not published yet");
  }
  if (!template.generated_mock_test_id) {
    throw httpError(400, "Mock exam has not been generated for this template yet");
  }

  const mockTest = await MockTest.findById(template.generated_mock_test_id);
  if (!mockTest) throw httpError(404, "Linked mock test not found");

  // Resume existing in-progress attempt if present (preserving original frozen config)
  const existingInProgress = isModelActive(TestAttempt, "findOne")
    ? await TestAttempt.findOne({
        student_id: studentId,
        mock_test_id: mockTest._id,
        status: "in_progress",
      })
    : null;

  if (existingInProgress) {
    const qIds = existingInProgress.answers.map((a) => a.question_id);
    const qs = await resolveQuery(Question.find({ _id: { $in: qIds } }));
    const mapping = isModelActive(tbl_company_mock_attempt_mapping, "findOne")
      ? await tbl_company_mock_attempt_mapping.findOne({ attempt_id: existingInProgress._id })
      : null;
    const duration =
      mapping?.frozen_config?.total_duration_minutes || template.total_duration_minutes;
    const elapsedMs = now.getTime() - new Date(existingInProgress.started_at || now).getTime();
    return {
      attempt: existingInProgress,
      questions: sanitizeQuestionsForStudent(qs, template.shuffle_options),
      resumed: true,
      remaining_seconds: Math.max(0, Math.ceil((duration * 60 * 1000 - elapsedMs) / 1000)),
      version_number: mapping?.version_number || template.current_version || 1,
    };
  }

  const previousMappings = isModelActive(tbl_company_mock_attempt_mapping, "find")
    ? await resolveQuery(
        tbl_company_mock_attempt_mapping.find({
          student_id: studentId,
          template_id: template._id,
        }),
      )
    : [];
  const completedCount = previousMappings.length;
  if (completedCount >= (template.max_attempts || 3)) {
    throw httpError(403, "Maximum attempt limit reached for this company mock template", "MAX_ATTEMPTS_REACHED");
  }

  const questions =
    mockTest.questions && mockTest.questions.length > 0
      ? await resolveQuery(Question.find({ _id: { $in: mockTest.questions } }))
      : [];

  const attempt = await TestAttempt.create({
    student_id: studentId,
    test_type: "mock_test",
    mock_test_id: mockTest._id,
    subject_id: mockTest.subject_id || null,
    total_questions: questions.length || template.total_questions,
    max_score: template.total_marks,
    answers: questions.map((q) => ({ question_id: q._id, selected_option: -1 })),
  });

  // Snapshot frozen_config so future template edits/versions never mutate this attempt
  const sections = isModelActive(tbl_company_mock_section, "find")
    ? await resolveQuery(
        tbl_company_mock_section.find({
          template_id: template._id,
          version_number: template.current_version || 1,
        }),
      )
    : [];

  await tbl_company_mock_attempt_mapping.create({
    template_id: template._id,
    version_number: template.current_version || 1,
    company_id: template.company_id,
    student_id: studentId,
    mock_test_id: mockTest._id,
    attempt_id: attempt._id,
    frozen_config: {
      template_name: template.template_name,
      total_questions: template.total_questions,
      total_marks: template.total_marks,
      total_duration_minutes: template.total_duration_minutes,
      passing_percentage: template.passing_percentage,
      negative_marking: template.negative_marking,
      negative_mark_value: template.negative_mark_value,
      show_results_immediately: template.show_results_immediately,
      sections,
    },
  });

  return {
    attempt,
    questions: sanitizeQuestionsForStudent(questions, template.shuffle_options),
    resumed: false,
    remaining_seconds: (template.total_duration_minutes || 30) * 60,
    version_number: template.current_version || 1,
  };
}

export async function submitCompanyMockAttempt(attemptId, submittedAnswers = [], actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const attempt = await TestAttempt.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw httpError(404, "Attempt not found");
  if (String(attempt.student_id) !== String(studentId)) {
    throw httpError(403, "Cannot submit another student's attempt");
  }
  if (attempt.status === "completed") {
    throw httpError(409, "Attempt has already been submitted");
  }

  const mapping = isModelActive(tbl_company_mock_attempt_mapping, "findOne")
    ? await tbl_company_mock_attempt_mapping.findOne({ attempt_id: attempt._id })
    : null;
  const frozen = mapping?.frozen_config || {};
  const qIds = attempt.answers.map((a) => a.question_id);
  const questions = await resolveQuery(Question.find({ _id: { $in: qIds } }));
  const qMap = new Map(questions.map((q) => [String(q._id), q]));
  const ansMap = new Map(
    (submittedAnswers || []).map((a) => [String(a.question_id), Number(a.selected_option)]),
  );

  const marksPerQ =
    qIds.length > 0 && frozen.total_marks
      ? Number(frozen.total_marks) / qIds.length
      : 1;
  const negEnabled = Boolean(frozen.negative_marking);
  const negVal = Number(frozen.negative_mark_value || 0);

  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  let score = 0;

  attempt.answers = attempt.answers.map((ans) => {
    const qIdStr = String(ans.question_id);
    const selected = ansMap.has(qIdStr) ? ansMap.get(qIdStr) : ans.selected_option;
    const q = qMap.get(qIdStr);
    const isSkipped = selected === undefined || selected === null || selected < 0;
    const isCorrect = !isSkipped && q && Number(q.correct_option_index) === Number(selected);

    if (isSkipped) skippedCount += 1;
    else if (isCorrect) {
      correctCount += 1;
      score += marksPerQ;
    } else {
      wrongCount += 1;
      if (negEnabled) score -= negVal;
    }

    return {
      question_id: ans.question_id,
      selected_option: isSkipped ? -1 : selected,
      is_correct: Boolean(isCorrect),
      is_skipped: Boolean(isSkipped),
      time_spent_seconds: ans.time_spent_seconds || 0,
    };
  });

  const maxScore = Number(frozen.total_marks || qIds.length * marksPerQ || 1);
  const percentage = Number(Math.max(0, (score / maxScore) * 100).toFixed(2));
  const passingPct = Number(frozen.passing_percentage ?? 40);

  attempt.correct_answers = correctCount;
  attempt.wrong_answers = wrongCount;
  attempt.skipped_questions = skippedCount;
  attempt.score = Number(score.toFixed(2));
  attempt.max_score = maxScore;
  attempt.percentage = percentage;
  attempt.passed = percentage >= passingPct;
  attempt.status = "completed";
  attempt.completed_at = new Date();
  if (typeof attempt.save === "function") await attempt.save();

  return {
    attempt,
    version_number: mapping?.version_number || 1,
    results_visible: frozen.show_results_immediately !== false,
  };
}

// ==================== ANALYTICS & SCHEDULED MOCK INTEGRATION ====================

export async function getStudentCompanyAnalytics(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const mappings = isModelActive(tbl_company_mock_attempt_mapping, "find")
    ? await resolveQuery(tbl_company_mock_attempt_mapping.find({ student_id: studentId }))
    : [];
  const attempts = isModelActive(TestAttempt, "find")
    ? await resolveQuery(TestAttempt.find({ student_id: studentId, status: "completed" }))
    : [];
  const attemptMap = new Map(attempts.map((a) => [String(a._id), a]));

  const byCompany = new Map();
  for (const m of mappings) {
    const att = attemptMap.get(String(m.attempt_id));
    if (!att) continue;
    const cId = String(m.company_id);
    if (!byCompany.has(cId)) {
      byCompany.set(cId, { company_id: cId, attempts: 0, scores: [], percentages: [] });
    }
    const entry = byCompany.get(cId);
    entry.attempts += 1;
    entry.scores.push(Number(att.score || 0));
    entry.percentages.push(Number(att.percentage || 0));
  }

  const company_summary = Array.from(byCompany.values()).map((c) => ({
    company_id: c.company_id,
    attempts: c.attempts,
    best_score: Math.max(...c.scores),
    average_score: Number((c.scores.reduce((s, v) => s + v, 0) / c.scores.length).toFixed(2)),
    average_percentage: Number(
      (c.percentages.reduce((s, v) => s + v, 0) / c.percentages.length).toFixed(2),
    ),
  }));

  return { total_attempts: mappings.length, company_summary };
}

export async function getAdminCompanyAnalytics(query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const tplFilter = { is_deleted: { $ne: true } };
  if (instituteId) tplFilter.institute_id = instituteId;
  if (query.company_id) tplFilter.company_id = toObjectId(query.company_id, "company_id");

  const templates = await resolveQuery(tbl_company_mock_template.find(tplFilter));
  const templateIds = templates.map((t) => t._id);

  const mappings =
    templateIds.length > 0 && isModelActive(tbl_company_mock_attempt_mapping, "find")
      ? await resolveQuery(
          tbl_company_mock_attempt_mapping.find({ template_id: { $in: templateIds } }),
        )
      : [];
  const attemptIds = mappings.map((m) => m.attempt_id);
  const attempts =
    attemptIds.length > 0 && isModelActive(TestAttempt, "find")
      ? await resolveQuery(TestAttempt.find({ _id: { $in: attemptIds }, status: "completed" }))
      : [];
  const attemptMap = new Map(attempts.map((a) => [String(a._id), a]));

  const template_analytics = templates.map((t) => {
    const tMaps = mappings.filter((m) => String(m.template_id) === String(t._id));
    const tAttempts = tMaps.map((m) => attemptMap.get(String(m.attempt_id))).filter(Boolean);
    const scores = tAttempts.map((a) => Number(a.score || 0));
    return {
      template_id: String(t._id),
      template_name: t.template_name,
      company_name: t.company_name,
      total_attempts: tAttempts.length,
      average_score:
        scores.length > 0
          ? Number((scores.reduce((s, v) => s + v, 0) / scores.length).toFixed(2))
          : null,
    };
  });

  return {
    total_templates: templates.length,
    total_attempts: attempts.length,
    template_analytics: template_analytics.sort((a, b) => b.total_attempts - a.total_attempts),
  };
}

export async function scheduleCompanyMockTest(templateId, payload = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, payload);
  const template = await tbl_company_mock_template.findById(toObjectId(templateId, "templateId"));
  assertTemplateOwnership(template, actor, instituteId);

  if (!template.generated_mock_test_id) {
    await generateMockExamFromTemplate(String(template._id), actor);
  }

  return createPracticeSchedule(
    {
      ...payload,
      title: payload.title || `${template.company_name} — ${template.template_name}`,
      mock_test_id: String(template.generated_mock_test_id),
      duration_minutes: payload.duration_minutes || template.total_duration_minutes,
      max_attempts: payload.max_attempts || template.max_attempts,
    },
    actor,
  );
}
