import mongoose from "mongoose";
import {
  ATTEMPT_POLICIES,
  COMPATIBLE_CALCULATION_METHODS,
  COMPONENT_CALCULATION_METHODS,
  COMPONENT_DATA_SOURCES,
  COMPONENT_NORMALIZATION_METHODS,
  DEFAULT_SCORE_COMPONENTS,
  READINESS_CATEGORY_KEYS,
  tbl_score_component,
  tbl_score_component_history,
} from "./readiness.model.js";
import tbl_student from "../student/student.model.js";
import tbl_paper from "../exam/paper.model.js";
import tbl_prep_testattempt from "../preparation/mocktest/testattempt.model.js";
import { tbl_coding_practice_submission } from "../codingProblem/codingProblem.model.js";
import tbl_interview_feedback from "../interview/interviewFeedback.model.js";
import {
  tbl_training_attendance,
  tbl_training_progress,
} from "../training/training.model.js";
import { computeAttendanceMetrics } from "../training/training.service.js";
import { tbl_assignment_submission } from "../assignment/assignment.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const VIEWER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);
const ADMIN_COORDINATOR_ROLES = new Set(["Admin", "College"]);

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "find") {
  if (!model || typeof model[method] !== "function") return false;
  if (model[method].name !== method) return true;
  return mongoose.connection.readyState === 1;
}

async function resolveQuery(q) {
  if (!q) return q;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

function assertComponentManager(actor = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const tpoExplicit =
    actor.role === "TPO" &&
    Array.isArray(actor.permissions) &&
    actor.permissions.includes("MANAGE_READINESS_COMPONENTS");
  if (!ADMIN_COORDINATOR_ROLES.has(actor.role) && !tpoExplicit) {
    throw httpError(403, "Only Administrator or Academic & Training Coordinator can manage score components");
  }
}

function resolveInstituteId(actor = {}, payload = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  const inst = payload.institute_id || payload.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && actor.role !== "Student" && !inst) {
    throw httpError(403, "Institute scope is not configured");
  }
  if (
    actor.role !== "Admin" &&
    actor.instituteId &&
    payload.institute_id &&
    String(payload.institute_id) !== String(actor.instituteId)
  ) {
    throw httpError(403, "Cross-institute component access denied");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function writeAuditSafe({ actor, action, targetId, details = {} }) {
  if (!isModelActive(tbl_audit_log, "create")) return;
  try {
    await tbl_audit_log.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "SYSTEM",
      action,
      entity_type: "SCORE_COMPONENT",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

function validateComponentFields(payload = {}, isUpdate = false) {
  if (!isUpdate || payload.name !== undefined) {
    if (!payload.name || !String(payload.name).trim()) {
      throw httpError(400, "Component name is required");
    }
  }
  if (!isUpdate || payload.code !== undefined) {
    const code = String(payload.code || "").trim().toUpperCase();
    if (!code || !/^[A-Z0-9_]{2,50}$/.test(code)) {
      throw httpError(400, "Component code must be 2-50 uppercase alphanumeric/underscore characters");
    }
  }
  if (!isUpdate || payload.category_key !== undefined) {
    if (!READINESS_CATEGORY_KEYS.includes(payload.category_key)) {
      throw httpError(400, `Invalid parent category_key: ${payload.category_key}`);
    }
  }
  if (!isUpdate || payload.data_source !== undefined) {
    if (!COMPONENT_DATA_SOURCES.includes(payload.data_source)) {
      throw httpError(400, `Invalid data_source: ${payload.data_source}`);
    }
  }
  if (!isUpdate || payload.calculation_method !== undefined) {
    if (!COMPONENT_CALCULATION_METHODS.includes(payload.calculation_method)) {
      throw httpError(400, `Invalid calculation_method: ${payload.calculation_method}`);
    }
  }
  if (payload.data_source && payload.calculation_method) {
    const allowed = COMPATIBLE_CALCULATION_METHODS[payload.data_source] || [];
    if (!allowed.includes(payload.calculation_method)) {
      throw httpError(
        400,
        `Calculation method ${payload.calculation_method} is not compatible with data source ${payload.data_source}`,
      );
    }
  }
  if (payload.normalization_method !== undefined && !COMPONENT_NORMALIZATION_METHODS.includes(payload.normalization_method)) {
    throw httpError(400, `Invalid normalization_method: ${payload.normalization_method}`);
  }
  if (payload.attempt_selection_rule !== undefined && !ATTEMPT_POLICIES.includes(payload.attempt_selection_rule)) {
    throw httpError(400, `Invalid attempt_selection_rule: ${payload.attempt_selection_rule}`);
  }
  if (payload.weight !== undefined) {
    const w = Number(payload.weight);
    if (!Number.isFinite(w) || w < 0 || w > 100) {
      throw httpError(400, "Component weight must be between 0 and 100");
    }
  }
  const minS = payload.min_score !== undefined ? Number(payload.min_score) : 0;
  const maxS = payload.max_score !== undefined ? Number(payload.max_score) : 100;
  if (!Number.isFinite(minS) || !Number.isFinite(maxS) || minS < 0 || maxS > 100 || minS >= maxS) {
    throw httpError(400, "Score bounds must satisfy 0 <= min_score < max_score <= 100");
  }
  if (payload.min_required_attempts !== undefined && Number(payload.min_required_attempts) < 1) {
    throw httpError(400, "min_required_attempts must be at least 1");
  }
}

export async function getActiveScoreComponents(instituteId = null) {
  if (isModelActive(tbl_score_component, "find")) {
    const instComps = instituteId
      ? await resolveQuery(
          tbl_score_component
            .find({ institute_id: instituteId, is_deleted: false })
            .sort({ category_key: 1, display_order: 1, createdAt: 1 }),
        )
      : [];
    if (instComps && instComps.length > 0) return instComps;

    const globalComps = await resolveQuery(
      tbl_score_component
        .find({ institute_id: null, is_deleted: false })
        .sort({ category_key: 1, display_order: 1, createdAt: 1 }),
    );
    if (globalComps && globalComps.length > 0) return globalComps;
  }

  return DEFAULT_SCORE_COMPONENTS.map((c, idx) => ({
    ...c,
    _id: `default_${c.code}`,
    institute_id: instituteId || null,
    config_version: 1,
    is_default: true,
    display_order: c.display_order ?? idx + 1,
    updatedAt: new Date(),
  }));
}

export async function listScoreComponents(query = {}, actor = {}) {
  if (!VIEWER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized score component access");
  }
  const instituteId = resolveInstituteId(actor, query);
  let items = await getActiveScoreComponents(instituteId);

  if (query.category_key) {
    items = items.filter((c) => c.category_key === query.category_key);
  }
  if (query.data_source) {
    items = items.filter((c) => c.data_source === query.data_source);
  }
  if (query.is_enabled !== undefined && query.is_enabled !== "") {
    const flag = query.is_enabled === true || query.is_enabled === "true";
    items = items.filter((c) => Boolean(c.is_enabled) === flag);
  }
  if (query.search) {
    const q = String(query.search).toLowerCase();
    items = items.filter(
      (c) =>
        String(c.name || "").toLowerCase().includes(q) ||
        String(c.code || "").toLowerCase().includes(q),
    );
  }

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 50)));
  const total = items.length;
  const paged = items.slice((page - 1) * limit, page * limit);

  return {
    components: paged,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    compatible_methods: COMPATIBLE_CALCULATION_METHODS,
    data_sources: COMPONENT_DATA_SOURCES,
    calculation_methods: COMPONENT_CALCULATION_METHODS,
    normalization_methods: COMPONENT_NORMALIZATION_METHODS,
  };
}

export async function getScoreComponentDetails(componentId, actor = {}) {
  if (!VIEWER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized score component access");
  }
  const instituteId = resolveInstituteId(actor, {});
  let component = null;
  if (isModelActive(tbl_score_component, "findById") && mongoose.Types.ObjectId.isValid(componentId)) {
    component = await resolveQuery(tbl_score_component.findById(componentId));
  }
  if (!component || component.is_deleted) {
    throw httpError(404, "Score component not found");
  }
  if (actor.role !== "Admin" && instituteId && component.institute_id && String(component.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute component access denied");
  }

  const history = isModelActive(tbl_score_component_history, "find")
    ? await resolveQuery(
        tbl_score_component_history
          .find({ component_id: component._id })
          .sort({ config_version: -1, changed_at: -1 }),
      )
    : [];

  return {
    component,
    history: history || [],
    compatible_methods: COMPATIBLE_CALCULATION_METHODS[component.data_source] || [],
  };
}

export async function createScoreComponent(payload = {}, actor = {}) {
  assertComponentManager(actor);
  const instituteId = resolveInstituteId(actor, payload);
  validateComponentFields(payload, false);

  const normalizedCode = String(payload.code).trim().toUpperCase();
  if (isModelActive(tbl_score_component, "findOne")) {
    const dup = await resolveQuery(
      tbl_score_component.findOne({ institute_id: instituteId, code: normalizedCode, is_deleted: false }),
    );
    if (dup) {
      throw httpError(409, `Score component code "${normalizedCode}" already exists in this institute`);
    }
  }

  const doc = {
    institute_id: instituteId,
    name: String(payload.name).trim(),
    code: normalizedCode,
    description: String(payload.description || "").trim(),
    category_key: payload.category_key,
    data_source: payload.data_source,
    source_reference: payload.source_reference || {},
    weight: Number(payload.weight ?? 0),
    min_score: Number(payload.min_score ?? 0),
    max_score: Number(payload.max_score ?? 100),
    calculation_method: payload.calculation_method,
    normalization_method: payload.normalization_method || "PERCENTAGE",
    min_required_attempts: Number(payload.min_required_attempts ?? 1),
    attempt_selection_rule: payload.attempt_selection_rule || "AVERAGE",
    is_enabled: payload.is_enabled !== false,
    is_mandatory: Boolean(payload.is_mandatory),
    display_order: Number(payload.display_order ?? 0),
    effective_date: payload.effective_date ? new Date(payload.effective_date) : new Date(),
    config_version: 1,
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    updated_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  };

  const created = isModelActive(tbl_score_component, "create")
    ? await tbl_score_component.create(doc)
    : { _id: new mongoose.Types.ObjectId(), ...doc };

  if (isModelActive(tbl_score_component_history, "create")) {
    await tbl_score_component_history.create({
      component_id: created._id,
      institute_id: instituteId,
      component_code: normalizedCode,
      category_key: created.category_key,
      config_version: 1,
      action: "CREATED",
      previous_state: null,
      new_state: doc,
      changed_by: doc.created_by,
      reason: payload.reason || "Component created",
    });
  }

  await writeAuditSafe({
    actor,
    action: "SCORE_COMPONENT_CREATED",
    targetId: created._id,
    details: { code: normalizedCode, category_key: created.category_key, weight: created.weight },
  });

  return created;
}

export async function updateScoreComponent(componentId, payload = {}, actor = {}) {
  assertComponentManager(actor);
  const instituteId = resolveInstituteId(actor, payload);

  const existing = isModelActive(tbl_score_component, "findById")
    ? await tbl_score_component.findById(toObjectId(componentId, "componentId"))
    : null;
  if (!existing || existing.is_deleted) throw httpError(404, "Score component not found");
  if (actor.role !== "Admin" && instituteId && existing.institute_id && String(existing.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute component access denied");
  }

  const merged = {
    name: payload.name ?? existing.name,
    code: payload.code ?? existing.code,
    category_key: payload.category_key ?? existing.category_key,
    data_source: payload.data_source ?? existing.data_source,
    calculation_method: payload.calculation_method ?? existing.calculation_method,
    normalization_method: payload.normalization_method ?? existing.normalization_method,
    attempt_selection_rule: payload.attempt_selection_rule ?? existing.attempt_selection_rule,
    weight: payload.weight ?? existing.weight,
    min_score: payload.min_score ?? existing.min_score,
    max_score: payload.max_score ?? existing.max_score,
    min_required_attempts: payload.min_required_attempts ?? existing.min_required_attempts,
  };
  validateComponentFields(merged, true);

  const nextCode = String(merged.code).trim().toUpperCase();
  if (nextCode !== existing.code && isModelActive(tbl_score_component, "findOne")) {
    const dup = await resolveQuery(
      tbl_score_component.findOne({
        institute_id: existing.institute_id,
        code: nextCode,
        is_deleted: false,
        _id: { $ne: existing._id },
      }),
    );
    if (dup) throw httpError(409, `Score component code "${nextCode}" already exists`);
  }

  const prevSnapshot = typeof existing.toObject === "function" ? existing.toObject() : { ...existing };
  const nextVersion = Number(existing.config_version || 1) + 1;

  existing.name = String(merged.name).trim();
  existing.code = nextCode;
  if (payload.description !== undefined) existing.description = String(payload.description).trim();
  existing.category_key = merged.category_key;
  existing.data_source = merged.data_source;
  if (payload.source_reference !== undefined) existing.source_reference = payload.source_reference;
  existing.weight = Number(merged.weight);
  existing.min_score = Number(merged.min_score);
  existing.max_score = Number(merged.max_score);
  existing.calculation_method = merged.calculation_method;
  existing.normalization_method = merged.normalization_method;
  existing.min_required_attempts = Number(merged.min_required_attempts);
  existing.attempt_selection_rule = merged.attempt_selection_rule;
  if (payload.is_mandatory !== undefined) existing.is_mandatory = Boolean(payload.is_mandatory);
  if (payload.display_order !== undefined) existing.display_order = Number(payload.display_order);
  if (payload.effective_date) existing.effective_date = new Date(payload.effective_date);
  existing.config_version = nextVersion;
  existing.updated_by = actor.userId ? toObjectId(actor.userId, "userId") : null;

  if (typeof existing.save === "function") await existing.save();

  if (isModelActive(tbl_score_component_history, "create")) {
    await tbl_score_component_history.create({
      component_id: existing._id,
      institute_id: existing.institute_id || null,
      component_code: existing.code,
      category_key: existing.category_key,
      config_version: nextVersion,
      action: "UPDATED",
      previous_state: prevSnapshot,
      new_state: typeof existing.toObject === "function" ? existing.toObject() : { ...existing },
      changed_by: existing.updated_by,
      reason: payload.reason || "Component updated",
    });
  }

  await writeAuditSafe({
    actor,
    action: "SCORE_COMPONENT_UPDATED",
    targetId: existing._id,
    details: { code: existing.code, config_version: nextVersion },
  });

  return existing;
}

export async function toggleScoreComponentStatus(componentId, isEnabled, actor = {}, options = {}) {
  assertComponentManager(actor);
  const instituteId = resolveInstituteId(actor, options);
  const existing = isModelActive(tbl_score_component, "findById")
    ? await tbl_score_component.findById(toObjectId(componentId, "componentId"))
    : null;
  if (!existing || existing.is_deleted) throw httpError(404, "Score component not found");
  if (actor.role !== "Admin" && instituteId && existing.institute_id && String(existing.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute component access denied");
  }

  const nextEnabled = Boolean(isEnabled);
  if (!nextEnabled && existing.is_mandatory && !options.force) {
    throw httpError(400, `Cannot deactivate mandatory component "${existing.name}" without replacement or override`);
  }
  if (!nextEnabled && isModelActive(tbl_score_component, "find") && !options.allow_empty) {
    const siblings = await resolveQuery(
      tbl_score_component.find({
        institute_id: existing.institute_id,
        category_key: existing.category_key,
        is_deleted: false,
        is_enabled: true,
        _id: { $ne: existing._id },
      }),
    );
    if ((siblings || []).length === 0) {
      throw httpError(
        400,
        `Cannot deactivate the only active component in category ${existing.category_key}`,
      );
    }
  }

  const prevEnabled = existing.is_enabled;
  const nextVersion = Number(existing.config_version || 1) + 1;
  existing.is_enabled = nextEnabled;
  existing.config_version = nextVersion;
  existing.updated_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  if (typeof existing.save === "function") await existing.save();

  if (isModelActive(tbl_score_component_history, "create")) {
    await tbl_score_component_history.create({
      component_id: existing._id,
      institute_id: existing.institute_id || null,
      component_code: existing.code,
      category_key: existing.category_key,
      config_version: nextVersion,
      action: nextEnabled ? "ACTIVATED" : "DEACTIVATED",
      previous_state: { is_enabled: prevEnabled },
      new_state: { is_enabled: nextEnabled },
      changed_by: existing.updated_by,
      reason: options.reason || (nextEnabled ? "Activated" : "Deactivated"),
    });
  }

  return existing;
}

export async function updateCategoryComponentWeights(categoryKey, weights = [], actor = {}, options = {}) {
  assertComponentManager(actor);
  if (!READINESS_CATEGORY_KEYS.includes(categoryKey)) {
    throw httpError(400, `Invalid category_key: ${categoryKey}`);
  }
  const instituteId = resolveInstituteId(actor, options);
  if (!Array.isArray(weights) || weights.length === 0) {
    throw httpError(400, "Component weights array is required");
  }

  for (const w of weights) {
    const val = Number(w.weight);
    if (!Number.isFinite(val) || val < 0 || val > 100) {
      throw httpError(400, `Invalid weight ${w.weight} for component ${w.code || w.component_id}`);
    }
  }

  const activeWeights = weights.filter((w) => w.is_enabled !== false);
  const sum = Number(activeWeights.reduce((acc, w) => acc + Number(w.weight || 0), 0).toFixed(2));
  if (Math.abs(sum - 100) > 0.01 && !options.allow_normalize) {
    throw httpError(
      400,
      `Active component weights in ${categoryKey} must sum to 100% (currently ${sum}%)`,
    );
  }

  const normalizedWeights =
    Math.abs(sum - 100) > 0.01 && options.allow_normalize && sum > 0
      ? weights.map((w) => ({
          ...w,
          weight: w.is_enabled === false ? 0 : Number(((Number(w.weight) / sum) * 100).toFixed(2)),
        }))
      : weights;

  const updated = [];
  for (const entry of normalizedWeights) {
    if (!isModelActive(tbl_score_component, "findOne")) continue;
    const filter = entry.component_id
      ? { _id: toObjectId(entry.component_id, "component_id"), is_deleted: false }
      : { institute_id: instituteId, code: String(entry.code || "").toUpperCase(), category_key: categoryKey, is_deleted: false };
    const doc = await tbl_score_component.findOne(filter);
    if (!doc) throw httpError(404, `Component not found for ${entry.code || entry.component_id}`);
    const prevWeight = doc.weight;
    doc.weight = Number(entry.weight);
    doc.config_version = Number(doc.config_version || 1) + 1;
    doc.updated_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
    if (typeof doc.save === "function") await doc.save();
    if (isModelActive(tbl_score_component_history, "create")) {
      await tbl_score_component_history.create({
        component_id: doc._id,
        institute_id: doc.institute_id || null,
        component_code: doc.code,
        category_key: doc.category_key,
        config_version: doc.config_version,
        action: "WEIGHTS_UPDATED",
        previous_state: { weight: prevWeight },
        new_state: { weight: doc.weight },
        changed_by: doc.updated_by,
        reason: options.reason || "Category component weights updated",
      });
    }
    updated.push(doc);
  }

  await writeAuditSafe({
    actor,
    action: "SCORE_COMPONENT_WEIGHTS_UPDATED",
    details: { category_key: categoryKey, sum },
  });

  return { category_key: categoryKey, total_weight: 100, updated };
}

export async function validateComponentConfiguration(instituteId = null, categoryKey = null) {
  const components = await getActiveScoreComponents(instituteId);
  const categories = categoryKey ? [categoryKey] : READINESS_CATEGORY_KEYS;
  const summary = [];
  const errors = [];

  for (const cat of categories) {
    const enabled = components.filter((c) => c.category_key === cat && c.is_enabled !== false);
    const weightSum = Number(enabled.reduce((s, c) => s + Number(c.weight || 0), 0).toFixed(2));
    const valid = enabled.length === 0 || Math.abs(weightSum - 100) <= 0.01;
    if (!valid) {
      errors.push(`${cat} enabled components sum to ${weightSum}% instead of 100%`);
    }
    summary.push({
      category_key: cat,
      enabled_count: enabled.length,
      total_weight: weightSum,
      valid,
    });
  }
  return { valid: errors.length === 0, errors, categories: summary };
}

// ==================== CENTRALIZED EVIDENCE MAPPING & CALCULATION ====================

function normalizeRawValue(value, normalizationMethod = "PERCENTAGE") {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  const num = Number(value);
  if (normalizationMethod === "CGPA_10_TO_100") return Math.min(100, Math.max(0, num * 10));
  if (normalizationMethod === "RATING_5_TO_100") return Math.min(100, Math.max(0, num * 20));
  return Math.min(100, Math.max(0, num));
}

function dedupeSourceRecords(records = []) {
  const seen = new Set();
  const out = [];
  for (const r of records) {
    const key = String(r.sourceId || out.length);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(r);
  }
  return out;
}

export function extractComponentEvidenceRecords(component, rawData = {}) {
  const src = component.data_source;
  const ref = component.source_reference || {};
  const norm = component.normalization_method || "PERCENTAGE";

  if (src === "APTITUDE_EXAM" || src === "TRAINING_ASSESSMENT") {
    if (component.category_key === "APTITUDE" && rawData.aptitudeEvaluation) {
      const aptEval = rawData.aptitudeEvaluation;
      const code = String(component.code || "").toUpperCase();
      const catEntry = (aptEval.category_breakdown || []).find((c) => c.key === code);
      const score = catEntry ? catEntry.score : null;
      if (score !== null && score !== undefined && Number.isFinite(Number(score))) {
        return [{ sourceId: `aptitude:${aptEval.student_id || "profile"}:${code}`, score: Number(score), weight: 1 }];
      }
    }
    const papers = (rawData.papers || []).filter((p) => p.evaluation_status === "evaluated");
    const mapped = papers.map((p) => ({
      sourceId: String(p.exam_id || p._id),
      score: normalizeRawValue(p.percentage, norm),
      weight: 1,
    }));
    return dedupeSourceRecords(mapped).filter((r) => r.score !== null);
  }

  if (src === "PREP_MOCK_TEST") {
    const mapped = (rawData.prepAttempts || [])
      .filter((a) => a.status !== "CANCELLED")
      .map((a) => {
        const pct =
          a.percentage !== undefined
            ? Number(a.percentage)
            : a.total_marks
              ? (Number(a.score || 0) / Number(a.total_marks)) * 100
              : null;
        return { sourceId: String(a.test_id || a._id), score: normalizeRawValue(pct, norm), weight: 1 };
      });
    return dedupeSourceRecords(mapped).filter((r) => r.score !== null);
  }

  if (src === "CODING_PRACTICE") {
    if (component.category_key === "CODING" && rawData.codingEvaluation) {
      const codEval = rawData.codingEvaluation;
      const code = String(component.code || "").toUpperCase();
      let score = codEval.overall_coding_score;
      if (code === "CODING_PROBLEM_SOLVING") score = codEval.problem_solving?.score ?? null;
      else if (code === "CODING_TEST_ACCURACY") score = codEval.test_case_accuracy?.score ?? null;
      else if (code === "CODING_DIFFICULTY") score = codEval.subcomponent_breakdown?.find((s) => s.key === "CODING_DIFFICULTY")?.score ?? null;
      else if (code === "CODING_ASSESSMENT") score = codEval.assessment_performance?.score ?? null;
      else if (code === "CODING_EXECUTION") score = codEval.execution_performance?.score ?? null;
      if (score !== null && score !== undefined && Number.isFinite(Number(score))) {
        return [{ sourceId: `coding:${codEval.student_id || "profile"}:${code}`, score: Number(score), weight: 1 }];
      }
      return [];
    }
    const mapped = (rawData.codingSubs || [])
      .filter((s) => s.status !== "CANCELLED" && (s.score !== undefined || s.total_test_cases > 0))
      .map((s) => {
        const pct =
          s.score !== undefined && s.score !== null
            ? Number(s.score)
            : s.total_test_cases
              ? (Number(s.passed_test_cases || 0) / Number(s.total_test_cases)) * 100
              : null;
        return { sourceId: String(s.problem_id || s._id), score: normalizeRawValue(pct, norm), weight: 1 };
      });
    return dedupeSourceRecords(mapped).filter((r) => r.score !== null);
  }

  if (src === "INTERVIEW_FEEDBACK") {
    if (component.category_key === "TECHNICAL" && rawData.technicalEvaluation) {
      const techEval = rawData.technicalEvaluation;
      const code = String(component.code || "").toUpperCase();
      let score = techEval.overall_technical_score;
      if (code === "TECH_CODING") score = techEval.coding_summary?.score ?? null;
      else if (code === "TECH_ASSESSMENT") score = techEval.assessment_summary?.score ?? null;
      else if (code === "TECH_PRACTICAL") score = techEval.practical_summary?.score ?? null;
      else if (code === "TECH_INTERVIEW") score = techEval.interview_summary?.score ?? null;
      if (score !== null && score !== undefined && Number.isFinite(Number(score))) {
        return [{ sourceId: `technical:${techEval.student_id || "profile"}:${code}`, score: Number(score), weight: 1 }];
      }
    }
    if (["INTERVIEW", "COMMUNICATION"].includes(component.category_key) && rawData.interviewEvaluation) {
      const intEval = rawData.interviewEvaluation;
      const code = String(component.code || "").toUpperCase();
      let score =
        component.category_key === "COMMUNICATION"
          ? intEval.subcomponent_breakdown?.find((s) => s.key === "INT_COMMUNICATION")?.score ?? null
          : intEval.overall_interview_score;
      const subMatch = (intEval.subcomponent_breakdown || []).find((s) => s.key === code);
      if (subMatch) score = subMatch.score;
      if (score !== null && score !== undefined && Number.isFinite(Number(score))) {
        return [{ sourceId: `interview:${intEval.student_id || "profile"}:${code}`, score: Number(score), weight: 1 }];
      }
    }
    const metric = ref.metric || "overall";
    const mapped = (rawData.interviewFeedbacks || []).map((f) => {
      let raw = null;
      if (metric === "technical") {
        raw = f.technical_score ?? (f.technical_rating !== undefined ? Number(f.technical_rating) * 20 : null);
      } else if (metric === "communication") {
        raw = f.communication_score ?? (f.communication_rating !== undefined ? Number(f.communication_rating) * 20 : null);
      } else {
        raw = f.overall_score ?? (f.overall_rating !== undefined ? Number(f.overall_rating) * 20 : null);
      }
      return {
        sourceId: String(f._id || f.interview_id || Math.random()),
        score: raw !== null ? Math.min(100, Math.max(0, Number(raw))) : null,
        weight: 1,
      };
    });
    return dedupeSourceRecords(mapped).filter((r) => r.score !== null);
  }

  if (src === "TRAINING_COMPLETION") {
    const mapped = (rawData.trainingProgress || []).map((tp) => ({
      sourceId: String(tp._id || tp.program_id || Math.random()),
      score: normalizeRawValue(tp.overall_progress, norm),
      weight: 1,
    }));
    return dedupeSourceRecords(mapped).filter((r) => r.score !== null);
  }

  if (src === "TRAINING_ATTENDANCE") {
    const att = rawData.trainingAtt || [];
    if (att.length === 0) return [];
    const metrics = computeAttendanceMetrics(att);
    return [{ sourceId: "training_attendance_summary", score: Number(metrics.attendance_percentage || 0), weight: 1 }];
  }

  if (src === "ASSIGNMENT") {
    const mapped = (rawData.assignSubs || [])
      .filter((s) => s.marks_obtained !== null && s.marks_obtained !== undefined && s.status !== "CANCELLED")
      .map((s) => ({
        sourceId: String(s.assignment_id || s._id),
        score: normalizeRawValue(s.marks_obtained, norm),
        weight: 1,
      }));
    return dedupeSourceRecords(mapped).filter((r) => r.score !== null);
  }

  if (src === "ACADEMIC_PROFILE") {
    const evalRes = rawData.academicEvaluation || null;
    if (evalRes) {
      const code = String(component.code || "").toUpperCase();
      let score = evalRes.overall_academic_score;
      if (code === "ACAD_CGPA") score = evalRes.cgpa_summary?.score ?? null;
      else if (code === "ACAD_SEMESTER") score = evalRes.semester_performance?.score ?? null;
      else if (code === "ACAD_SUBJECT") score = evalRes.subject_performance?.score ?? null;
      else if (code === "ACAD_BACKLOG") score = evalRes.backlog_summary?.score ?? null;
      else if (code === "ACAD_CONSISTENCY") score = evalRes.consistency?.score ?? null;
      if (score !== null && score !== undefined && Number.isFinite(Number(score))) {
        return [{ sourceId: `academic:${evalRes.student_id || "profile"}:${code}`, score: Number(score), weight: 1 }];
      }
      return [];
    }
    const stu = rawData.student;
    if (!stu) return [];
    if (stu.cgpa !== undefined && stu.cgpa !== null && Number(stu.cgpa) > 0) {
      return [{ sourceId: String(stu._id || "academic"), score: Math.min(100, Number(stu.cgpa) * 10), weight: 1 }];
    }
    if (stu.percentage !== undefined && stu.percentage !== null && Number(stu.percentage) > 0) {
      return [{ sourceId: String(stu._id || "academic"), score: Math.min(100, Number(stu.percentage)), weight: 1 }];
    }
    return [];
  }

  return [];
}

export function applyComponentCalculationMethod(records = [], method = "AVERAGE_ATTEMPT") {
  if (!records || records.length === 0) return null;
  const scores = records.map((r) => Number(r.score)).filter((n) => Number.isFinite(n));
  if (scores.length === 0) return null;

  if (method === "LATEST_ATTEMPT") return Number(scores[scores.length - 1].toFixed(2));
  if (method === "BEST_ATTEMPT") return Number(Math.max(...scores).toFixed(2));
  if (method === "WEIGHTED_AVERAGE") {
    const totalW = records.reduce((s, r) => s + Number(r.weight || 1), 0);
    if (totalW <= 0) return null;
    const sum = records.reduce((s, r) => s + Number(r.score) * Number(r.weight || 1), 0);
    return Number((sum / totalW).toFixed(2));
  }
  return Number((scores.reduce((s, v) => s + v, 0) / scores.length).toFixed(2));
}

export function computeComponentScore(component, rawData = {}) {
  const records = extractComponentEvidenceRecords(component, rawData);
  const minReq = Number(component.min_required_attempts ?? 1);
  if (records.length < minReq || records.length === 0) {
    return {
      component_code: component.code,
      component_name: component.name,
      category_key: component.category_key,
      data_source: component.data_source,
      weight: Number(component.weight || 0),
      calculation_method: component.calculation_method,
      score: null,
      evidence_count: records.length,
      missing_data: true,
      status: "INSUFFICIENT_DATA",
      source_record_ids: records.map((r) => r.sourceId),
    };
  }

  const rawScore = applyComponentCalculationMethod(records, component.calculation_method);
  const minB = Number(component.min_score ?? 0);
  const maxB = Number(component.max_score ?? 100);
  const bounded = rawScore !== null ? Math.min(maxB, Math.max(minB, rawScore)) : null;

  return {
    component_code: component.code,
    component_name: component.name,
    category_key: component.category_key,
    data_source: component.data_source,
    weight: Number(component.weight || 0),
    calculation_method: component.calculation_method,
    score: bounded,
    evidence_count: records.length,
    missing_data: bounded === null,
    status: bounded === null ? "INSUFFICIENT_DATA" : "CALCULATED",
    source_record_ids: records.map((r) => r.sourceId),
  };
}

export function aggregateCategoryScoresFromComponents(components = [], rawData = {}) {
  const enabled = (components || []).filter((c) => c.is_enabled !== false);
  const componentBreakdown = enabled.map((comp) => computeComponentScore(comp, rawData));
  const categoryScoresByKey = {};

  for (const catKey of READINESS_CATEGORY_KEYS) {
    const catComps = componentBreakdown.filter((b) => b.category_key === catKey);
    const available = catComps.filter((b) => b.score !== null && !b.missing_data);
    if (available.length === 0) {
      categoryScoresByKey[catKey] = [];
      continue;
    }
    const totalWeight = available.reduce((s, b) => s + Number(b.weight || 0), 0);
    const catScore =
      totalWeight > 0
        ? available.reduce((s, b) => s + Number(b.score) * Number(b.weight || 0), 0) / totalWeight
        : available.reduce((s, b) => s + Number(b.score), 0) / available.length;
    categoryScoresByKey[catKey] = [Number(catScore.toFixed(2))];
  }

  const maxVersion = enabled.reduce((m, c) => Math.max(m, Number(c.config_version || 1)), 1);
  return { categoryScoresByKey, componentBreakdown, componentConfigVersion: maxVersion };
}

export async function previewComponentCalculation(payload = {}, actor = {}) {
  if (!VIEWER_ROLES.has(actor?.role)) {
    throw httpError(403, "Unauthorized component preview access");
  }
  const instituteId = resolveInstituteId(actor, payload);

  let component = payload.component || null;
  if (!component && payload.component_id && isModelActive(tbl_score_component, "findById")) {
    component = await resolveQuery(tbl_score_component.findById(toObjectId(payload.component_id, "component_id")));
  }
  if (!component) throw httpError(400, "Component definition or component_id is required for preview");
  validateComponentFields(component, false);

  let rawData = {};
  if (Array.isArray(payload.sample_records)) {
    const records = payload.sample_records.map((val, idx) => ({
      sourceId: `sample_${idx}`,
      score: normalizeRawValue(val, component.normalization_method),
      weight: 1,
    })).filter((r) => r.score !== null);
    const score = applyComponentCalculationMethod(records, component.calculation_method);
    return {
      is_preview: true,
      component_code: component.code,
      component_name: component.name,
      category_key: component.category_key,
      evidence_count: records.length,
      calculated_score: score,
      records,
    };
  }

  if (payload.student_id) {
    const sId = toObjectId(payload.student_id, "student_id");
    const [student, papers, prepAttempts, codingSubs, interviewFeedbacks, trainingProgress, trainingAtt, assignSubs] =
      await Promise.all([
        isModelActive(tbl_student, "findById") ? resolveQuery(tbl_student.findById(sId)) : null,
        isModelActive(tbl_paper, "find") ? resolveQuery(tbl_paper.find({ student_id: sId, evaluation_status: "evaluated" }).sort({ createdAt: 1 })) : [],
        isModelActive(tbl_prep_testattempt, "find") ? resolveQuery(tbl_prep_testattempt.find({ student_id: sId }).sort({ createdAt: 1 })) : [],
        isModelActive(tbl_coding_practice_submission, "find") ? resolveQuery(tbl_coding_practice_submission.find({ student_id: sId }).sort({ createdAt: 1 })) : [],
        isModelActive(tbl_interview_feedback, "find") ? resolveQuery(tbl_interview_feedback.find({ student_id: sId }).sort({ createdAt: 1 })) : [],
        isModelActive(tbl_training_progress, "find") ? resolveQuery(tbl_training_progress.find({ student_id: sId }).sort({ updatedAt: 1 })) : [],
        isModelActive(tbl_training_attendance, "find") ? resolveQuery(tbl_training_attendance.find({ student_id: sId })) : [],
        isModelActive(tbl_assignment_submission, "find") ? resolveQuery(tbl_assignment_submission.find({ student_id: sId, marks_obtained: { $ne: null } })) : [],
      ]);
    rawData = { student, papers, prepAttempts, codingSubs, interviewFeedbacks, trainingProgress, trainingAtt, assignSubs };
  }

  const result = computeComponentScore(component, rawData);
  return { is_preview: true, institute_id: instituteId, ...result };
}
