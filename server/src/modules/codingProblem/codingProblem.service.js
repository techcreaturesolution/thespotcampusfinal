import crypto from "node:crypto";
import mongoose from "mongoose";
import tbl_coding_problem, {
  CODING_CATEGORY_TYPES,
  CODING_DIFFICULTY_CONFIG_DEFAULTS,
  CODING_PROBLEM_DIFFICULTIES,
  CODING_PROBLEM_STATUSES,
  CODING_TEST_CASE_TYPES,
  tbl_coding_category,
  tbl_coding_difficulty_config,
  tbl_coding_execution_job,
  tbl_coding_hidden_test_audit,
  tbl_coding_language_config,
  tbl_coding_practice_draft,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "./codingProblem.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_notification from "../notifications/notification.model.js";
import { resolveCanonicalTpoInstituteId } from "../../utils/instituteScope.js";
import { CODING_VERDICTS } from "../../utils/constants.js";
import {
  MAX_SOURCE_CODE_BYTES,
  SUPPORTED_CODING_LANGUAGES,
  checkExecutionProviderHealth,
  executeAndEvaluateTestCases,
  executeCustomInput,
  validateCodingLanguage,
} from "../exam/codeExecution.service.js";
import { toObjectId } from "../exam/aptitude.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);

const DEFAULT_LANGUAGE_CONFIGS = [
  {
    language: "python",
    name: "Python",
    slug: "python",
    display_name: "Python 3",
    version: "3.11",
    provider_language_id: "python3",
    file_extension: ".py",
    syntax_mode: "python",
    is_default: true,
    display_order: 1,
    is_active: true,
    default_starter_code: "def solve():\n    pass\n\nif __name__ == '__main__':\n    solve()\n",
    execution_config_ref: "codeExecution.service.js#python",
    time_limit_ms: 2000,
    memory_limit_kb: 262144,
  },
  {
    language: "javascript",
    name: "JavaScript",
    slug: "javascript",
    display_name: "JavaScript (Node.js)",
    version: "Node 20",
    provider_language_id: "nodejs",
    file_extension: ".js",
    syntax_mode: "javascript",
    is_default: false,
    display_order: 2,
    is_active: true,
    default_starter_code: "function solve(input) {\n  // Write your solution here\n}\n",
    execution_config_ref: "codeExecution.service.js#javascript",
    time_limit_ms: 2000,
    memory_limit_kb: 262144,
  },
  {
    language: "cpp",
    name: "C++",
    slug: "cpp",
    display_name: "C++ (GCC)",
    version: "GCC 13 (C++17)",
    provider_language_id: "cpp17",
    file_extension: ".cpp",
    syntax_mode: "cpp",
    is_default: false,
    display_order: 3,
    is_active: true,
    default_starter_code:
      "#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n    return 0;\n}\n",
    execution_config_ref: "codeExecution.service.js#cpp",
    time_limit_ms: 2000,
    memory_limit_kb: 262144,
  },
  {
    language: "java",
    name: "Java",
    slug: "java",
    display_name: "Java",
    version: "JDK 17",
    provider_language_id: "java17",
    file_extension: ".java",
    syntax_mode: "java",
    is_default: false,
    display_order: 4,
    is_active: true,
    default_starter_code:
      "import java.util.*;\n\npublic class Solution {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n    }\n}\n",
    execution_config_ref: "codeExecution.service.js#java",
    time_limit_ms: 3000,
    memory_limit_kb: 262144,
  },
  {
    language: "c",
    name: "C",
    slug: "c",
    display_name: "C (GCC)",
    version: "GCC 13 (C11)",
    provider_language_id: "c11",
    file_extension: ".c",
    syntax_mode: "c",
    is_default: false,
    display_order: 5,
    is_active: true,
    default_starter_code:
      "#include <stdio.h>\n\nint main() {\n    return 0;\n}\n",
    execution_config_ref: "codeExecution.service.js#c",
    time_limit_ms: 2000,
    memory_limit_kb: 262144,
  },
];

const DEFAULT_CATEGORIES = [
  "Arrays",
  "Strings",
  "Searching",
  "Sorting",
  "Recursion",
  "Backtracking",
  "Linked Lists",
  "Stacks",
  "Queues",
  "Trees",
  "Binary Search Trees",
  "Graphs",
  "Dynamic Programming",
  "Greedy Algorithms",
  "Hashing",
  "Mathematics",
  "Number Theory",
  "Bit Manipulation",
  "SQL",
  "Other",
];

function httpError(statusCode, message, code = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function isModelActive(model, method = "find") {
  return mongoose.connection.readyState === 1 || model[method] !== mongoose.Model[method];
}

async function resolveQuery(q) {
  if (!q) return null;
  if (typeof q.lean === "function") return await q.lean();
  return await q;
}

export function sanitizeText(value = "") {
  return String(value || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/data\s*:\s*text\/html/gi, "")
    .trim();
}

function validateStructuredConstraints(list = []) {
  if (!Array.isArray(list)) {
    throw httpError(400, "structured_constraints must be an array");
  }
  return list
    .map((item) => {
      const expr = sanitizeText(typeof item === "string" ? item : item?.expression || "");
      if (!expr) return null;
      const isRange = Boolean(item?.is_numeric_range);
      if (isRange) {
        const match = expr.match(/^\s*(-?\d+(?:\.\d+)?)\s*<=?\s*[A-Za-z_][A-Za-z0-9_\[\]]*\s*<=?\s*(-?\d+(?:\.\d+)?)\s*$/);
        if (!match) {
          throw httpError(400, `Malformed numeric constraint '${expr}'. Expected format like '1 <= N <= 100000'`);
        }
        if (Number(match[1]) > Number(match[2])) {
          throw httpError(400, `Constraint lower bound exceeds upper bound in '${expr}'`);
        }
      }
      return {
        expression: expr,
        description: sanitizeText(item?.description || ""),
        is_numeric_range: isRange,
      };
    })
    .filter(Boolean);
}

function normalizeSampleExample(s = {}, index = 0, { requireNonEmptyOutput = true } = {}) {
  const output = String(s?.output ?? "");
  if (requireNonEmptyOutput && output.trim() === "") {
    throw httpError(400, `Sample example #${index + 1} must include non-empty output`);
  }
  const order = Number(s?.order ?? index + 1);
  if (!Number.isInteger(order) || order < 1) {
    throw httpError(400, "Example order must be a positive integer");
  }
  return {
    ...(s?._id ? { _id: s._id } : {}),
    title: sanitizeText(s?.title || `Example ${order}`),
    input: String(s?.input ?? ""),
    output,
    explanation: sanitizeText(s?.explanation || ""),
    order,
    is_active: s?.is_active !== undefined ? Boolean(s.is_active) : true,
    is_edge_case: Boolean(s?.is_edge_case),
  };
}

export function normalizeSlug(input = "") {
  const slug = String(input || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug;
}

function normalizeDifficulty(value = "Medium") {
  const lower = String(value || "Medium").trim().toLowerCase();
  if (lower === "easy") return "Easy";
  if (lower === "hard") return "Hard";
  if (lower === "medium") return "Medium";
  throw httpError(400, `Invalid difficulty '${value}'. Allowed: ${CODING_PROBLEM_DIFFICULTIES.join(", ")}`);
}

async function resolveActorContext(actor = {}, bodyOrQuery = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const role = actor.role;

  if (role === "Student") {
    let studentInst = actor.instituteId || null;
    if (!studentInst && isModelActive(tbl_student, "findById")) {
      const stu = await resolveQuery(tbl_student.findById(actor.userId));
      studentInst = stu?.institute_id || stu?.collegeId || stu?.college_id || null;
    }
    return {
      role,
      userId: toObjectId(actor.userId, "userId"),
      instituteId: studentInst ? toObjectId(studentInst, "institute_id") : null,
      isManager: false,
      isAdmin: false,
    };
  }

  if (!MANAGER_ROLES.has(role)) {
    throw httpError(403, "Unauthorized role for Coding Problem Library");
  }

  if (role === "Admin") {
    const reqInst = bodyOrQuery.institute_id || bodyOrQuery.instituteId || actor.instituteId || null;
    return {
      role,
      userId: toObjectId(actor.userId, "userId"),
      instituteId: reqInst ? toObjectId(reqInst, "institute_id") : null,
      isManager: true,
      isAdmin: true,
    };
  }

  let resolvedInst = actor.instituteId || actor.collegeId || null;
  if (role === "TPO" && !resolvedInst && isModelActive(tbl_tpo, "findById")) {
    const tpo = await tbl_tpo.findById(actor.userId);
    resolvedInst = tpo ? resolveCanonicalTpoInstituteId(tpo) : null;
  }
  if (role === "College" && !resolvedInst) {
    resolvedInst = actor.userId;
  }
  if (!resolvedInst) {
    throw httpError(403, `${role} institute scope is not configured`);
  }

  const reqInst = bodyOrQuery.institute_id || bodyOrQuery.instituteId;
  if (reqInst && String(reqInst) !== String(resolvedInst)) {
    throw httpError(403, "Cross-institute coding library access denied");
  }

  return {
    role,
    userId: toObjectId(actor.userId, "userId"),
    instituteId: toObjectId(resolvedInst, "institute_id"),
    isManager: true,
    isAdmin: false,
  };
}

function assertManagerWriteAccess(problem, ctx) {
  if (!problem || problem.is_deleted) throw httpError(404, "Coding problem not found");
  if (ctx.isAdmin) return;
  if (problem.scope === "GLOBAL") {
    throw httpError(403, "Only Admin can modify global coding problems");
  }
  if (
    problem.institute_id &&
    ctx.instituteId &&
    String(problem.institute_id) !== String(ctx.instituteId)
  ) {
    throw httpError(403, "Cross-institute coding problem modification denied");
  }
}

function assertProblemReadAccess(problem, ctx) {
  if (!problem || problem.is_deleted) throw httpError(404, "Coding problem not found");
  if (ctx.isAdmin) return;

  if (!ctx.isManager) {
    // Student access rules
    if (problem.status !== "PUBLISHED") {
      throw httpError(403, "This coding problem is not published");
    }
    if (
      problem.scope === "INSTITUTE" &&
      problem.institute_id &&
      (!ctx.instituteId || String(problem.institute_id) !== String(ctx.instituteId))
    ) {
      throw httpError(403, "Cross-institute coding problem access denied");
    }
    return;
  }

  // TPO / College / Faculty: can read GLOBAL or own institute problems
  if (
    problem.scope === "INSTITUTE" &&
    problem.institute_id &&
    ctx.instituteId &&
    String(problem.institute_id) !== String(ctx.instituteId)
  ) {
    throw httpError(403, "Cross-institute coding problem access denied");
  }
}

function formatProblemForRole(problem, testCases = [], ctx = {}) {
  const obj = typeof problem.toObject === "function" ? problem.toObject() : { ...problem };
  const activeCases = (Array.isArray(testCases) ? testCases : []).filter(
    (tc) => !tc.is_deleted && (ctx.isManager || tc.is_active !== false)
  );
  const sortedSamples = (Array.isArray(obj.samples) ? obj.samples : [])
    .filter((s) => ctx.isManager || s.is_active !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  if (ctx.isManager) {
    return {
      ...obj,
      samples: sortedSamples,
      test_cases: activeCases.sort((a, b) => (a.order || 0) - (b.order || 0)),
    };
  }

  // Strict student redaction: never expose hidden test cases, expected outputs of hidden tests, or reference solutions
  const { reference_solutions: _ref, ...safeProblem } = obj;
  const visibleCases = activeCases
    .filter((tc) => tc.type === "SAMPLE" || tc.type === "PUBLIC")
    .sort((a, b) => (a.order || 0) - (b.order || 0));

  const visibleHints = (Array.isArray(obj.hints) ? obj.hints : []).filter(
    (h) => h.is_visible_to_students !== false
  );

  const visibleEditorial = obj.editorial?.is_visible_to_students
    ? obj.editorial
    : null;

  return {
    ...safeProblem,
    samples: sortedSamples,
    hints: visibleHints,
    editorial: visibleEditorial,
    test_cases: visibleCases,
    hidden_test_case_count: activeCases.filter((tc) => tc.type === "HIDDEN").length,
  };
}

function validateStarterCodeList(starterList = [], supportedLanguages = []) {
  if (!Array.isArray(starterList)) {
    throw httpError(400, "starter_code must be an array");
  }
  const seen = new Set();
  return starterList.map((item) => {
    const lang = validateCodingLanguage(item?.language, supportedLanguages);
    if (seen.has(lang)) {
      throw httpError(400, `Duplicate starter_code entry for language '${lang}'`);
    }
    seen.add(lang);
    const code = String(item?.starter_code || "");
    if (Buffer.byteLength(code, "utf8") > MAX_SOURCE_CODE_BYTES) {
      throw httpError(400, `Starter code for '${lang}' exceeds 64 KB limit`);
    }
    return {
      language: lang,
      starter_code: code,
      function_signature: sanitizeText(item?.function_signature || ""),
      class_or_method_name: sanitizeText(item?.class_or_method_name || ""),
      import_statements: String(item?.import_statements || ""),
      boilerplate_code: String(item?.boilerplate_code || ""),
      is_active: item?.is_active !== undefined ? Boolean(item.is_active) : true,
    };
  });
}

function validateTestCaseInput(tc = {}, index = 0) {
  const type = String(tc.type || "HIDDEN").trim().toUpperCase();
  if (!CODING_TEST_CASE_TYPES.includes(type)) {
    throw httpError(400, `Invalid test case type '${tc.type}'. Allowed: ${CODING_TEST_CASE_TYPES.join(", ")}`);
  }
  if (
    tc.expected_output === undefined ||
    tc.expected_output === null ||
    String(tc.expected_output) === ""
  ) {
    throw httpError(400, `Test case #${index + 1} must include expected_output`);
  }
  const weight = Number(tc.weight ?? 1);
  if (!Number.isFinite(weight) || weight < 0) {
    throw httpError(400, "Test case weight cannot be negative");
  }
  const order = Number(tc.order ?? index + 1);
  if (!Number.isInteger(order) || order < 1) {
    throw httpError(400, "Test case order must be a positive integer");
  }
  return {
    type,
    name: sanitizeText(tc.name || ""),
    input: String(tc.input ?? ""),
    expected_output: String(tc.expected_output),
    explanation: sanitizeText(tc.explanation || ""),
    weight,
    time_limit_ms: tc.time_limit_ms ? Math.min(Math.max(Number(tc.time_limit_ms), 100), 15000) : null,
    memory_limit_kb: tc.memory_limit_kb ? Math.min(Math.max(Number(tc.memory_limit_kb), 16384), 1048576) : null,
    order,
    is_active: tc.is_active !== undefined ? Boolean(tc.is_active) : true,
  };
}

async function recordProblemVersion({
  problem,
  changeType,
  changeSummary,
  statusFrom = null,
  statusTo = null,
  changedBy,
  testCaseCount = 0,
}) {
  if (!isModelActive(tbl_coding_problem_version, "create")) return null;
  const snapshot = {
    title: problem.title,
    slug: problem.slug,
    description: problem.description,
    statement: problem.statement,
    input_format: problem.input_format,
    output_format: problem.output_format,
    constraints: problem.constraints,
    difficulty: problem.difficulty,
    category_name: problem.category_name,
    topic_name: problem.topic_name,
    supported_languages: problem.supported_languages,
    starter_code: problem.starter_code,
    status: problem.status,
    test_case_count: testCaseCount,
  };
  return tbl_coding_problem_version.create({
    problem_id: problem._id,
    version_number: problem.current_version || 1,
    change_type: changeType,
    change_summary: changeSummary || `${changeType} v${problem.current_version || 1}`,
    status_from: statusFrom,
    status_to: statusTo,
    snapshot,
    changed_by: changedBy,
    changed_at: new Date(),
  });
}

// ---------- CATEGORY & TOPIC MANAGEMENT ----------

async function ensureDefaultCategories() {
  if (mongoose.connection.readyState !== 1) return;
  const count = await tbl_coding_category.countDocuments({ is_deleted: { $ne: true } });
  if (count > 0) return;

  const docs = DEFAULT_CATEGORIES.map((name, idx) => ({
    name,
    slug: normalizeSlug(name),
    type: "CATEGORY",
    display_order: idx + 1,
    is_active: true,
    scope: "GLOBAL",
    institute_id: null,
  }));
  await tbl_coding_category.insertMany(docs, { ordered: false }).catch(() => {});
}

export async function listCodingCategories(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, query);
  await ensureDefaultCategories();

  const filter = { is_deleted: { $ne: true } };
  if (query.type && CODING_CATEGORY_TYPES.includes(String(query.type).toUpperCase())) {
    filter.type = String(query.type).toUpperCase();
  }
  if (query.parent_category_id) {
    filter.parent_category_id = toObjectId(query.parent_category_id, "parent_category_id");
  }
  if (!ctx.isManager || query.active_only === "true" || query.active_only === true) {
    filter.is_active = true;
  }
  if (!ctx.isAdmin) {
    filter.$or = [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }];
  }

  const items = await resolveQuery(
    tbl_coding_category.find(filter).sort({ display_order: 1, name: 1 })
  );
  const categories = items || [];

  if (query.include_counts === "true" || query.include_counts === true) {
    const probFilter = { is_deleted: { $ne: true } };
    if (!ctx.isManager) probFilter.status = "PUBLISHED";
    if (!ctx.isAdmin) probFilter.$or = [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }];
    const probs = await resolveQuery(
      tbl_coding_problem.find(probFilter).select("category_id topic_id topic_ids subtopic_id subtopic_ids")
    );
    const countMap = new Map();
    for (const p of probs || []) {
      const refs = new Set(
        [
          p.category_id,
          p.topic_id,
          ...(Array.isArray(p.topic_ids) ? p.topic_ids : []),
          p.subtopic_id,
          ...(Array.isArray(p.subtopic_ids) ? p.subtopic_ids : []),
        ]
          .filter(Boolean)
          .map(String)
      );
      for (const r of refs) {
        countMap.set(r, (countMap.get(r) || 0) + 1);
      }
    }
    return {
      categories: categories.map((c) => ({
        ...c,
        problem_count: countMap.get(String(c._id)) || 0,
      })),
    };
  }

  return { categories };
}

async function countAffectedProblems(classificationId, ctx) {
  const filter = {
    is_deleted: { $ne: true },
    $or: [
      { category_id: classificationId },
      { topic_id: classificationId },
      { topic_ids: classificationId },
      { subtopic_id: classificationId },
      { subtopic_ids: classificationId },
    ],
  };
  if (!ctx.isAdmin && ctx.instituteId) {
    filter.$and = [{ $or: [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }] }];
  }
  return tbl_coding_problem.countDocuments(filter);
}

export async function getCodingCategoryDetails(categoryId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const doc = await resolveQuery(
    tbl_coding_category.findOne({
      _id: toObjectId(categoryId, "categoryId"),
      is_deleted: { $ne: true },
    })
  );
  if (!doc) throw httpError(404, "Category, topic, or subtopic not found");
  if (!ctx.isAdmin && doc.scope === "INSTITUTE" && String(doc.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institute classification access denied");
  }
  if (!ctx.isManager && !doc.is_active) {
    throw httpError(403, "Classification is inactive");
  }

  const [children, affectedCount] = await Promise.all([
    resolveQuery(
      tbl_coding_category
        .find({ parent_category_id: doc._id, is_deleted: { $ne: true } })
        .sort({ display_order: 1, name: 1 })
    ),
    countAffectedProblems(doc._id, ctx),
  ]);

  return {
    category: {
      ...doc,
      affected_problem_count: affectedCount,
      children: children || [],
    },
  };
}

export async function createCodingCategory(payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, payload);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can create categories/topics");

  const name = sanitizeText(payload.name);
  if (!name || name.length > 100) {
    throw httpError(400, "Category/topic name must be between 1 and 100 characters");
  }
  const type = String(payload.type || "CATEGORY").trim().toUpperCase();
  if (!CODING_CATEGORY_TYPES.includes(type)) {
    throw httpError(400, `Invalid type '${type}'. Allowed: ${CODING_CATEGORY_TYPES.join(", ")}`);
  }
  const slug = normalizeSlug(payload.slug || name);
  if (!slug) throw httpError(400, "Valid category slug is required");

  let parentCategoryId = payload.parent_category_id
    ? toObjectId(payload.parent_category_id, "parent_category_id")
    : null;

  if (type === "CATEGORY" && parentCategoryId) {
    throw httpError(400, "Top-level CATEGORY cannot have a parent_category_id");
  }
  if (type === "TOPIC") {
    if (!parentCategoryId) {
      throw httpError(400, "TOPIC must specify parent_category_id of an existing CATEGORY");
    }
    const parentCat = await resolveQuery(
      tbl_coding_category.findOne({ _id: parentCategoryId, is_deleted: { $ne: true } })
    );
    if (!parentCat || parentCat.type !== "CATEGORY") {
      throw httpError(400, "Invalid parent CATEGORY for topic");
    }
  }
  if (type === "SUBTOPIC") {
    if (!parentCategoryId) {
      throw httpError(400, "SUBTOPIC must specify parent_category_id of an existing TOPIC");
    }
    const parentTopic = await resolveQuery(
      tbl_coding_category.findOne({ _id: parentCategoryId, is_deleted: { $ne: true } })
    );
    if (!parentTopic || parentTopic.type !== "TOPIC") {
      throw httpError(400, "Invalid parent TOPIC for subtopic");
    }
  }

  const scope = ctx.isAdmin && payload.scope === "GLOBAL" ? "GLOBAL" : "INSTITUTE";
  const instituteId = scope === "GLOBAL" ? null : ctx.instituteId;

  const existing = await resolveQuery(
    tbl_coding_category.findOne({
      type,
      institute_id: instituteId,
      is_deleted: { $ne: true },
      $or: [{ slug }, { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") }],
    })
  );
  if (existing) {
    throw httpError(409, `Duplicate ${type.toLowerCase()} '${name}' (${slug})`);
  }

  const created = await tbl_coding_category.create({
    name,
    slug,
    type,
    parent_category_id: parentCategoryId,
    icon: sanitizeText(payload.icon || "code"),
    description: sanitizeText(payload.description || ""),
    display_order: Number(payload.display_order ?? 1),
    is_active: payload.is_active !== undefined ? Boolean(payload.is_active) : true,
    scope,
    institute_id: instituteId,
    created_by: ctx.userId,
    updated_by: ctx.userId,
  });
  return { category: created };
}

export async function updateCodingCategory(categoryId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, payload);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can update categories/topics");

  const doc = await tbl_coding_category.findOne({
    _id: toObjectId(categoryId, "categoryId"),
    is_deleted: { $ne: true },
  });
  if (!doc) throw httpError(404, "Category or topic not found");
  if (!ctx.isAdmin && doc.scope === "GLOBAL") {
    throw httpError(403, "Only Admin can modify global categories/topics");
  }
  if (!ctx.isAdmin && doc.institute_id && String(doc.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institute category modification denied");
  }

  if (payload.name !== undefined) {
    const name = sanitizeText(payload.name);
    if (!name) throw httpError(400, "Category name cannot be empty");
    doc.name = name;
    if (payload.slug === undefined) {
      doc.slug = normalizeSlug(name);
    }
  }
  if (payload.slug !== undefined) {
    const nextSlug = normalizeSlug(payload.slug);
    if (!nextSlug) throw httpError(400, "Valid slug is required");
    doc.slug = nextSlug;
  }
  if (payload.icon !== undefined) doc.icon = sanitizeText(payload.icon);
  if (payload.description !== undefined) doc.description = sanitizeText(payload.description);
  if (payload.display_order !== undefined) doc.display_order = Number(payload.display_order);
  if (payload.is_active !== undefined) doc.is_active = Boolean(payload.is_active);
  doc.updated_by = ctx.userId;

  await doc.save();
  const affectedCount = await countAffectedProblems(doc._id, ctx);
  return { category: doc, affected_problem_count: affectedCount };
}

export async function reorderCodingCategories(items = [], actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can reorder classifications");
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, "items array with { id, display_order } is required");
  }

  const updated = [];
  for (const entry of items) {
    const doc = await tbl_coding_category.findOne({
      _id: toObjectId(entry.id || entry._id, "categoryId"),
      is_deleted: { $ne: true },
    });
    if (!doc) throw httpError(404, `Classification ${entry.id || entry._id} not found`);
    if (!ctx.isAdmin && doc.scope === "GLOBAL") {
      throw httpError(403, "Only Admin can reorder global classifications");
    }
    if (!ctx.isAdmin && doc.institute_id && String(doc.institute_id) !== String(ctx.instituteId)) {
      throw httpError(403, "Cross-institute classification reorder denied");
    }
    doc.display_order = Number(entry.display_order ?? doc.display_order ?? 1);
    doc.updated_by = ctx.userId;
    await doc.save();
    updated.push(doc);
  }
  return { categories: updated };
}

// ---------- DIFFICULTY CONFIGURATION ----------

export async function listCodingDifficulties(actor = {}) {
  await resolveActorContext(actor, {});
  const configured = isModelActive(tbl_coding_difficulty_config, "find")
    ? await resolveQuery(tbl_coding_difficulty_config.find({}).sort({ display_order: 1 }))
    : [];
  const map = new Map((configured || []).map((c) => [c.slug, c]));
  const difficulties = CODING_DIFFICULTY_CONFIG_DEFAULTS.map((def) => {
    const existing = map.get(def.slug);
    return existing ? { ...def, ...existing } : def;
  }).sort((a, b) => (a.display_order || 1) - (b.display_order || 1));

  return { difficulties };
}

export async function updateCodingDifficultyConfig(difficultySlug, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, payload);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can configure difficulties");

  const slug = String(difficultySlug || "").trim().toLowerCase();
  const def = CODING_DIFFICULTY_CONFIG_DEFAULTS.find((d) => d.slug === slug);
  if (!def) {
    throw httpError(400, `Invalid difficulty '${difficultySlug}'. Allowed: easy, medium, hard`);
  }

  const update = {
    slug: def.slug,
    name: def.name,
    description:
      payload.description !== undefined ? sanitizeText(payload.description) : def.description,
    display_order:
      payload.display_order !== undefined ? Math.max(Number(payload.display_order), 1) : def.display_order,
    is_active: payload.is_active !== undefined ? Boolean(payload.is_active) : def.is_active,
    updated_by: ctx.userId,
  };

  const saved = await tbl_coding_difficulty_config.findOneAndUpdate(
    { slug: def.slug },
    update,
    { new: true, upsert: true, runValidators: true }
  );
  return { difficulty: saved };
}

async function validateClassificationRefs({
  categoryId = null,
  topicIds = [],
  subtopicIds = [],
  difficulty = "Medium",
  status = "DRAFT",
}) {
  const requireActive = status === "PUBLISHED";
  let resolvedCategoryName = "";
  let resolvedTopicName = "";
  let resolvedSubtopicName = "";

  // Validate difficulty active status when publishing
  const diffSlug = String(difficulty || "Medium").toLowerCase();
  if (isModelActive(tbl_coding_difficulty_config, "findOne")) {
    const diffCfg = await resolveQuery(tbl_coding_difficulty_config.findOne({ slug: diffSlug }));
    if (diffCfg && diffCfg.is_active === false && requireActive) {
      throw httpError(400, `Difficulty '${difficulty}' is currently inactive`);
    }
  }

  if (categoryId) {
    const cat = await resolveQuery(
      tbl_coding_category.findOne({ _id: categoryId, type: "CATEGORY", is_deleted: { $ne: true } })
    );
    if (!cat) throw httpError(400, "Referenced category does not exist");
    if (requireActive && !cat.is_active) {
      throw httpError(400, `Category '${cat.name}' is inactive`);
    }
    resolvedCategoryName = cat.name;
  }

  const cleanTopicIds = [...new Set((topicIds || []).filter(Boolean).map(String))];
  for (const tid of cleanTopicIds) {
    const topic = await resolveQuery(
      tbl_coding_category.findOne({
        _id: toObjectId(tid, "topic_id"),
        type: "TOPIC",
        is_deleted: { $ne: true },
      })
    );
    if (!topic) throw httpError(400, "Referenced topic does not exist");
    if (requireActive && !topic.is_active) {
      throw httpError(400, `Topic '${topic.name}' is inactive`);
    }
    if (categoryId && topic.parent_category_id && String(topic.parent_category_id) !== String(categoryId)) {
      throw httpError(400, `Topic '${topic.name}' does not belong to the selected category`);
    }
    if (!resolvedTopicName) resolvedTopicName = topic.name;
  }

  const cleanSubtopicIds = [...new Set((subtopicIds || []).filter(Boolean).map(String))];
  for (const sid of cleanSubtopicIds) {
    const sub = await resolveQuery(
      tbl_coding_category.findOne({
        _id: toObjectId(sid, "subtopic_id"),
        type: "SUBTOPIC",
        is_deleted: { $ne: true },
      })
    );
    if (!sub) throw httpError(400, "Referenced subtopic does not exist");
    if (requireActive && !sub.is_active) {
      throw httpError(400, `Subtopic '${sub.name}' is inactive`);
    }
    if (
      cleanTopicIds.length > 0 &&
      sub.parent_category_id &&
      !cleanTopicIds.includes(String(sub.parent_category_id))
    ) {
      throw httpError(400, `Subtopic '${sub.name}' does not belong to the selected topic(s)`);
    }
    if (!resolvedSubtopicName) resolvedSubtopicName = sub.name;
  }

  return {
    resolvedCategoryName,
    resolvedTopicName,
    resolvedSubtopicName,
    topicObjectIds: cleanTopicIds.map((id) => toObjectId(id, "topic_id")),
    subtopicObjectIds: cleanSubtopicIds.map((id) => toObjectId(id, "subtopic_id")),
  };
}

// ---------- LANGUAGE CONFIGURATION ----------

export async function listCodingLanguages(query = {}, actor = {}) {
  // Backward compatibility: if called with (actor) as single argument
  let actualQuery = query;
  let actualActor = actor;
  if (query && query.userId && (!actor || !actor.userId)) {
    actualActor = query;
    actualQuery = {};
  }
  const ctx = await resolveActorContext(actualActor, actualQuery);
  const configured = isModelActive(tbl_coding_language_config, "find")
    ? await resolveQuery(
        tbl_coding_language_config.find({ is_deleted: { $ne: true } }).sort({ display_order: 1, language: 1 })
      )
    : [];

  const map = new Map((configured || []).map((c) => [c.language, c]));
  const hasExplicitDefault = (configured || []).some((c) => c.is_default === true);

  let languages = DEFAULT_LANGUAGE_CONFIGS.map((def) => {
    const existing = map.get(def.language);
    if (!existing) {
      return hasExplicitDefault ? { ...def, is_default: false } : def;
    }
    return { ...def, ...existing };
  }).filter((l) => !l.is_deleted);

  let problemDefault = "";
  let examDefault = "";

  if (actualQuery.problem_id) {
    const prob = await resolveQuery(
      tbl_coding_problem.findOne({
        _id: toObjectId(actualQuery.problem_id, "problem_id"),
        is_deleted: { $ne: true },
      })
    );
    if (prob) {
      const probSet = new Set((prob.supported_languages || []).map((x) => String(x).toLowerCase()));
      if (probSet.size > 0) {
        languages = languages.filter((l) => probSet.has(l.language));
      }
      problemDefault = String(prob.default_language || "").toLowerCase();
    }
  }

  if (actualQuery.exam_id && isModelActive(tbl_exam, "findById")) {
    const exam = await resolveQuery(tbl_exam.findById(toObjectId(actualQuery.exam_id, "exam_id")));
    if (exam) {
      const examSet = new Set((exam.allowed_languages || []).map((x) => String(x).toLowerCase()));
      if (examSet.size > 0) {
        languages = languages.filter((l) => examSet.has(l.language));
      }
      examDefault = String(exam.default_language || "").toLowerCase();
    }
  }

  if (!ctx.isManager || actualQuery.active_only === "true" || actualQuery.active_only === true) {
    languages = languages.filter((l) => l.is_active !== false);
  }

  if (actualQuery.search) {
    const q = String(actualQuery.search).trim().toLowerCase();
    languages = languages.filter(
      (l) =>
        l.language.includes(q) ||
        String(l.display_name || "").toLowerCase().includes(q) ||
        String(l.version || "").toLowerCase().includes(q)
    );
  }

  languages.sort((a, b) => (a.display_order || 1) - (b.display_order || 1));

  // Default precedence: 1. Assessment -> 2. Problem -> 3. Global default -> 4. First available active
  const activeAllowed = languages.filter((l) => l.is_active !== false);
  const activeSet = new Set(activeAllowed.map((l) => l.language));
  let resolvedDefault = null;
  if (examDefault && activeSet.has(examDefault)) {
    resolvedDefault = examDefault;
  } else if (problemDefault && activeSet.has(problemDefault)) {
    resolvedDefault = problemDefault;
  } else {
    const globalDef = activeAllowed.find((l) => l.is_default === true);
    resolvedDefault = globalDef?.language || activeAllowed[0]?.language || null;
  }

  return {
    languages,
    default_language: resolvedDefault,
    supported_identifiers: [...SUPPORTED_CODING_LANGUAGES],
  };
}

export async function getCodingLanguageDetails(language, actor = {}) {
  await resolveActorContext(actor, {});
  const validLang = validateCodingLanguage(language);
  const { languages } = await listCodingLanguages({}, actor);
  const found = languages.find((l) => l.language === validLang);
  if (!found) throw httpError(404, `Language configuration '${validLang}' not found`);
  return { language_config: found };
}

export async function createCodingLanguageConfig(payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, payload);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can configure languages");

  const validLang = validateCodingLanguage(payload.language);
  const existing = await resolveQuery(
    tbl_coding_language_config.findOne({ language: validLang, is_deleted: { $ne: true } })
  );
  if (existing) {
    throw httpError(409, `Language configuration for '${validLang}' already exists`);
  }
  return upsertCodingLanguageConfig(validLang, payload, actor);
}

export async function upsertCodingLanguageConfig(language, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, payload);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can configure languages");

  const validLang = validateCodingLanguage(language);
  const def = DEFAULT_LANGUAGE_CONFIGS.find((d) => d.language === validLang);
  const existingDoc = isModelActive(tbl_coding_language_config, "findOne")
    ? await resolveQuery(tbl_coding_language_config.findOne({ language: validLang }))
    : null;

  const isDefault =
    payload.is_default !== undefined
      ? Boolean(payload.is_default)
      : existingDoc?.is_default ?? (def?.is_default || false);
  if (isDefault && isModelActive(tbl_coding_language_config, "find")) {
    const others = await resolveQuery(
      tbl_coding_language_config.find({ language: { $ne: validLang }, is_default: true })
    );
    for (const o of others || []) {
      await tbl_coding_language_config.findOneAndUpdate(
        { language: o.language },
        { is_default: false }
      );
    }
  }

  const nextActive =
    payload.is_default === true
      ? true
      : payload.is_active !== undefined
        ? Boolean(payload.is_active)
        : existingDoc?.is_active ?? true;

  const update = {
    language: validLang,
    name: sanitizeText(payload.name || existingDoc?.name || def?.name || validLang),
    slug: normalizeSlug(payload.slug || validLang),
    display_name: sanitizeText(payload.display_name || existingDoc?.display_name || def?.display_name || validLang),
    version: sanitizeText(payload.version ?? existingDoc?.version ?? def?.version ?? ""),
    provider_language_id: sanitizeText(
      payload.provider_language_id ?? existingDoc?.provider_language_id ?? def?.provider_language_id ?? validLang
    ),
    file_extension: sanitizeText(payload.file_extension ?? existingDoc?.file_extension ?? def?.file_extension ?? ".txt"),
    syntax_mode: sanitizeText(payload.syntax_mode ?? existingDoc?.syntax_mode ?? def?.syntax_mode ?? validLang),
    is_default: nextActive ? isDefault : false,
    display_order: Math.max(Number(payload.display_order ?? existingDoc?.display_order ?? def?.display_order ?? 1), 1),
    is_active: nextActive,
    is_deleted: false,
    default_starter_code:
      payload.default_starter_code !== undefined
        ? String(payload.default_starter_code)
        : def?.default_starter_code || "",
    execution_config_ref: def?.execution_config_ref || "codeExecution.service.js",
    time_limit_ms: Math.min(Math.max(Number(payload.time_limit_ms ?? def?.time_limit_ms ?? 2000), 100), 15000),
    memory_limit_kb: Math.min(
      Math.max(Number(payload.memory_limit_kb ?? def?.memory_limit_kb ?? 262144), 16384),
      1048576
    ),
    updated_by: ctx.userId,
  };

  const saved = await tbl_coding_language_config.findOneAndUpdate(
    { language: validLang },
    update,
    { new: true, upsert: true, runValidators: true }
  );
  return { language_config: saved };
}

export async function setDefaultCodingLanguage(language, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can set default language");
  const validLang = validateCodingLanguage(language);
  return upsertCodingLanguageConfig(validLang, { is_default: true, is_active: true }, actor);
}

export async function deleteCodingLanguageConfig(language, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can delete language configurations");
  const validLang = validateCodingLanguage(language);

  const [probRefs, subRefs, examRefs] = await Promise.all([
    tbl_coding_problem.countDocuments({ supported_languages: validLang, is_deleted: { $ne: true } }),
    isModelActive(tbl_coding_practice_submission, "countDocuments")
      ? tbl_coding_practice_submission.countDocuments({ language: validLang })
      : 0,
    isModelActive(tbl_exam, "countDocuments")
      ? tbl_exam.countDocuments({ allowed_languages: validLang, is_deleted: { $ne: true } })
      : 0,
  ]);

  if (probRefs > 0 || subRefs > 0 || examRefs > 0) {
    throw httpError(
      409,
      `Cannot delete '${validLang}' because it is referenced by ${probRefs} problem(s), ${subRefs} submission(s), and ${examRefs} assessment(s). Deactivate it instead.`
    );
  }

  await tbl_coding_language_config.findOneAndUpdate(
    { language: validLang },
    { is_deleted: true, is_active: false, is_default: false, updated_by: ctx.userId },
    { new: true }
  );

  return { deleted: true, language: validLang };
}

export async function syncProviderCodingLanguages(actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can sync execution provider languages");

  const synced = [];
  for (const lang of SUPPORTED_CODING_LANGUAGES) {
    const res = await upsertCodingLanguageConfig(lang, {}, actor);
    synced.push(res.language_config);
  }
  return {
    synced_count: synced.length,
    supported_identifiers: [...SUPPORTED_CODING_LANGUAGES],
    languages: synced,
  };
}

async function assertLanguageActiveInConfig(language) {
  const validLang = validateCodingLanguage(language);
  if (!isModelActive(tbl_coding_language_config, "findOne")) return validLang;
  const cfg = await resolveQuery(
    tbl_coding_language_config.findOne({ language: validLang, is_deleted: { $ne: true } })
  );
  if (cfg && cfg.is_active === false) {
    throw httpError(400, `Language '${validLang}' is currently inactive`);
  }
  return validLang;
}

// ---------- PROBLEM CRUD & LIFECYCLE ----------

export async function createCodingProblem(payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, payload);
  if (!ctx.isManager) throw httpError(403, "Only Admin, TPO, College, or Faculty can create coding problems");

  const title = sanitizeText(payload.title);
  if (!title || title.length > 200) {
    throw httpError(400, "Problem title must be between 1 and 200 characters");
  }
  const slug = normalizeSlug(payload.slug || payload.identifier || title);
  if (!slug) throw httpError(400, "Valid unique problem slug/identifier is required");

  const description = sanitizeText(payload.description || payload.statement);
  const statement = sanitizeText(payload.statement || payload.description);
  if (!description || !statement) {
    throw httpError(400, "Problem description and statement are required");
  }

  const existing = await resolveQuery(
    tbl_coding_problem.findOne({ slug, is_deleted: { $ne: true } })
  );
  if (existing) {
    throw httpError(409, `Coding problem with identifier '${slug}' already exists`, "DUPLICATE_PROBLEM_SLUG");
  }

  const supportedLanguages =
    Array.isArray(payload.supported_languages) && payload.supported_languages.length > 0
      ? [...new Set(payload.supported_languages.map((l) => validateCodingLanguage(l)))]
      : [...SUPPORTED_CODING_LANGUAGES];

  const starterCode = payload.starter_code
    ? validateStarterCodeList(payload.starter_code, supportedLanguages)
    : [];

  const status = payload.status
    ? String(payload.status).trim().toUpperCase()
    : "DRAFT";
  if (!CODING_PROBLEM_STATUSES.includes(status)) {
    throw httpError(400, `Invalid status '${status}'. Allowed: ${CODING_PROBLEM_STATUSES.join(", ")}`);
  }

  const scope = ctx.isAdmin && payload.scope === "GLOBAL" ? "GLOBAL" : "INSTITUTE";
  const instituteId = scope === "GLOBAL" ? null : ctx.instituteId;

  const samples = Array.isArray(payload.samples)
    ? payload.samples.map((s, idx) =>
        normalizeSampleExample(s, idx, {
          requireNonEmptyOutput: payload.requires_sample_io !== false,
        })
      )
    : [];

  const structuredConstraints = payload.structured_constraints
    ? validateStructuredConstraints(payload.structured_constraints)
    : [];

  const categoryId = payload.category_id ? toObjectId(payload.category_id, "category_id") : null;
  const rawTopicIds = Array.isArray(payload.topic_ids)
    ? payload.topic_ids
    : payload.topic_id
      ? [payload.topic_id]
      : [];
  const rawSubtopicIds = Array.isArray(payload.subtopic_ids)
    ? payload.subtopic_ids
    : payload.subtopic_id
      ? [payload.subtopic_id]
      : [];
  const difficulty = normalizeDifficulty(payload.difficulty);

  const classRefs = await validateClassificationRefs({
    categoryId,
    topicIds: rawTopicIds,
    subtopicIds: rawSubtopicIds,
    difficulty,
    status,
  });

  const problemDoc = await tbl_coding_problem.create({
    title,
    slug,
    description,
    objective: sanitizeText(payload.objective || ""),
    statement,
    input_format: sanitizeText(payload.input_format || ""),
    output_format: sanitizeText(payload.output_format || ""),
    constraints: sanitizeText(payload.constraints || ""),
    structured_constraints: structuredConstraints,
    notes: sanitizeText(payload.notes || ""),
    expected_behavior: sanitizeText(payload.expected_behavior || ""),
    requires_sample_io: payload.requires_sample_io !== undefined ? Boolean(payload.requires_sample_io) : true,
    sample_input: String(payload.sample_input ?? samples[0]?.input ?? ""),
    sample_output: String(payload.sample_output ?? samples[0]?.output ?? ""),
    sample_explanation: sanitizeText(payload.sample_explanation || samples[0]?.explanation || ""),
    samples,
    difficulty,
    category_id: categoryId,
    category_name: sanitizeText(payload.category_name || classRefs.resolvedCategoryName || ""),
    topic_id: classRefs.topicObjectIds[0] || null,
    topic_ids: classRefs.topicObjectIds,
    topic_name: sanitizeText(payload.topic_name || classRefs.resolvedTopicName || ""),
    subtopic_id: classRefs.subtopicObjectIds[0] || null,
    subtopic_ids: classRefs.subtopicObjectIds,
    subtopic: sanitizeText(payload.subtopic || classRefs.resolvedSubtopicName || ""),
    programming_concepts: Array.isArray(payload.programming_concepts)
      ? payload.programming_concepts.map((c) => sanitizeText(c)).filter(Boolean)
      : [],
    supported_languages: supportedLanguages,
    default_language: payload.default_language
      ? validateCodingLanguage(payload.default_language, supportedLanguages)
      : "",
    starter_code: starterCode,
    reference_solutions: Array.isArray(payload.reference_solutions)
      ? payload.reference_solutions.map((r) => ({
          language: validateCodingLanguage(r.language, supportedLanguages),
          source_code: String(r.source_code || ""),
          notes: sanitizeText(r.notes || ""),
        }))
      : [],
    expected_time_complexity: sanitizeText(payload.expected_time_complexity || ""),
    expected_space_complexity: sanitizeText(payload.expected_space_complexity || ""),
    time_limit_ms: Math.min(Math.max(Number(payload.time_limit_ms ?? 2000), 100), 15000),
    memory_limit_kb: Math.min(Math.max(Number(payload.memory_limit_kb ?? 262144), 16384), 1048576),
    marks: Math.max(Number(payload.marks ?? 10), 1),
    scoring_mode: ["PARTIAL", "ALL_OR_NOTHING"].includes(String(payload.scoring_mode || "").toUpperCase())
      ? String(payload.scoring_mode).toUpperCase()
      : "PARTIAL",
    output_comparison_mode: ["TRIM", "STRICT", "CASE_INSENSITIVE", "NUMERIC_TOLERANCE"].includes(
      String(payload.output_comparison_mode || "").toUpperCase()
    )
      ? String(payload.output_comparison_mode).toUpperCase()
      : "TRIM",
    numeric_tolerance: Number(payload.numeric_tolerance ?? 1e-6),
    tags: Array.isArray(payload.tags) ? payload.tags.map((t) => sanitizeText(t)).filter(Boolean) : [],
    hints: Array.isArray(payload.hints)
      ? payload.hints.map((h, i) => ({
          text: sanitizeText(typeof h === "string" ? h : h?.text || ""),
          order: Number(h?.order ?? i + 1),
          is_visible_to_students: h?.is_visible_to_students !== undefined ? Boolean(h.is_visible_to_students) : true,
        }))
      : [],
    editorial: payload.editorial
      ? {
          summary: sanitizeText(payload.editorial.summary || ""),
          approach: sanitizeText(payload.editorial.approach || ""),
          complexity_analysis: sanitizeText(payload.editorial.complexity_analysis || ""),
          is_visible_to_students: Boolean(payload.editorial.is_visible_to_students),
        }
      : { summary: "", approach: "", complexity_analysis: "", is_visible_to_students: false },
    status,
    scope,
    institute_id: instituteId,
    current_version: 1,
    published_at: status === "PUBLISHED" ? new Date() : null,
    archived_at: status === "ARCHIVED" ? new Date() : null,
    created_by: ctx.userId,
    updated_by: ctx.userId,
  });

  const createdTestCases = [];
  if (Array.isArray(payload.test_cases) && payload.test_cases.length > 0) {
    for (let i = 0; i < payload.test_cases.length; i++) {
      const validTc = validateTestCaseInput(payload.test_cases[i], i);
      const tcDoc = await tbl_coding_problem_test_case.create({
        problem_id: problemDoc._id,
        ...validTc,
        created_by: ctx.userId,
        updated_by: ctx.userId,
      });
      createdTestCases.push(tcDoc);
    }
  }

  await recordProblemVersion({
    problem: problemDoc,
    changeType: "CREATED",
    changeSummary: "Initial coding problem version created",
    statusTo: status,
    changedBy: ctx.userId,
    testCaseCount: createdTestCases.length,
  });

  return {
    problem: formatProblemForRole(problemDoc, createdTestCases, ctx),
  };
}

export async function updateCodingProblem(problemId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, payload);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can update coding problems");

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  if (payload.slug !== undefined) {
    const nextSlug = normalizeSlug(payload.slug);
    if (!nextSlug) throw httpError(400, "Valid problem slug is required");
    if (nextSlug !== problem.slug) {
      const dup = await resolveQuery(
        tbl_coding_problem.findOne({
          slug: nextSlug,
          _id: { $ne: problem._id },
          is_deleted: { $ne: true },
        })
      );
      if (dup) throw httpError(409, `Coding problem identifier '${nextSlug}' already exists`);
      problem.slug = nextSlug;
    }
  }

  if (payload.title !== undefined) {
    const title = sanitizeText(payload.title);
    if (!title || title.length > 200) throw httpError(400, "Problem title must be between 1 and 200 characters");
    problem.title = title;
  }
  if (payload.description !== undefined) problem.description = sanitizeText(payload.description);
  if (payload.objective !== undefined) problem.objective = sanitizeText(payload.objective);
  if (payload.statement !== undefined) problem.statement = sanitizeText(payload.statement);
  if (payload.input_format !== undefined) problem.input_format = sanitizeText(payload.input_format);
  if (payload.output_format !== undefined) problem.output_format = sanitizeText(payload.output_format);
  if (payload.constraints !== undefined) problem.constraints = sanitizeText(payload.constraints);
  if (payload.structured_constraints !== undefined) {
    problem.structured_constraints = validateStructuredConstraints(payload.structured_constraints);
  }
  if (payload.notes !== undefined) problem.notes = sanitizeText(payload.notes);
  if (payload.expected_behavior !== undefined) {
    problem.expected_behavior = sanitizeText(payload.expected_behavior);
  }
  if (payload.requires_sample_io !== undefined) {
    problem.requires_sample_io = Boolean(payload.requires_sample_io);
  }
  if (payload.sample_input !== undefined) problem.sample_input = String(payload.sample_input);
  if (payload.sample_output !== undefined) problem.sample_output = String(payload.sample_output);
  if (payload.sample_explanation !== undefined) problem.sample_explanation = sanitizeText(payload.sample_explanation);
  if (Array.isArray(payload.samples)) {
    problem.samples = payload.samples.map((s, idx) =>
      normalizeSampleExample(s, idx, {
        requireNonEmptyOutput: problem.requires_sample_io !== false,
      })
    );
  }
  if (payload.difficulty !== undefined) problem.difficulty = normalizeDifficulty(payload.difficulty);
  if (payload.category_id !== undefined) {
    problem.category_id = payload.category_id ? toObjectId(payload.category_id, "category_id") : null;
  }
  if (payload.topic_ids !== undefined) {
    problem.topic_ids = (Array.isArray(payload.topic_ids) ? payload.topic_ids : []).map((id) =>
      toObjectId(id, "topic_id")
    );
    problem.topic_id = problem.topic_ids[0] || null;
  } else if (payload.topic_id !== undefined) {
    problem.topic_id = payload.topic_id ? toObjectId(payload.topic_id, "topic_id") : null;
    problem.topic_ids = problem.topic_id ? [problem.topic_id] : [];
  }
  if (payload.subtopic_ids !== undefined) {
    problem.subtopic_ids = (Array.isArray(payload.subtopic_ids) ? payload.subtopic_ids : []).map((id) =>
      toObjectId(id, "subtopic_id")
    );
    problem.subtopic_id = problem.subtopic_ids[0] || null;
  } else if (payload.subtopic_id !== undefined) {
    problem.subtopic_id = payload.subtopic_id ? toObjectId(payload.subtopic_id, "subtopic_id") : null;
    problem.subtopic_ids = problem.subtopic_id ? [problem.subtopic_id] : [];
  }

  const classRefs = await validateClassificationRefs({
    categoryId: problem.category_id,
    topicIds: problem.topic_ids?.length ? problem.topic_ids : problem.topic_id ? [problem.topic_id] : [],
    subtopicIds: problem.subtopic_ids?.length
      ? problem.subtopic_ids
      : problem.subtopic_id
        ? [problem.subtopic_id]
        : [],
    difficulty: problem.difficulty,
    status: problem.status,
  });

  if (payload.category_name !== undefined) {
    problem.category_name = sanitizeText(payload.category_name);
  } else if (classRefs.resolvedCategoryName) {
    problem.category_name = classRefs.resolvedCategoryName;
  }
  if (payload.topic_name !== undefined) {
    problem.topic_name = sanitizeText(payload.topic_name);
  } else if (classRefs.resolvedTopicName) {
    problem.topic_name = classRefs.resolvedTopicName;
  }
  if (payload.subtopic !== undefined) {
    problem.subtopic = sanitizeText(payload.subtopic);
  } else if (classRefs.resolvedSubtopicName) {
    problem.subtopic = classRefs.resolvedSubtopicName;
  }
  if (Array.isArray(payload.programming_concepts)) {
    problem.programming_concepts = payload.programming_concepts.map((c) => sanitizeText(c)).filter(Boolean);
  }
  if (Array.isArray(payload.supported_languages) && payload.supported_languages.length > 0) {
    problem.supported_languages = [
      ...new Set(payload.supported_languages.map((l) => validateCodingLanguage(l))),
    ];
  }
  if (payload.default_language !== undefined) {
    problem.default_language = payload.default_language
      ? validateCodingLanguage(payload.default_language, problem.supported_languages)
      : "";
  }
  if (payload.starter_code !== undefined) {
    problem.starter_code = validateStarterCodeList(payload.starter_code, problem.supported_languages);
  }
  if (Array.isArray(payload.reference_solutions)) {
    problem.reference_solutions = payload.reference_solutions.map((r) => ({
      language: validateCodingLanguage(r.language, problem.supported_languages),
      source_code: String(r.source_code || ""),
      notes: sanitizeText(r.notes || ""),
    }));
  }
  if (payload.expected_time_complexity !== undefined) {
    problem.expected_time_complexity = sanitizeText(payload.expected_time_complexity);
  }
  if (payload.expected_space_complexity !== undefined) {
    problem.expected_space_complexity = sanitizeText(payload.expected_space_complexity);
  }
  if (payload.time_limit_ms !== undefined) {
    problem.time_limit_ms = Math.min(Math.max(Number(payload.time_limit_ms), 100), 15000);
  }
  if (payload.memory_limit_kb !== undefined) {
    problem.memory_limit_kb = Math.min(Math.max(Number(payload.memory_limit_kb), 16384), 1048576);
  }
  if (Array.isArray(payload.tags)) {
    problem.tags = payload.tags.map((t) => sanitizeText(t)).filter(Boolean);
  }
  if (Array.isArray(payload.hints)) {
    problem.hints = payload.hints.map((h, i) => ({
      text: sanitizeText(typeof h === "string" ? h : h?.text || ""),
      order: Number(h?.order ?? i + 1),
      is_visible_to_students: h?.is_visible_to_students !== undefined ? Boolean(h.is_visible_to_students) : true,
    }));
  }
  if (payload.editorial !== undefined) {
    problem.editorial = {
      summary: sanitizeText(payload.editorial?.summary || ""),
      approach: sanitizeText(payload.editorial?.approach || ""),
      complexity_analysis: sanitizeText(payload.editorial?.complexity_analysis || ""),
      is_visible_to_students: Boolean(payload.editorial?.is_visible_to_students),
    };
  }

  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  const testCases = await resolveQuery(
    tbl_coding_problem_test_case.find({ problem_id: problem._id, is_deleted: { $ne: true } })
  );

  await recordProblemVersion({
    problem,
    changeType: "UPDATED",
    changeSummary: sanitizeText(payload.change_summary || "Problem content updated"),
    statusFrom: problem.status,
    statusTo: problem.status,
    changedBy: ctx.userId,
    testCaseCount: (testCases || []).length,
  });

  return { problem: formatProblemForRole(problem, testCases || [], ctx) };
}

export async function updateCodingProblemStatus(problemId, nextStatus, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can change problem status");

  const status = String(nextStatus || "").trim().toUpperCase();
  if (!CODING_PROBLEM_STATUSES.includes(status)) {
    throw httpError(400, `Invalid status '${nextStatus}'. Allowed: ${CODING_PROBLEM_STATUSES.join(", ")}`);
  }

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  const testCases = await resolveQuery(
    tbl_coding_problem_test_case.find({
      problem_id: problem._id,
      is_deleted: { $ne: true },
      is_active: true,
    })
  );

  if (status === "PUBLISHED") {
    if (!testCases || testCases.length === 0) {
      throw httpError(400, "At least one active test case is required before publishing a coding problem");
    }
    await validateClassificationRefs({
      categoryId: problem.category_id,
      topicIds: problem.topic_ids?.length ? problem.topic_ids : problem.topic_id ? [problem.topic_id] : [],
      subtopicIds: problem.subtopic_ids?.length
        ? problem.subtopic_ids
        : problem.subtopic_id
          ? [problem.subtopic_id]
          : [],
      difficulty: problem.difficulty,
      status: "PUBLISHED",
    });
  }

  const prevStatus = problem.status;
  problem.status = status;
  if (status === "PUBLISHED") problem.published_at = new Date();
  if (status === "ARCHIVED") problem.archived_at = new Date();
  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  await recordProblemVersion({
    problem,
    changeType: "STATUS_CHANGED",
    changeSummary: `Status changed from ${prevStatus} to ${status}`,
    statusFrom: prevStatus,
    statusTo: status,
    changedBy: ctx.userId,
    testCaseCount: (testCases || []).length,
  });

  return { problem: formatProblemForRole(problem, testCases || [], ctx) };
}

export async function getCodingProblemById(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const testCases = await resolveQuery(
    tbl_coding_problem_test_case
      .find({ problem_id: problem._id, is_deleted: { $ne: true } })
      .sort({ order: 1 })
  );

  return { problem: formatProblemForRole(problem, testCases || [], ctx) };
}

export async function listCodingProblems(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, query);

  const filter = { is_deleted: { $ne: true } };

  if (!ctx.isManager) {
    filter.status = "PUBLISHED";
    if (ctx.instituteId) {
      filter.$or = [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }];
    } else {
      filter.scope = "GLOBAL";
    }
  } else {
    if (!ctx.isAdmin) {
      filter.$or = [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }];
    }
    if (query.status && CODING_PROBLEM_STATUSES.includes(String(query.status).toUpperCase())) {
      filter.status = String(query.status).toUpperCase();
    }
    if (query.scope && ["GLOBAL", "INSTITUTE"].includes(String(query.scope).toUpperCase())) {
      filter.scope = String(query.scope).toUpperCase();
    }
  }

  if (query.difficulty) {
    filter.difficulty = normalizeDifficulty(query.difficulty);
  }
  if (query.category_id) {
    filter.category_id = toObjectId(query.category_id, "category_id");
  }
  if (query.topic_id) {
    const tid = toObjectId(query.topic_id, "topic_id");
    filter.$and = [...(filter.$and || []), { $or: [{ topic_id: tid }, { topic_ids: tid }] }];
  }
  if (query.subtopic_id) {
    const sid = toObjectId(query.subtopic_id, "subtopic_id");
    filter.$and = [...(filter.$and || []), { $or: [{ subtopic_id: sid }, { subtopic_ids: sid }] }];
  }
  if (query.language) {
    filter.supported_languages = validateCodingLanguage(query.language);
  }
  if (query.tag) {
    filter.tags = String(query.tag).trim();
  }
  if (query.search) {
    const rx = new RegExp(String(query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$and = [...(filter.$and || []), { $or: [{ title: rx }, { slug: rx }] }];
  }

  // Optional completion status filter for students
  let solvedIds = new Set();
  let attemptedIds = new Set();
  if (!ctx.isManager && isModelActive(tbl_coding_practice_submission, "find")) {
    const subs = await resolveQuery(
      tbl_coding_practice_submission.find({ student_id: ctx.userId }).select("problem_id verdict")
    );
    for (const s of subs || []) {
      const pid = String(s.problem_id);
      attemptedIds.add(pid);
      if (s.verdict === CODING_VERDICTS.ACCEPTED) solvedIds.add(pid);
    }
    if (query.completion_status === "SOLVED") {
      filter._id = { $in: [...solvedIds].map((id) => new mongoose.Types.ObjectId(id)) };
    } else if (query.completion_status === "ATTEMPTED") {
      const onlyAttempted = [...attemptedIds].filter((id) => !solvedIds.has(id));
      filter._id = { $in: onlyAttempted.map((id) => new mongoose.Types.ObjectId(id)) };
    } else if (query.completion_status === "UNSOLVED") {
      filter._id = { $nin: [...solvedIds].map((id) => new mongoose.Types.ObjectId(id)) };
    }
  }

  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(Math.max(Number(query.limit) || 12, 1), 100);
  const skip = (page - 1) * limit;

  const sortField = ["createdAt", "updatedAt", "title", "difficulty"].includes(query.sort_by)
    ? query.sort_by
    : "updatedAt";
  const sortOrder = query.sort_order === "asc" ? 1 : -1;

  const [rows, total] = await Promise.all([
    resolveQuery(
      tbl_coding_problem
        .find(filter)
        .sort({ [sortField]: sortOrder })
        .skip(skip)
        .limit(limit)
    ),
    tbl_coding_problem.countDocuments(filter),
  ]);

  const items = (rows || []).map((p) => {
    const formatted = formatProblemForRole(p, [], ctx);
    if (!ctx.isManager) {
      const pid = String(p._id);
      formatted.completion_status = solvedIds.has(pid)
        ? "SOLVED"
        : attemptedIds.has(pid)
          ? "ATTEMPTED"
          : "UNSOLVED";
    }
    return formatted;
  });

  return {
    problems: items,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.max(Math.ceil(total / limit), 1),
    },
  };
}

// ---------- TEST CASES & STARTER CODE ----------

async function recordHiddenTestAudit({
  actor,
  instituteId = null,
  action,
  problemId,
  testCaseId = null,
  result = "ALLOWED",
  details = "",
}) {
  if (!isModelActive(tbl_coding_hidden_test_audit, "create")) return null;
  try {
    return await tbl_coding_hidden_test_audit.create({
      actor_id: actor?.userId ? toObjectId(actor.userId, "actor_id") : toObjectId(problemId, "actor_id"),
      role: String(actor?.role || "System"),
      institute_id: instituteId || null,
      action,
      problem_id: toObjectId(problemId, "problem_id"),
      test_case_id: testCaseId ? toObjectId(testCaseId, "test_case_id") : null,
      result,
      details: sanitizeText(details).slice(0, 300),
    });
  } catch {
    return null;
  }
}

export async function listProblemTestCases(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const filter = { problem_id: problem._id, is_deleted: { $ne: true } };
  if (!ctx.isManager) {
    filter.type = { $in: ["SAMPLE", "PUBLIC"] };
    filter.is_active = true;
  }

  const testCases = await resolveQuery(
    tbl_coding_problem_test_case.find(filter).sort({ order: 1 })
  );
  return { test_cases: testCases || [] };
}

export async function addProblemTestCase(problemId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can manage test cases");

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  const validTc = validateTestCaseInput(payload, 0);
  const created = await tbl_coding_problem_test_case.create({
    problem_id: problem._id,
    ...validTc,
    created_by: ctx.userId,
    updated_by: ctx.userId,
  });

  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  await recordProblemVersion({
    problem,
    changeType: "TEST_CASES_UPDATED",
    changeSummary: `Added ${validTc.type} test case (order ${validTc.order})`,
    changedBy: ctx.userId,
  });

  if (validTc.type === "HIDDEN") {
    await recordHiddenTestAudit({
      actor: ctx,
      instituteId: problem.institute_id || ctx.instituteId,
      action: "HIDDEN_TEST_CREATED",
      problemId: problem._id,
      testCaseId: created._id,
      details: `Added hidden test case order ${validTc.order}`,
    });
  }

  return { test_case: created };
}

export async function updateProblemTestCase(problemId, testCaseId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can manage test cases");

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  const tc = await tbl_coding_problem_test_case.findOne({
    _id: toObjectId(testCaseId, "testCaseId"),
    problem_id: problem._id,
    is_deleted: { $ne: true },
  });
  if (!tc) throw httpError(404, "Test case not found");

  if (payload.type !== undefined) {
    const type = String(payload.type).trim().toUpperCase();
    if (!CODING_TEST_CASE_TYPES.includes(type)) {
      throw httpError(400, `Invalid test case type '${payload.type}'`);
    }
    tc.type = type;
  }
  if (payload.input !== undefined) tc.input = String(payload.input);
  if (payload.expected_output !== undefined) {
    if (String(payload.expected_output) === "") {
      throw httpError(400, "expected_output cannot be empty");
    }
    tc.expected_output = String(payload.expected_output);
  }
  if (payload.explanation !== undefined) tc.explanation = sanitizeText(payload.explanation);
  if (payload.weight !== undefined) {
    const weight = Number(payload.weight);
    if (!Number.isFinite(weight) || weight < 0) throw httpError(400, "Test case weight cannot be negative");
    tc.weight = weight;
  }
  if (payload.order !== undefined) {
    const order = Number(payload.order);
    if (!Number.isInteger(order) || order < 1) throw httpError(400, "Test case order must be >= 1");
    tc.order = order;
  }
  if (payload.is_active !== undefined) tc.is_active = Boolean(payload.is_active);
  if (payload.is_deleted !== undefined) tc.is_deleted = Boolean(payload.is_deleted);
  tc.updated_by = ctx.userId;

  await tc.save();

  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  await recordProblemVersion({
    problem,
    changeType: "TEST_CASES_UPDATED",
    changeSummary: `Updated ${tc.type} test case`,
    changedBy: ctx.userId,
  });

  if (tc.type === "HIDDEN") {
    const auditAction = payload.is_deleted
      ? "HIDDEN_TEST_DELETED"
      : payload.is_active !== undefined
        ? "HIDDEN_TEST_TOGGLED"
        : "HIDDEN_TEST_UPDATED";
    await recordHiddenTestAudit({
      actor: ctx,
      instituteId: problem.institute_id || ctx.instituteId,
      action: auditAction,
      problemId: problem._id,
      testCaseId: tc._id,
      details: `${auditAction} on order ${tc.order}`,
    });
  }

  return { test_case: tc };
}

export async function updateProblemStarterCode(problemId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can configure starter code");

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  const starterList = Array.isArray(payload.starter_code)
    ? payload.starter_code
    : payload.language
      ? [payload]
      : null;

  if (!starterList) {
    throw httpError(400, "starter_code array or language payload is required");
  }

  const validated = validateStarterCodeList(starterList, problem.supported_languages);

  if (Array.isArray(payload.starter_code)) {
    problem.starter_code = validated;
  } else {
    const entry = validated[0];
    const current = Array.isArray(problem.starter_code) ? [...problem.starter_code] : [];
    const idx = current.findIndex((s) => s.language === entry.language);
    if (idx >= 0) current[idx] = entry;
    else current.push(entry);
    problem.starter_code = current;
  }

  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  await recordProblemVersion({
    problem,
    changeType: "STARTER_CODE_UPDATED",
    changeSummary: "Starter code templates updated",
    changedBy: ctx.userId,
  });

  return { starter_code: problem.starter_code };
}

// ---------- VERSION HISTORY & STATISTICS ----------

export async function getCodingProblemHistory(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can view problem version history");

  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const versions = await resolveQuery(
    tbl_coding_problem_version
      .find({ problem_id: problem._id })
      .sort({ version_number: -1 })
  );

  return {
    problem_id: problem._id,
    current_version: problem.current_version || 1,
    versions: versions || [],
  };
}

export async function getCodingProblemStats(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, query);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can view problem statistics");

  const filter = { is_deleted: { $ne: true } };
  if (!ctx.isAdmin) {
    filter.$or = [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }];
  }

  const catFilter = { is_deleted: { $ne: true } };
  if (!ctx.isAdmin) {
    catFilter.$or = [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }];
  }

  const [all, allCats] = await Promise.all([
    resolveQuery(
      tbl_coding_problem
        .find(filter)
        .select("title slug status difficulty category_id category_name topic_name scope createdAt updatedAt")
        .sort({ updatedAt: -1 })
    ),
    resolveQuery(tbl_coding_category.find(catFilter).select("type is_active name")),
  ]);
  const list = all || [];
  const catList = allCats || [];

  const difficultyDistribution = { Easy: 0, Medium: 0, Hard: 0 };
  const categoryDistribution = {};
  const topicDistribution = {};
  let published = 0;
  let draft = 0;
  let archived = 0;
  let unclassified = 0;

  for (const p of list) {
    if (p.status === "PUBLISHED") published += 1;
    else if (p.status === "ARCHIVED") archived += 1;
    else draft += 1;

    if (difficultyDistribution[p.difficulty] !== undefined) {
      difficultyDistribution[p.difficulty] += 1;
    }

    if (!p.category_id && !p.category_name) {
      unclassified += 1;
    } else {
      const catKey = p.category_name || "Categorized";
      categoryDistribution[catKey] = (categoryDistribution[catKey] || 0) + 1;
    }

    const topicKey = p.topic_name || p.category_name || "Uncategorized";
    topicDistribution[topicKey] = (topicDistribution[topicKey] || 0) + 1;
  }

  const categoriesOnly = catList.filter((c) => c.type === "CATEGORY");
  const topicsOnly = catList.filter((c) => c.type === "TOPIC");
  const subtopicsOnly = catList.filter((c) => c.type === "SUBTOPIC");

  const recentlyCreated = [...list]
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    .slice(0, 5);
  const recentlyUpdated = [...list]
    .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))
    .slice(0, 5);

  return {
    total_problems: list.length,
    published_problems: published,
    draft_problems: draft,
    archived_problems: archived,
    total_categories: categoriesOnly.length,
    active_categories: categoriesOnly.filter((c) => c.is_active !== false).length,
    total_topics: topicsOnly.length,
    total_subtopics: subtopicsOnly.length,
    easy_count: difficultyDistribution.Easy,
    medium_count: difficultyDistribution.Medium,
    hard_count: difficultyDistribution.Hard,
    unclassified_count: unclassified,
    difficulty_distribution: difficultyDistribution,
    category_distribution: categoryDistribution,
    topic_distribution: topicDistribution,
    recently_created: recentlyCreated,
    recently_updated: recentlyUpdated,
  };
}

// ---------- PRACTICE EXECUTION (REUSES codeExecution.service.js) ----------

export async function runCodingProblemPractice(problemId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const mode = String(payload.mode || "RUN_SAMPLE").toUpperCase();
  if (!["RUN_SAMPLE", "RUN_CUSTOM", "SUBMIT"].includes(mode)) {
    throw httpError(400, "mode must be RUN_SAMPLE, RUN_CUSTOM, or SUBMIT");
  }

  const validLang = await assertLanguageActiveInConfig(payload.language);
  const langDef = DEFAULT_LANGUAGE_CONFIGS.find((d) => d.language === validLang);
  const executionMode =
    mode === "RUN_CUSTOM"
      ? "PRACTICE_CUSTOM"
      : mode === "SUBMIT"
        ? "PRACTICE_SUBMIT"
        : "PRACTICE_SAMPLE";

  const jobId = `exec_${crypto.randomUUID()}`;
  const hasJobModel = isModelActive(tbl_coding_execution_job, "create");

  if (hasJobModel) {
    await tbl_coding_execution_job.create({
      job_id: jobId,
      student_id: ctx.userId,
      institute_id: ctx.instituteId,
      problem_id: problem._id,
      language: validLang,
      provider_language_id: langDef?.provider_language_id || validLang,
      execution_mode: executionMode,
      status: "QUEUED",
      verdict: "PENDING",
      started_at: new Date(),
    });
  }

  const executeJob = async () => {
    const t0 = Date.now();
    try {
      if (hasJobModel) {
        await tbl_coding_execution_job.findOneAndUpdate(
          { job_id: jobId },
          { status: "PROCESSING" }
        );
      }

      let resultPayload;
      if (mode === "RUN_CUSTOM") {
        const customRes = await executeCustomInput({
          language: validLang,
          sourceCode: payload.source_code,
          problem,
          customInput: payload.custom_input || "",
        });
        if (mode === "SUBMIT" && !ctx.isManager) {
          import("../readiness/readiness.service.js")
            .then(({ enqueueReadinessRecalculation }) =>
              enqueueReadinessRecalculation({
                studentId: ctx.userId,
                instituteId: problem.institute_id || ctx.instituteId || null,
                triggerSource: "CODING_SUBMISSION_EVALUATED",
                idempotencyKey: `coding_submit:${String(createdSubmission?._id || jobId)}`,
              }),
            )
            .catch(() => {});
        }

        resultPayload = {
          mode,
          problem_id: problem._id,
          job_id: jobId,
          execution_job_status: "COMPLETED",
          provider_response_ms: Date.now() - t0,
          ...customRes,
        };
      } else {
        const allCases = await resolveQuery(
          tbl_coding_problem_test_case
            .find({ problem_id: problem._id, is_deleted: { $ne: true }, is_active: true })
            .sort({ order: 1 })
        );

        let selectedCases =
          mode === "RUN_SAMPLE"
            ? (allCases || [])
                .filter((tc) => tc.type === "SAMPLE" || tc.type === "PUBLIC")
                .map((tc) => ({ ...tc, is_sample: true }))
            : allCases || [];

        if (mode === "RUN_SAMPLE" && selectedCases.length === 0 && Array.isArray(problem.samples)) {
          selectedCases = problem.samples
            .filter((s) => s.is_active !== false)
            .map((s) => ({
              input: s.input || "",
              expected_output: s.output || "",
              is_sample: true,
              is_active: true,
              weight: 1,
            }));
        }

        const evalRes = await executeAndEvaluateTestCases({
          language: validLang,
          sourceCode: payload.source_code,
          problem,
          testCases: selectedCases,
          includeSampleDetails: mode === "RUN_SAMPLE",
        });

        const rawSubType = String(payload.submission_type || "").trim().toUpperCase();
        const submissionType = ["PRACTICE", "ASSESSMENT", "RECRUITMENT_ROUND"].includes(rawSubType)
          ? rawSubType
          : payload.exam_id
            ? "ASSESSMENT"
            : payload.placement_drive_id
              ? "RECRUITMENT_ROUND"
              : "PRACTICE";
        const submissionCode = `SUB-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
        let attemptNumber = 1;
        if (!ctx.isManager && isModelActive(tbl_coding_practice_submission, "countDocuments")) {
          const prevCount = await tbl_coding_practice_submission.countDocuments({
            problem_id: problem._id,
            student_id: ctx.userId,
            submission_type: submissionType,
          });
          attemptNumber = Number(prevCount || 0) + 1;
        }
        const submissionStatus = evalRes.evaluation_status || "COMPLETED";
        const evaluatedAt = new Date();

        let createdSubmission = null;
        if (!ctx.isManager && isModelActive(tbl_coding_practice_submission, "create")) {
          createdSubmission = await tbl_coding_practice_submission.create({
            submission_code: submissionCode,
            problem_id: problem._id,
            problem_version: problem.current_version || 1,
            student_id: ctx.userId,
            institute_id: ctx.instituteId,
            language: validLang,
            source_code: String(payload.source_code || ""),
            mode,
            submission_type: submissionType,
            exam_id: payload.exam_id ? toObjectId(payload.exam_id, "exam_id") : null,
            attempt_id: payload.attempt_id ? toObjectId(payload.attempt_id, "attempt_id") : null,
            placement_drive_id: payload.placement_drive_id
              ? toObjectId(payload.placement_drive_id, "placement_drive_id")
              : null,
            attempt_number: attemptNumber,
            execution_job_id: jobId,
            submission_status: submissionStatus,
            evaluated_at: evaluatedAt,
            verdict: evalRes.verdict,
            passed_test_cases: evalRes.passed_test_cases,
            total_test_cases: evalRes.total_test_cases,
            score: evalRes.score,
            max_score: evalRes.max_score,
            runtime_ms: evalRes.runtime_ms,
            memory_kb: evalRes.memory_kb,
            compile_output: evalRes.compile_output,
            evaluation_status: submissionStatus,
            scoring_mode: evalRes.scoring_mode || problem.scoring_mode || "PARTIAL",
            public_test_summary: evalRes.public_results || [],
            hidden_summary: evalRes.hidden_summary || { total: 0, passed: 0, failed: 0 },
          });
        }

        if (mode === "SUBMIT" && !ctx.isManager && isModelActive(tbl_notification, "create")) {
          try {
            await tbl_notification.create({
              user_id: ctx.userId,
              title: `Submission Evaluated: ${problem.title || "Coding Problem"}`,
              message: `${submissionCode} (${validLang}) verdict: ${evalRes.verdict} (${evalRes.score}/${evalRes.max_score})`,
              type: "CODING_SUBMISSION",
              metadata: {
                submission_id: createdSubmission?._id || null,
                submission_code: submissionCode,
                problem_id: problem._id,
                verdict: evalRes.verdict,
              },
            });
          } catch {
            // Non-blocking notification
          }
        }

        if (mode === "SUBMIT" && (evalRes.hidden_summary?.total || 0) > 0) {
          await recordHiddenTestAudit({
            actor: ctx,
            instituteId: problem.institute_id || ctx.instituteId,
            action: "HIDDEN_TEST_EVALUATED",
            problemId: problem._id,
            details: `Evaluated ${evalRes.hidden_summary.total} hidden cases`,
          });
        }

        if (mode === "SUBMIT" && !ctx.isManager) {
          import("../readiness/readiness.service.js")
            .then(({ enqueueReadinessRecalculation }) =>
              enqueueReadinessRecalculation({
                studentId: ctx.userId,
                instituteId: problem.institute_id || ctx.instituteId || null,
                triggerSource: "CODING_SUBMISSION_EVALUATED",
                idempotencyKey: `coding_submit:${String(createdSubmission?._id || jobId)}`,
              }),
            )
            .catch(() => {});
        }

        resultPayload = {
          mode,
          problem_id: problem._id,
          submission_id: createdSubmission?._id || null,
          submission_code: submissionCode,
          submission_type: submissionType,
          attempt_number: attemptNumber,
          submission_status: submissionStatus,
          evaluated_at: evaluatedAt,
          job_id: jobId,
          execution_job_status: "COMPLETED",
          provider_response_ms: Date.now() - t0,
          ...evalRes,
        };
      }

      if (hasJobModel) {
        await tbl_coding_execution_job.findOneAndUpdate(
          { job_id: jobId },
          {
            status: "COMPLETED",
            verdict: resultPayload.verdict || "ACCEPTED",
            stdout: resultPayload.stdout || "",
            stderr: resultPayload.stderr || "",
            compile_output: resultPayload.compile_output || "",
            runtime_ms: resultPayload.runtime_ms || 0,
            memory_kb: resultPayload.memory_kb || 0,
            passed_test_cases: resultPayload.passed_test_cases || 0,
            total_test_cases: resultPayload.total_test_cases || 0,
            provider_response_ms: resultPayload.provider_response_ms,
            completed_at: new Date(),
          }
        );
      }

      return resultPayload;
    } catch (err) {
      if (hasJobModel) {
        await tbl_coding_execution_job
          .findOneAndUpdate(
            { job_id: jobId },
            {
              status: "FAILED",
              failure_reason: String(err.message || "Execution failed").slice(0, 500),
              provider_response_ms: Date.now() - t0,
              completed_at: new Date(),
            }
          )
          .catch(() => {});
      }
      throw err;
    }
  };

  if (payload.async === true) {
    setImmediate(() => {
      executeJob().catch(() => {});
    });
    return {
      async: true,
      job_id: jobId,
      status: "QUEUED",
      mode,
      problem_id: problem._id,
    };
  }

  return executeJob();
}

export async function getExecutionJobStatus(jobId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const job = await resolveQuery(
    tbl_coding_execution_job.findOne({ job_id: String(jobId || "").trim() })
  );
  if (!job) throw httpError(404, "Execution job not found");

  if (!ctx.isAdmin) {
    if (!ctx.isManager && String(job.student_id) !== String(ctx.userId)) {
      throw httpError(403, "Unauthorized access to execution job");
    }
    if (ctx.isManager && job.institute_id && String(job.institute_id) !== String(ctx.instituteId)) {
      throw httpError(403, "Cross-institute execution job access denied");
    }
  }
  return { job };
}

export async function cancelExecutionJob(jobId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const job = await resolveQuery(
    tbl_coding_execution_job.findOne({ job_id: String(jobId || "").trim() })
  );
  if (!job) throw httpError(404, "Execution job not found");

  if (!ctx.isAdmin && String(job.student_id) !== String(ctx.userId)) {
    throw httpError(403, "Unauthorized to cancel this execution job");
  }
  if (!["PENDING", "QUEUED"].includes(job.status)) {
    throw httpError(409, `Cannot cancel execution job in '${job.status}' status`);
  }

  const updated = await tbl_coding_execution_job.findOneAndUpdate(
    { job_id: job.job_id },
    { status: "CANCELLED", completed_at: new Date() },
    { new: true }
  );
  return { job: updated };
}

export async function getExecutionServiceHealth() {
  return checkExecutionProviderHealth();
}

export async function getExecutionMetrics(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, query);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can view execution metrics");

  const filter = {};
  if (!ctx.isAdmin && ctx.instituteId) {
    filter.institute_id = ctx.instituteId;
  }

  const jobs = isModelActive(tbl_coding_execution_job, "find")
    ? await resolveQuery(tbl_coding_execution_job.find(filter).sort({ createdAt: -1 }).limit(500))
    : [];
  const list = jobs || [];

  let completed = 0;
  let failed = 0;
  let queued = 0;
  let cancelled = 0;
  let timeoutCount = 0;
  let totalRespMs = 0;
  const verdictBreakdown = {};

  for (const j of list) {
    if (j.status === "COMPLETED") completed += 1;
    else if (j.status === "FAILED") failed += 1;
    else if (j.status === "CANCELLED") cancelled += 1;
    else queued += 1;

    if (j.verdict === CODING_VERDICTS.TIME_LIMIT_EXCEEDED) timeoutCount += 1;
    totalRespMs += Number(j.provider_response_ms || 0);
    const vKey = j.verdict || "PENDING";
    verdictBreakdown[vKey] = (verdictBreakdown[vKey] || 0) + 1;
  }

  return {
    total_jobs: list.length,
    completed_jobs: completed,
    failed_jobs: failed,
    queued_jobs: queued,
    cancelled_jobs: cancelled,
    timeout_count: timeoutCount,
    avg_provider_response_ms: list.length > 0 ? Math.round(totalRespMs / list.length) : 0,
    verdict_breakdown: verdictBreakdown,
  };
}

// ---------- S11-07 TEST-CASE DETAILS, SOFT DELETE, RE-EVALUATION & STATS ----------

export async function getProblemTestCaseDetails(problemId, testCaseId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const tc = await resolveQuery(
    tbl_coding_problem_test_case.findOne({
      _id: toObjectId(testCaseId, "testCaseId"),
      problem_id: problem._id,
      is_deleted: { $ne: true },
    })
  );
  if (!tc) throw httpError(404, "Test case not found");
  if (!ctx.isManager && tc.type === "HIDDEN") {
    await recordHiddenTestAudit({
      actor: ctx,
      instituteId: problem.institute_id || ctx.instituteId,
      action: "UNAUTHORIZED_HIDDEN_ACCESS",
      problemId: problem._id,
      testCaseId: tc._id,
      result: "DENIED",
      details: "Student attempted direct hidden test case access",
    });
    throw httpError(403, "Hidden test cases cannot be accessed by students");
  }
  return { test_case: tc };
}

export async function deleteProblemTestCase(problemId, testCaseId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can delete test cases");
  return updateProblemTestCase(problemId, testCaseId, { is_deleted: true, is_active: false }, actor);
}

export async function getSubmissionEvaluation(submissionId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const sub = await resolveQuery(
    tbl_coding_practice_submission.findById(toObjectId(submissionId, "submissionId"))
  );
  if (!sub) throw httpError(404, "Submission not found");

  if (!ctx.isAdmin) {
    if (!ctx.isManager && String(sub.student_id) !== String(ctx.userId)) {
      throw httpError(403, "Unauthorized access to submission evaluation");
    }
    if (ctx.isManager && sub.institute_id && String(sub.institute_id) !== String(ctx.instituteId)) {
      throw httpError(403, "Cross-institute submission access denied");
    }
  }

  const problemDoc = isModelActive(tbl_coding_problem, "findOne")
    ? await resolveQuery(tbl_coding_problem.findOne({ _id: sub.problem_id })).catch(() => null)
    : null;

  return {
    submission: {
      _id: sub._id,
      submission_code: sub.submission_code || null,
      problem_id: sub.problem_id,
      student_id: sub.student_id,
      language: sub.language,
      mode: sub.mode,
      submission_type: sub.submission_type || "PRACTICE",
      exam_id: sub.exam_id || null,
      attempt_id: sub.attempt_id || null,
      placement_drive_id: sub.placement_drive_id || null,
      attempt_number: sub.attempt_number || 1,
      execution_job_id: sub.execution_job_id || null,
      submission_status: sub.submission_status || sub.evaluation_status || "EVALUATED",
      evaluated_at: sub.evaluated_at || sub.createdAt,
      source_code: sub.source_code,
      verdict: sub.verdict,
      evaluation_status: sub.evaluation_status || "EVALUATED",
      scoring_mode: sub.scoring_mode || "PARTIAL",
      score: sub.score,
      max_score: sub.max_score,
      passed_test_cases: sub.passed_test_cases,
      total_test_cases: sub.total_test_cases,
      runtime_ms: sub.runtime_ms,
      memory_kb: sub.memory_kb,
      compile_output: sub.compile_output,
      public_test_summary: sub.public_test_summary || [],
      hidden_summary: sub.hidden_summary || { total: 0, passed: 0, failed: 0 },
      evaluation_history: ctx.isManager ? sub.evaluation_history || [] : undefined,
      createdAt: sub.createdAt,
    },
    result: buildAuthoritativeCodingResult(sub, problemDoc, { includeSource: true }),
  };
}

export async function reEvaluateSubmission(submissionId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can re-evaluate submissions");

  const sub = await tbl_coding_practice_submission.findById(
    toObjectId(submissionId, "submissionId")
  );
  if (!sub) throw httpError(404, "Submission not found");
  if (!ctx.isAdmin && sub.institute_id && String(sub.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institute re-evaluation denied");
  }

  const problem = await resolveQuery(
    tbl_coding_problem.findOne({ _id: sub.problem_id, is_deleted: { $ne: true } })
  );
  if (!problem) throw httpError(404, "Problem not found");

  const activeCases = await resolveQuery(
    tbl_coding_problem_test_case
      .find({ problem_id: problem._id, is_deleted: { $ne: true }, is_active: true })
      .sort({ order: 1 })
  );

  const evalRes = await executeAndEvaluateTestCases({
    language: sub.language,
    sourceCode: sub.source_code,
    problem,
    testCases: activeCases || [],
    includeSampleDetails: false,
  });

  const priorEntry = {
    evaluated_at: sub.updatedAt || sub.createdAt || new Date(),
    verdict: sub.verdict,
    score: sub.score,
    max_score: sub.max_score,
    passed_test_cases: sub.passed_test_cases,
    total_test_cases: sub.total_test_cases,
    reason: sanitizeText(payload.reason || "Manager re-evaluation"),
    evaluated_by: ctx.userId,
  };

  sub.evaluation_history = [...(sub.evaluation_history || []), priorEntry];
  sub.verdict = evalRes.verdict;
  sub.evaluation_status = evalRes.evaluation_status;
  sub.scoring_mode = evalRes.scoring_mode;
  sub.score = evalRes.score;
  sub.max_score = evalRes.max_score;
  sub.passed_test_cases = evalRes.passed_test_cases;
  sub.total_test_cases = evalRes.total_test_cases;
  sub.runtime_ms = evalRes.runtime_ms;
  sub.memory_kb = evalRes.memory_kb;
  sub.compile_output = evalRes.compile_output;
  sub.public_test_summary = evalRes.public_results || [];
  sub.hidden_summary = evalRes.hidden_summary || { total: 0, passed: 0, failed: 0 };

  if (typeof sub.save === "function") {
    await sub.save();
  }
  return { submission: sub };
}

export async function getProblemEvaluationStats(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can view evaluation stats");

  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const filter = { problem_id: problem._id };
  if (!ctx.isAdmin && ctx.instituteId) {
    filter.institute_id = ctx.instituteId;
  }

  const subs = await resolveQuery(
    tbl_coding_practice_submission.find(filter).sort({ createdAt: -1 }).limit(500)
  );
  const list = subs || [];

  let acceptedCount = 0;
  let totalScore = 0;
  const verdictBreakdown = {};
  for (const s of list) {
    if (s.verdict === CODING_VERDICTS.ACCEPTED) acceptedCount += 1;
    totalScore += Number(s.score || 0);
    verdictBreakdown[s.verdict] = (verdictBreakdown[s.verdict] || 0) + 1;
  }

  return {
    problem_id: problem._id,
    total_submissions: list.length,
    accepted_count: acceptedCount,
    acceptance_rate: list.length > 0 ? Math.round((acceptedCount / list.length) * 10000) / 100 : 0,
    avg_score: list.length > 0 ? Math.round((totalScore / list.length) * 100) / 100 : 0,
    verdict_breakdown: verdictBreakdown,
    recent_submissions: list.slice(0, 20).map((s) => ({
      _id: s._id,
      student_id: s.student_id,
      language: s.language,
      verdict: s.verdict,
      score: s.score,
      max_score: s.max_score,
      passed_test_cases: s.passed_test_cases,
      total_test_cases: s.total_test_cases,
      createdAt: s.createdAt,
    })),
  };
}

// ---------- S11-04 CODE EDITOR DRAFTS, STARTER CODE & SUBMISSION HISTORY ----------

export async function getProblemStarterCode(problemId, query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const activeStarter = (Array.isArray(problem.starter_code) ? problem.starter_code : []).filter(
    (s) => s.is_active !== false
  );
  if (query.language) {
    const lang = validateCodingLanguage(query.language, problem.supported_languages);
    const match = activeStarter.find((s) => s.language === lang) || null;
    return {
      problem_id: problem._id,
      language: lang,
      starter_code: match,
      supported_languages: problem.supported_languages,
    };
  }
  return {
    problem_id: problem._id,
    starter_code: activeStarter,
    supported_languages: problem.supported_languages,
  };
}

export async function getCodingPracticeDraft(problemId, query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const filter = {
    problem_id: problem._id,
    student_id: ctx.userId,
    assessment_context: String(query.assessment_context || "PRACTICE").trim() || "PRACTICE",
  };
  if (query.language) {
    filter.language = validateCodingLanguage(query.language, problem.supported_languages);
    const draft = await resolveQuery(tbl_coding_practice_draft.findOne(filter));
    return { draft: draft || null };
  }

  const drafts = await resolveQuery(
    tbl_coding_practice_draft.find(filter).sort({ updatedAt: -1 })
  );
  return { drafts: drafts || [] };
}

export async function saveCodingPracticeDraft(problemId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const lang = validateCodingLanguage(payload.language, problem.supported_languages);
  const sourceCode = String(payload.source_code ?? "");
  if (Buffer.byteLength(sourceCode, "utf8") > MAX_SOURCE_CODE_BYTES) {
    throw httpError(400, "source_code exceeds maximum allowed size (64 KB)");
  }
  const assessmentContext = String(payload.assessment_context || "PRACTICE").trim() || "PRACTICE";
  const clientUpdatedAt = payload.client_updated_at ? new Date(payload.client_updated_at) : new Date();

  const existing = await resolveQuery(
    tbl_coding_practice_draft.findOne({
      problem_id: problem._id,
      student_id: ctx.userId,
      language: lang,
      assessment_context: assessmentContext,
    })
  );

  if (existing && existing.client_updated_at && clientUpdatedAt < new Date(existing.client_updated_at)) {
    return { draft: existing, stale_ignored: true };
  }

  const saved = await tbl_coding_practice_draft.findOneAndUpdate(
    {
      problem_id: problem._id,
      student_id: ctx.userId,
      language: lang,
      assessment_context: assessmentContext,
    },
    {
      problem_id: problem._id,
      student_id: ctx.userId,
      institute_id: ctx.instituteId,
      language: lang,
      assessment_context: assessmentContext,
      source_code: sourceCode,
      client_updated_at: clientUpdatedAt,
    },
    { new: true, upsert: true, runValidators: true }
  );

  return { draft: saved, stale_ignored: false };
}

export async function listProblemPracticeSubmissions(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const submissions = await resolveQuery(
    tbl_coding_practice_submission
      .find({ problem_id: problem._id, student_id: ctx.userId })
      .sort({ createdAt: -1 })
      .limit(25)
  );
  // Allowlisted DTO: never expose evaluation_history or hidden test details to students
  const safeSubmissions = (submissions || []).map((s) => ({
    _id: s._id,
    problem_id: s.problem_id,
    language: s.language,
    mode: s.mode,
    verdict: s.verdict,
    evaluation_status: s.evaluation_status || "EVALUATED",
    score: s.score,
    max_score: s.max_score,
    passed_test_cases: s.passed_test_cases,
    total_test_cases: s.total_test_cases,
    runtime_ms: s.runtime_ms,
    memory_kb: s.memory_kb,
    public_test_summary: s.public_test_summary || [],
    hidden_summary: s.hidden_summary || { total: 0, passed: 0, failed: 0 },
    createdAt: s.createdAt,
  }));
  return { submissions: safeSubmissions };
}

// ---------- S11-08 BULK TEST-CASE IMPORT/EXPORT & SECURITY AUDIT ----------

export async function bulkImportTestCases(problemId, testCases = [], actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can import test cases");

  if (!Array.isArray(testCases) || testCases.length === 0) {
    throw httpError(400, "test_cases array is required");
  }
  if (testCases.length > 100) {
    throw httpError(400, "Maximum 100 test cases allowed per bulk import");
  }

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  const created = [];
  let hiddenCount = 0;
  for (let i = 0; i < testCases.length; i++) {
    const validTc = validateTestCaseInput(testCases[i], i);
    const tcDoc = await tbl_coding_problem_test_case.create({
      problem_id: problem._id,
      ...validTc,
      created_by: ctx.userId,
      updated_by: ctx.userId,
    });
    created.push(tcDoc);
    if (validTc.type === "HIDDEN") hiddenCount += 1;
  }

  if (hiddenCount > 0) {
    await recordHiddenTestAudit({
      actor: ctx,
      instituteId: problem.institute_id || ctx.instituteId,
      action: "HIDDEN_TEST_BULK_IMPORTED",
      problemId: problem._id,
      details: `Imported ${hiddenCount} hidden test case(s)`,
    });
  }

  return { imported_count: created.length, hidden_count: hiddenCount, test_cases: created };
}

export async function exportProblemTestCases(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    await recordHiddenTestAudit({
      actor: ctx,
      instituteId: ctx.instituteId,
      action: "UNAUTHORIZED_HIDDEN_ACCESS",
      problemId,
      result: "DENIED",
      details: "Student attempted to export problem test cases",
    });
    throw httpError(403, "Only authorized managers can export test cases");
  }

  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertManagerWriteAccess(problem, ctx);

  const cases = await resolveQuery(
    tbl_coding_problem_test_case
      .find({ problem_id: problem._id, is_deleted: { $ne: true } })
      .sort({ order: 1 })
  );

  await recordHiddenTestAudit({
    actor: ctx,
    instituteId: problem.institute_id || ctx.instituteId,
    action: "HIDDEN_TEST_EXPORTED",
    problemId: problem._id,
    details: `Exported ${(cases || []).length} test case(s)`,
  });

  return { problem_id: problem._id, test_cases: cases || [] };
}

export async function getHiddenTestSecurityStatus(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, query);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can view hidden test security status");

  const filter = { is_deleted: { $ne: true } };
  if (!ctx.isAdmin) {
    filter.$or = [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }];
  }

  const problems = await resolveQuery(
    tbl_coding_problem.find(filter).select("title slug status scope")
  );
  const probIds = (problems || []).map((p) => p._id);

  const hiddenCases =
    probIds.length > 0
      ? await resolveQuery(
          tbl_coding_problem_test_case
            .find({ problem_id: { $in: probIds }, type: "HIDDEN", is_deleted: { $ne: true } })
            .select("problem_id is_active")
        )
      : [];

  const countMap = new Map();
  for (const hc of hiddenCases || []) {
    const pid = String(hc.problem_id);
    const entry = countMap.get(pid) || { total: 0, active: 0 };
    entry.total += 1;
    if (hc.is_active !== false) entry.active += 1;
    countMap.set(pid, entry);
  }

  const summary = (problems || []).map((p) => {
    const counts = countMap.get(String(p._id)) || { total: 0, active: 0 };
    return {
      problem_id: p._id,
      title: p.title,
      slug: p.slug,
      status: p.status,
      hidden_total: counts.total,
      hidden_active: counts.active,
      missing_hidden_tests: counts.active === 0,
    };
  });

  return {
    total_problems: summary.length,
    problems_missing_hidden_tests: summary.filter((s) => s.missing_hidden_tests).length,
    problems: summary,
  };
}

export async function listHiddenTestAuditLogs(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, query);
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can view security audit logs");

  const filter = {};
  if (!ctx.isAdmin && ctx.instituteId) {
    filter.institute_id = ctx.instituteId;
  }
  if (query.problem_id) {
    filter.problem_id = toObjectId(query.problem_id, "problem_id");
  }

  const logs = isModelActive(tbl_coding_hidden_test_audit, "find")
    ? await resolveQuery(tbl_coding_hidden_test_audit.find(filter).sort({ createdAt: -1 }).limit(50))
    : [];

  return { audit_logs: logs || [] };
}

// ---------- S11-03 STATEMENT VALIDATION, PREVIEW & SAMPLE EXAMPLES ----------

export async function addProblemExample(problemId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can add sample examples");

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  const current = Array.isArray(problem.samples) ? [...problem.samples] : [];
  const next = normalizeSampleExample(
    { ...payload, order: payload.order ?? current.length + 1 },
    current.length,
    { requireNonEmptyOutput: problem.requires_sample_io !== false }
  );
  current.push(next);
  problem.samples = current;
  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  await recordProblemVersion({
    problem,
    changeType: "UPDATED",
    changeSummary: `Added sample example '${next.title}'`,
    changedBy: ctx.userId,
  });

  return { samples: problem.samples };
}

export async function updateProblemExample(problemId, exampleId, payload = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can update sample examples");

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  const samples = Array.isArray(problem.samples) ? [...problem.samples] : [];
  const idx = samples.findIndex((s) => String(s._id) === String(exampleId));
  if (idx < 0) throw httpError(404, "Sample example not found");

  samples[idx] = normalizeSampleExample(
    { ...samples[idx], ...payload, _id: samples[idx]._id },
    idx,
    { requireNonEmptyOutput: problem.requires_sample_io !== false }
  );
  problem.samples = samples;
  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  await recordProblemVersion({
    problem,
    changeType: "UPDATED",
    changeSummary: `Updated sample example '${samples[idx].title}'`,
    changedBy: ctx.userId,
  });

  return { samples: problem.samples };
}

export async function deleteProblemExample(problemId, exampleId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can delete sample examples");

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  const samples = Array.isArray(problem.samples) ? problem.samples : [];
  const next = samples.filter((s) => String(s._id) !== String(exampleId));
  if (next.length === samples.length) throw httpError(404, "Sample example not found");

  problem.samples = next;
  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  await recordProblemVersion({
    problem,
    changeType: "UPDATED",
    changeSummary: "Deleted sample example",
    changedBy: ctx.userId,
  });

  return { samples: problem.samples };
}

export async function reorderProblemExamples(problemId, orderIds = [], actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can reorder examples");

  const problem = await tbl_coding_problem.findOne({
    _id: toObjectId(problemId, "problemId"),
    is_deleted: { $ne: true },
  });
  assertManagerWriteAccess(problem, ctx);

  if (!Array.isArray(orderIds) || orderIds.length === 0) {
    throw httpError(400, "order_ids array is required");
  }

  const samples = Array.isArray(problem.samples) ? [...problem.samples] : [];
  const map = new Map(samples.map((s) => [String(s._id), s]));
  const reordered = [];
  let seq = 1;
  for (const id of orderIds) {
    const item = map.get(String(id));
    if (item) {
      reordered.push({ ...item, order: seq++ });
      map.delete(String(id));
    }
  }
  for (const rest of map.values()) {
    reordered.push({ ...rest, order: seq++ });
  }

  problem.samples = reordered;
  problem.current_version = Number(problem.current_version || 1) + 1;
  problem.updated_by = ctx.userId;
  await problem.save();

  return { samples: problem.samples };
}

export async function validateProblemForPublish(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can validate problems");

  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const testCases = await resolveQuery(
    tbl_coding_problem_test_case.find({
      problem_id: problem._id,
      is_deleted: { $ne: true },
      is_active: true,
    })
  );

  const missingFields = [];
  if (!problem.title?.trim()) missingFields.push("title");
  if (!problem.statement?.trim()) missingFields.push("statement");
  if (!problem.input_format?.trim()) missingFields.push("input_format");
  if (!problem.output_format?.trim()) missingFields.push("output_format");

  const activeSamples = (problem.samples || []).filter((s) => s.is_active !== false);
  if (problem.requires_sample_io !== false && activeSamples.length === 0) {
    missingFields.push("samples");
  }
  if (!testCases || testCases.length === 0) {
    missingFields.push("test_cases");
  }

  return {
    valid: missingFields.length === 0,
    missing_fields: missingFields,
    active_sample_count: activeSamples.length,
    active_test_case_count: (testCases || []).length,
  };
}

export async function validateProblemExamples(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can validate examples");

  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const samples = (problem.samples || []).filter((s) => s.is_active !== false);
  if (problem.requires_sample_io !== false && samples.length === 0) {
    return {
      valid: false,
      errors: ["At least one active sample example is required"],
      automated_verification_available: false,
    };
  }

  const refSol = (problem.reference_solutions || [])[0];
  if (!refSol || !refSol.source_code) {
    return {
      valid: true,
      errors: [],
      automated_verification_available: false,
      reason: "No reference solution configured for automated sample verification",
    };
  }

  try {
    const evalRes = await executeAndEvaluateTestCases({
      language: refSol.language,
      sourceCode: refSol.source_code,
      problem,
      testCases: samples.map((s) => ({
        input: s.input || "",
        expected_output: s.output || "",
        is_sample: true,
        is_active: true,
      })),
      includeSampleDetails: true,
    });
    return {
      valid: evalRes.verdict === CODING_VERDICTS.ACCEPTED,
      automated_verification_available: true,
      verdict: evalRes.verdict,
      passed_test_cases: evalRes.passed_test_cases,
      total_test_cases: evalRes.total_test_cases,
    };
  } catch (err) {
    return {
      valid: true,
      automated_verification_available: false,
      reason: err.message || "Automated sample verification unavailable",
    };
  }
}

export async function previewCodingProblem(problemId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) throw httpError(403, "Only authorized managers can preview draft problems");

  const problem = await resolveQuery(
    tbl_coding_problem.findOne({
      _id: toObjectId(problemId, "problemId"),
      is_deleted: { $ne: true },
    })
  );
  assertProblemReadAccess(problem, ctx);

  const testCases = await resolveQuery(
    tbl_coding_problem_test_case
      .find({ problem_id: problem._id, is_deleted: { $ne: true } })
      .sort({ order: 1 })
  );

  // Return exact student-facing shape for accurate preview without publishing
  const studentShape = formatProblemForRole(problem, testCases || [], { ...ctx, isManager: false });
  const validation = await validateProblemForPublish(problemId, actor);

  return {
    preview: studentShape,
    validation,
  };
}

// ---------- S11-09 SUBMISSION MANAGEMENT ----------

function buildSubmissionListFilter(query = {}, ctx = {}) {
  const filter = {};
  if (!ctx.isManager) {
    filter.student_id = ctx.userId;
  } else if (!ctx.isAdmin && ctx.instituteId) {
    filter.institute_id = ctx.instituteId;
  }

  if (query.problem_id) {
    filter.problem_id = toObjectId(query.problem_id, "problem_id");
  }
  if (query.student_id && ctx.isManager) {
    filter.student_id = toObjectId(query.student_id, "student_id");
  }
  if (query.language) {
    filter.language = String(query.language).trim().toLowerCase();
  }
  if (query.verdict) {
    filter.verdict = String(query.verdict).trim().toUpperCase();
  }
  if (query.submission_status) {
    filter.submission_status = String(query.submission_status).trim().toUpperCase();
  }
  if (query.submission_type) {
    filter.submission_type = String(query.submission_type).trim().toUpperCase();
  }
  if (query.mode) {
    filter.mode = String(query.mode).trim().toUpperCase();
  }
  if (query.exam_id) {
    filter.exam_id = toObjectId(query.exam_id, "exam_id");
  }
  if (query.placement_drive_id) {
    filter.placement_drive_id = toObjectId(query.placement_drive_id, "placement_drive_id");
  }
  if (query.date_from || query.date_to) {
    filter.createdAt = {};
    if (query.date_from) filter.createdAt.$gte = new Date(query.date_from);
    if (query.date_to) filter.createdAt.$lte = new Date(query.date_to);
  }
  return filter;
}

function sanitizeSubmissionSummary(sub, { includeSource = false } = {}) {
  const item = {
    _id: sub._id,
    submission_code: sub.submission_code || null,
    problem_id: sub.problem_id,
    student_id: sub.student_id,
    institute_id: sub.institute_id,
    language: sub.language,
    mode: sub.mode || "SUBMIT",
    submission_type: sub.submission_type || "PRACTICE",
    exam_id: sub.exam_id || null,
    attempt_id: sub.attempt_id || null,
    placement_drive_id: sub.placement_drive_id || null,
    attempt_number: sub.attempt_number || 1,
    execution_job_id: sub.execution_job_id || null,
    submission_status: sub.submission_status || sub.evaluation_status || "EVALUATED",
    verdict: sub.verdict,
    score: Number(sub.score || 0),
    max_score: Number(sub.max_score || 0),
    passed_test_cases: Number(sub.passed_test_cases || 0),
    total_test_cases: Number(sub.total_test_cases || 0),
    runtime_ms: Number(sub.runtime_ms || 0),
    memory_kb: Number(sub.memory_kb || 0),
    hidden_summary: sub.hidden_summary || { total: 0, passed: 0, failed: 0 },
    evaluated_at: sub.evaluated_at || sub.createdAt,
    createdAt: sub.createdAt,
  };
  if (includeSource) {
    item.source_code = sub.source_code || "";
  }
  return item;
}

export async function listCodingSubmissions(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const filter = buildSubmissionListFilter(query, ctx);

  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
  const sortOrder = String(query.sort_order || "desc").toLowerCase() === "asc" ? 1 : -1;

  const rawList = await resolveQuery(
    tbl_coding_practice_submission.find(filter).sort({ createdAt: sortOrder }).limit(500)
  );
  let items = (rawList || []).map((s) => sanitizeSubmissionSummary(s));

  if (query.search) {
    const q = String(query.search).trim().toLowerCase();
    items = items.filter(
      (item) =>
        String(item.submission_code || "").toLowerCase().includes(q) ||
        String(item.language || "").toLowerCase().includes(q) ||
        String(item.verdict || "").toLowerCase().includes(q) ||
        String(item.submission_type || "").toLowerCase().includes(q) ||
        String(item._id || "").toLowerCase().includes(q)
    );
  }

  const total = items.length;
  const start = (page - 1) * limit;
  const paged = items.slice(start, start + limit);

  return {
    submissions: paged,
    pagination: {
      page,
      limit,
      total,
      total_pages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

export async function compareStudentSubmissions(leftId, rightId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!leftId || !rightId) {
    throw httpError(400, "Both left_id and right_id are required to compare submissions");
  }

  const [left, right] = await Promise.all([
    resolveQuery(tbl_coding_practice_submission.findById(toObjectId(leftId, "left_id"))),
    resolveQuery(tbl_coding_practice_submission.findById(toObjectId(rightId, "right_id"))),
  ]);
  if (!left || !right) {
    throw httpError(404, "One or both submissions not found");
  }

  for (const sub of [left, right]) {
    if (!ctx.isAdmin) {
      if (!ctx.isManager && String(sub.student_id) !== String(ctx.userId)) {
        throw httpError(403, "Unauthorized access to compare another student's submission");
      }
      if (ctx.isManager && sub.institute_id && String(sub.institute_id) !== String(ctx.instituteId)) {
        throw httpError(403, "Cross-institute submission access denied");
      }
    }
  }

  const leftLines = String(left.source_code || "").split(/\r?\n/);
  const rightLines = String(right.source_code || "").split(/\r?\n/);
  const maxLines = Math.max(leftLines.length, rightLines.length);
  const diffLines = [];
  let changedLines = 0;

  for (let i = 0; i < maxLines; i += 1) {
    const l = leftLines[i] ?? null;
    const r = rightLines[i] ?? null;
    const changed = l !== r;
    if (changed) changedLines += 1;
    diffLines.push({
      line: i + 1,
      left: l,
      right: r,
      changed,
    });
  }

  return {
    left: sanitizeSubmissionSummary(left, { includeSource: true }),
    right: sanitizeSubmissionSummary(right, { includeSource: true }),
    comparison: {
      same_problem: String(left.problem_id) === String(right.problem_id),
      same_language: left.language === right.language,
      score_delta: Number(right.score || 0) - Number(left.score || 0),
      runtime_delta_ms: Number(right.runtime_ms || 0) - Number(left.runtime_ms || 0),
      memory_delta_kb: Number(right.memory_kb || 0) - Number(left.memory_kb || 0),
      changed_lines: changedLines,
      total_lines: maxLines,
      diff_lines: diffLines.slice(0, 300),
    },
  };
}

export async function getSubmissionDashboardStats(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized managers can view submission dashboard stats");
  }

  const filter = buildSubmissionListFilter(query, ctx);
  const subs = (await resolveQuery(
    tbl_coding_practice_submission.find(filter).sort({ createdAt: -1 }).limit(1000)
  )) || [];

  let acceptedCount = 0;
  let totalScore = 0;
  let totalRuntime = 0;
  const verdictBreakdown = {};
  const languageBreakdown = {};
  const typeBreakdown = {};

  for (const s of subs) {
    if (s.verdict === CODING_VERDICTS.ACCEPTED) acceptedCount += 1;
    totalScore += Number(s.score || 0);
    totalRuntime += Number(s.runtime_ms || 0);
    const v = s.verdict || "UNKNOWN";
    const l = s.language || "unknown";
    const t = s.submission_type || "PRACTICE";
    verdictBreakdown[v] = (verdictBreakdown[v] || 0) + 1;
    languageBreakdown[l] = (languageBreakdown[l] || 0) + 1;
    typeBreakdown[t] = (typeBreakdown[t] || 0) + 1;
  }

  return {
    total_submissions: subs.length,
    accepted_count: acceptedCount,
    acceptance_rate: subs.length > 0 ? Math.round((acceptedCount / subs.length) * 10000) / 100 : 0,
    avg_score: subs.length > 0 ? Math.round((totalScore / subs.length) * 100) / 100 : 0,
    avg_runtime_ms: subs.length > 0 ? Math.round((totalRuntime / subs.length) * 100) / 100 : 0,
    verdict_breakdown: verdictBreakdown,
    language_breakdown: languageBreakdown,
    type_breakdown: typeBreakdown,
  };
}

export async function exportSubmissionReport(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized managers can export submission reports");
  }

  const filter = buildSubmissionListFilter(query, ctx);
  const subs = (await resolveQuery(
    tbl_coding_practice_submission.find(filter).sort({ createdAt: -1 }).limit(1000)
  )) || [];

  const rows = subs.map((s) => ({
    submission_id: String(s._id),
    submission_code: s.submission_code || "",
    problem_id: String(s.problem_id),
    student_id: String(s.student_id),
    language: s.language,
    mode: s.mode || "SUBMIT",
    submission_type: s.submission_type || "PRACTICE",
    attempt_number: s.attempt_number || 1,
    submission_status: s.submission_status || s.evaluation_status || "EVALUATED",
    verdict: s.verdict,
    score: Number(s.score || 0),
    max_score: Number(s.max_score || 0),
    passed_test_cases: Number(s.passed_test_cases || 0),
    total_test_cases: Number(s.total_test_cases || 0),
    runtime_ms: Number(s.runtime_ms || 0),
    memory_kb: Number(s.memory_kb || 0),
    evaluated_at: s.evaluated_at || s.createdAt,
  }));

  return {
    exported_at: new Date(),
    total_rows: rows.length,
    rows,
  };
}

// ---------- S11-10 CODING RESULT AND FEEDBACK ----------

const RESULT_STATUS_META = {
  PENDING: {
    label: "Pending",
    description: "Your submission is queued and waiting for evaluation.",
    tips: ["Evaluation will begin shortly. Refresh or check your submission history in a moment."],
  },
  PROCESSING: {
    label: "Processing",
    description: "Your code is currently being executed and evaluated against test cases.",
    tips: ["Please wait while the sandbox completes all test-case checks."],
  },
  EVALUATION_FAILED: {
    label: "Evaluation Failed",
    description: "An execution infrastructure error occurred while evaluating your submission.",
    tips: [
      "This is not a coding mistake on your part. Please retry submitting in a moment.",
    ],
  },
  ACCEPTED: {
    label: "Accepted",
    description: "Your solution passed all required test cases.",
    tips: ["Great work! Review your time and memory usage or compare with previous attempts."],
  },
  PARTIALLY_ACCEPTED: {
    label: "Partially Accepted",
    description: "Your solution passed some test cases but failed others.",
    tips: [
      "Some test cases failed. Review edge cases, boundary conditions, and input handling.",
    ],
  },
  WRONG_ANSWER: {
    label: "Wrong Answer",
    description: "Your output differs from the expected result.",
    tips: [
      "Review formatting, whitespace, and core output logic against the problem statement.",
    ],
  },
  COMPILATION_ERROR: {
    label: "Compilation Error",
    description: "Your code could not be compiled successfully.",
    tips: [
      "Check syntax, missing semicolons/brackets, imports, and function signatures.",
    ],
  },
  RUNTIME_ERROR: {
    label: "Runtime Error",
    description: "Your program encountered an error during execution.",
    tips: [
      "Check array boundaries, null/undefined references, division by zero, and variable initialization.",
    ],
  },
  TIME_LIMIT_EXCEEDED: {
    label: "Time Limit Exceeded",
    description: "Your solution exceeded the configured execution time limit.",
    tips: [
      "Review loop bounds, recursion depth, and algorithmic time complexity for larger inputs.",
    ],
  },
  MEMORY_LIMIT_EXCEEDED: {
    label: "Memory Limit Exceeded",
    description: "Your solution exceeded the permitted memory allocation.",
    tips: [
      "Avoid unnecessary large data structures or unbounded recursion.",
    ],
  },
};

export function sanitizeExecutionErrorMessage(raw = "") {
  if (!raw) return "";
  return String(raw)
    .replace(/[A-Za-z]:\\[^\s:'"]+/g, "[server-path]")
    .replace(/\/(?:home|usr|var|tmp|app|root|srv|opt|etc)\/[^\s:'"]+/gi, "[server-path]")
    .replace(/https?:\/\/[^\s]+/gi, "[provider-endpoint]")
    .trim();
}

export function extractErrorLocation(raw = "") {
  const text = String(raw || "");
  const lineColMatch = text.match(/line\s+(\d+)(?:[^\d]+col(?:umn)?\s+(\d+))?/i) || text.match(/:(\d+):(\d+)/);
  if (!lineColMatch) return null;
  return {
    line: Number(lineColMatch[1]),
    column: lineColMatch[2] ? Number(lineColMatch[2]) : null,
  };
}

function resolveAuthoritativeResultStatus(sub = {}) {
  const execStatus = String(sub.submission_status || sub.evaluation_status || "").toUpperCase();
  if (execStatus === "PENDING" || execStatus === "QUEUED") return "PENDING";
  if (execStatus === "PROCESSING" || execStatus === "RUNNING") return "PROCESSING";
  if (execStatus === "FAILED" || execStatus === "ERROR" || execStatus === "EVALUATION_FAILED") {
    return "EVALUATION_FAILED";
  }

  const verdict = String(sub.verdict || "").toUpperCase();
  if (verdict === CODING_VERDICTS.ACCEPTED) return "ACCEPTED";
  if (
    [
      CODING_VERDICTS.COMPILATION_ERROR,
      CODING_VERDICTS.RUNTIME_ERROR,
      CODING_VERDICTS.TIME_LIMIT_EXCEEDED,
      CODING_VERDICTS.MEMORY_LIMIT_EXCEEDED,
    ].includes(verdict)
  ) {
    return verdict;
  }

  const passed = Number(sub.passed_test_cases || 0);
  const score = Number(sub.score || 0);
  if (verdict === CODING_VERDICTS.WRONG_ANSWER && (passed > 0 || score > 0)) {
    return "PARTIALLY_ACCEPTED";
  }
  return verdict || "WRONG_ANSWER";
}

export function buildAuthoritativeCodingResult(sub = {}, problem = null, { includeSource = false } = {}) {
  const resultStatus = resolveAuthoritativeResultStatus(sub);
  const meta = RESULT_STATUS_META[resultStatus] || RESULT_STATUS_META.WRONG_ANSWER;

  const totalCases = Number(sub.total_test_cases || 0);
  const passedCases = Number(sub.passed_test_cases || 0);
  const failedCases = Math.max(0, totalCases - passedCases);
  const maxScore = Number(sub.max_score || 0);
  const score = Number(sub.score || 0);
  const percentageScore = maxScore > 0 ? Math.round((score / maxScore) * 10000) / 100 : 0;
  const passPercentage = totalCases > 0 ? Math.round((passedCases / totalCases) * 10000) / 100 : 0;

  const sanitizedCompile = sanitizeExecutionErrorMessage(sub.compile_output || "");
  const errorLocation = extractErrorLocation(sanitizedCompile);

  const publicSummary = Array.isArray(sub.public_test_summary)
    ? sub.public_test_summary.map((tc, idx) => ({
        test_case_id: tc.test_case_id || null,
        name: tc.name || `Sample #${idx + 1}`,
        passed: Boolean(tc.passed),
        verdict: tc.verdict || (tc.passed ? "ACCEPTED" : "WRONG_ANSWER"),
        runtime_ms: Number(tc.runtime_ms || 0),
        actual_output: tc.actual_output !== undefined ? tc.actual_output : undefined,
        expected_output: tc.expected_output !== undefined ? tc.expected_output : undefined,
      }))
    : [];

  const hiddenSummary = {
    total: Number(sub.hidden_summary?.total || 0),
    passed: Number(sub.hidden_summary?.passed || 0),
    failed: Number(sub.hidden_summary?.failed || 0),
  };
  const publicPassed = publicSummary.filter((p) => p.passed).length;

  const result = {
    result_id: `RES-${sub._id}`,
    submission_id: sub._id,
    submission_code: sub.submission_code || null,
    student_id: sub.student_id,
    problem_id: sub.problem_id,
    problem_title: problem?.title || null,
    problem_slug: problem?.slug || null,
    difficulty: problem?.difficulty || null,
    category_name: problem?.category_name || null,
    topic_name: problem?.topic_name || null,
    language: sub.language,
    submission_type: sub.submission_type || "PRACTICE",
    attempt_number: sub.attempt_number || 1,
    submitted_at: sub.createdAt,
    evaluated_at: sub.evaluated_at || sub.createdAt,
    result_status: resultStatus,
    status_label: meta.label,
    status_description: meta.description,
    feedback_summary: meta.description,
    actionable_tips: meta.tips,
    total_score: score,
    max_marks: maxScore,
    percentage_score: percentageScore,
    total_test_cases: totalCases,
    passed_test_cases: passedCases,
    failed_test_cases: failedCases,
    pass_percentage: passPercentage,
    test_case_breakdown: {
      public: { total: publicSummary.length, passed: publicPassed, failed: publicSummary.length - publicPassed },
      hidden: hiddenSummary,
      overall: { total: totalCases, passed: passedCases, failed: failedCases },
    },
    public_test_summary: publicSummary,
    hidden_summary: hiddenSummary,
    runtime_ms: Number(sub.runtime_ms || 0),
    memory_kb: Number(sub.memory_kb || 0),
    time_limit_ms: problem?.time_limit_ms || null,
    memory_limit_mb: problem?.memory_limit_mb || null,
    compile_output: sanitizedCompile,
    error_location: errorLocation,
    is_infrastructure_failure: resultStatus === "EVALUATION_FAILED",
  };

  if (includeSource) {
    result.source_code = sub.source_code || "";
  }
  return result;
}

export async function getCodingSubmissionResult(submissionId, actor = {}) {
  const evaluation = await getSubmissionEvaluation(submissionId, actor);
  return {
    result: evaluation.result,
    submission: evaluation.submission,
  };
}

function buildResultAnalyticsGroups(subs = [], problemMap = new Map()) {
  const byProblem = new Map();
  const byCategory = new Map();
  const byDifficulty = new Map();
  const byTopic = new Map();
  const trend = [];

  const chronological = [...subs].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  for (const s of chronological) {
    const prob = problemMap.get(String(s.problem_id)) || {};
    const status = resolveAuthoritativeResultStatus(s);
    const isSolved = status === "ACCEPTED";
    const score = Number(s.score || 0);
    const pid = String(s.problem_id);

    // Problem-wise
    if (!byProblem.has(pid)) {
      byProblem.set(pid, {
        problem_id: s.problem_id,
        title: prob.title || "Coding Problem",
        difficulty: prob.difficulty || "Medium",
        category_name: prob.category_name || "General",
        attempts: 0,
        successful_submissions: 0,
        failed_submissions: 0,
        best_score: 0,
        latest_score: 0,
        total_score: 0,
        first_score: score,
        latest_status: status,
        best_submission_id: s._id,
        latest_submission_id: s._id,
      });
    }
    const pAcc = byProblem.get(pid);
    pAcc.attempts += 1;
    if (isSolved) pAcc.successful_submissions += 1;
    else pAcc.failed_submissions += 1;
    if (score >= pAcc.best_score) {
      pAcc.best_score = score;
      pAcc.best_submission_id = s._id;
    }
    pAcc.latest_score = score;
    pAcc.latest_status = status;
    pAcc.latest_submission_id = s._id;
    pAcc.total_score += score;

    // Category-wise
    const cat = prob.category_name || "General";
    if (!byCategory.has(cat)) {
      byCategory.set(cat, {
        category_name: cat,
        problems_attempted_set: new Set(),
        problems_solved_set: new Set(),
        attempts: 0,
        accepted: 0,
        total_score: 0,
      });
    }
    const cAcc = byCategory.get(cat);
    cAcc.problems_attempted_set.add(pid);
    if (isSolved) cAcc.problems_solved_set.add(pid);
    cAcc.attempts += 1;
    if (isSolved) cAcc.accepted += 1;
    cAcc.total_score += score;

    // Difficulty-wise
    const diff = prob.difficulty || "Medium";
    if (!byDifficulty.has(diff)) {
      byDifficulty.set(diff, {
        difficulty: diff,
        problems_attempted_set: new Set(),
        problems_solved_set: new Set(),
        attempts: 0,
        accepted: 0,
        total_score: 0,
      });
    }
    const dAcc = byDifficulty.get(diff);
    dAcc.problems_attempted_set.add(pid);
    if (isSolved) dAcc.problems_solved_set.add(pid);
    dAcc.attempts += 1;
    if (isSolved) dAcc.accepted += 1;
    dAcc.total_score += score;

    // Topic-wise
    const topics = [prob.topic_name, ...(Array.isArray(prob.tags) ? prob.tags : [])].filter(Boolean);
    for (const t of topics) {
      if (!byTopic.has(t)) {
        byTopic.set(t, { topic: t, attempts: 0, accepted: 0 });
      }
      const tAcc = byTopic.get(t);
      tAcc.attempts += 1;
      if (isSolved) tAcc.accepted += 1;
    }

    trend.push({
      submission_id: s._id,
      submission_code: s.submission_code || null,
      problem_id: s.problem_id,
      score,
      max_score: Number(s.max_score || 0),
      result_status: status,
      createdAt: s.createdAt,
    });
  }

  const problemWise = Array.from(byProblem.values()).map((p) => ({
    problem_id: p.problem_id,
    title: p.title,
    difficulty: p.difficulty,
    category_name: p.category_name,
    attempts: p.attempts,
    successful_submissions: p.successful_submissions,
    failed_submissions: p.failed_submissions,
    best_score: p.best_score,
    latest_score: p.latest_score,
    average_score: p.attempts > 0 ? Math.round((p.total_score / p.attempts) * 100) / 100 : 0,
    improvement_between_attempts: p.latest_score - p.first_score,
    latest_status: p.latest_status,
    best_submission_id: p.best_submission_id,
    latest_submission_id: p.latest_submission_id,
  }));

  const categoryWise = Array.from(byCategory.values()).map((c) => ({
    category_name: c.category_name,
    problems_attempted: c.problems_attempted_set.size,
    problems_solved: c.problems_solved_set.size,
    attempts: c.attempts,
    average_score: c.attempts > 0 ? Math.round((c.total_score / c.attempts) * 100) / 100 : 0,
    success_rate: c.attempts > 0 ? Math.round((c.accepted / c.attempts) * 10000) / 100 : 0,
  }));

  const difficultyWise = Array.from(byDifficulty.values()).map((d) => ({
    difficulty: d.difficulty,
    problems_attempted: d.problems_attempted_set.size,
    problems_solved: d.problems_solved_set.size,
    attempt_count: d.attempts,
    success_rate: d.attempts > 0 ? Math.round((d.accepted / d.attempts) * 10000) / 100 : 0,
    average_score: d.attempts > 0 ? Math.round((d.total_score / d.attempts) * 100) / 100 : 0,
  }));

  const topicWise = Array.from(byTopic.values()).map((t) => {
    const rate = t.attempts > 0 ? Math.round((t.accepted / t.attempts) * 10000) / 100 : 0;
    return {
      topic: t.topic,
      attempts: t.attempts,
      accepted: t.accepted,
      success_rate: rate,
      needs_improvement: rate < 60,
    };
  });

  return { problemWise, categoryWise, difficultyWise, topicWise, trend };
}

export async function getStudentCodingResultDashboard(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const filter = buildSubmissionListFilter(
    {
      ...query,
      student_id: undefined, // Never trust student_id filter from student caller
    },
    { ...ctx, isManager: false }
  );

  const rawSubs =
    (await resolveQuery(
      tbl_coding_practice_submission.find(filter).sort({ createdAt: -1 }).limit(1000)
    )) || [];

  const problemIds = Array.from(new Set(rawSubs.map((s) => String(s.problem_id)).filter(Boolean)));
  let problemDocs = [];
  if (problemIds.length > 0 && isModelActive(tbl_coding_problem, "find")) {
    problemDocs =
      (await resolveQuery(
        tbl_coding_problem
          .find({ _id: { $in: problemIds } })
          .select("title slug difficulty category_id category_name topic_name tags time_limit_ms memory_limit_mb")
      )) || [];
  }
  const problemMap = new Map(problemDocs.map((p) => [String(p._id), p]));

  const subs = rawSubs.filter((s) => {
    const p = problemMap.get(String(s.problem_id));
    if (query.difficulty && p && String(p.difficulty).toLowerCase() !== String(query.difficulty).toLowerCase()) {
      return false;
    }
    if (query.category_id && p && String(p.category_id) !== String(query.category_id)) {
      return false;
    }
    return true;
  });

  let accepted = 0;
  let partiallyAccepted = 0;
  let failed = 0;
  let totalScore = 0;
  let bestScore = 0;
  const solvedSet = new Set();

  for (const s of subs) {
    const status = resolveAuthoritativeResultStatus(s);
    const sc = Number(s.score || 0);
    totalScore += sc;
    if (sc > bestScore) bestScore = sc;
    if (status === "ACCEPTED") {
      accepted += 1;
      solvedSet.add(String(s.problem_id));
    } else if (status === "PARTIALLY_ACCEPTED") {
      partiallyAccepted += 1;
    } else if (!["PENDING", "PROCESSING"].includes(status)) {
      failed += 1;
    }
  }

  const { problemWise, categoryWise, difficultyWise, topicWise, trend } = buildResultAnalyticsGroups(
    subs,
    problemMap
  );

  return {
    summary: {
      total_problems_attempted: problemWise.length,
      total_problems_solved: solvedSet.size,
      total_submissions: subs.length,
      accepted_submissions: accepted,
      partially_accepted_submissions: partiallyAccepted,
      failed_submissions: failed,
      overall_success_rate: subs.length > 0 ? Math.round((accepted / subs.length) * 10000) / 100 : 0,
      average_score: subs.length > 0 ? Math.round((totalScore / subs.length) * 100) / 100 : 0,
      best_score: bestScore,
    },
    problem_wise: problemWise,
    category_wise: categoryWise,
    difficulty_wise: difficultyWise,
    topic_wise: topicWise,
    areas_needing_improvement: topicWise.filter((t) => t.needs_improvement),
    improvement_trend: trend.slice(-50),
    recent_results: subs
      .slice(0, 10)
      .map((s) => buildAuthoritativeCodingResult(s, problemMap.get(String(s.problem_id)) || null)),
  };
}

export async function getManagerCodingResultAnalytics(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized managers can view coding result analytics");
  }

  const filter = buildSubmissionListFilter(query, ctx);
  if (ctx.isAdmin && query.institute_id) {
    filter.institute_id = toObjectId(query.institute_id, "institute_id");
  }

  const rawSubs =
    (await resolveQuery(
      tbl_coding_practice_submission.find(filter).sort({ createdAt: -1 }).limit(1000)
    )) || [];

  const problemIds = Array.from(new Set(rawSubs.map((s) => String(s.problem_id)).filter(Boolean)));
  let problemDocs = [];
  if (problemIds.length > 0 && isModelActive(tbl_coding_problem, "find")) {
    problemDocs =
      (await resolveQuery(
        tbl_coding_problem
          .find({ _id: { $in: problemIds } })
          .select("title slug difficulty category_id category_name topic_name tags")
      )) || [];
  }
  const problemMap = new Map(problemDocs.map((p) => [String(p._id), p]));

  const subs = rawSubs.filter((s) => {
    const p = problemMap.get(String(s.problem_id));
    if (query.difficulty && p && String(p.difficulty).toLowerCase() !== String(query.difficulty).toLowerCase()) {
      return false;
    }
    if (query.category_id && p && String(p.category_id) !== String(query.category_id)) {
      return false;
    }
    return true;
  });

  let acceptedCount = 0;
  let partiallyAcceptedCount = 0;
  let failedCount = 0;
  let pendingCount = 0;
  let totalScore = 0;

  const byStudent = new Map();
  const byAssessment = new Map();
  const byRecruitment = new Map();

  for (const s of subs) {
    const status = resolveAuthoritativeResultStatus(s);
    const sc = Number(s.score || 0);
    totalScore += sc;

    if (status === "ACCEPTED") acceptedCount += 1;
    else if (status === "PARTIALLY_ACCEPTED") partiallyAcceptedCount += 1;
    else if (["PENDING", "PROCESSING"].includes(status)) pendingCount += 1;
    else failedCount += 1;

    const sid = String(s.student_id);
    if (!byStudent.has(sid)) {
      byStudent.set(sid, { student_id: s.student_id, submissions: 0, accepted: 0, total_score: 0, best_score: 0 });
    }
    const st = byStudent.get(sid);
    st.submissions += 1;
    if (status === "ACCEPTED") st.accepted += 1;
    st.total_score += sc;
    if (sc > st.best_score) st.best_score = sc;

    if (s.exam_id) {
      const eid = String(s.exam_id);
      if (!byAssessment.has(eid)) {
        byAssessment.set(eid, { exam_id: s.exam_id, submissions: 0, accepted: 0, total_score: 0 });
      }
      const ea = byAssessment.get(eid);
      ea.submissions += 1;
      if (status === "ACCEPTED") ea.accepted += 1;
      ea.total_score += sc;
    }

    if (s.placement_drive_id) {
      const did = String(s.placement_drive_id);
      if (!byRecruitment.has(did)) {
        byRecruitment.set(did, { placement_drive_id: s.placement_drive_id, submissions: 0, accepted: 0, total_score: 0 });
      }
      const ra = byRecruitment.get(did);
      ra.submissions += 1;
      if (status === "ACCEPTED") ra.accepted += 1;
      ra.total_score += sc;
    }
  }

  const { problemWise, categoryWise, difficultyWise } = buildResultAnalyticsGroups(subs, problemMap);

  return {
    summary: {
      total_submissions: subs.length,
      accepted_submissions: acceptedCount,
      partially_accepted_submissions: partiallyAcceptedCount,
      failed_submissions: failedCount,
      pending_evaluations: pendingCount,
      average_score: subs.length > 0 ? Math.round((totalScore / subs.length) * 100) / 100 : 0,
    },
    student_wise: Array.from(byStudent.values()).map((st) => ({
      ...st,
      average_score: st.submissions > 0 ? Math.round((st.total_score / st.submissions) * 100) / 100 : 0,
    })),
    problem_wise: problemWise,
    category_wise: categoryWise,
    difficulty_wise: difficultyWise,
    assessment_wise: Array.from(byAssessment.values()).map((e) => ({
      ...e,
      average_score: e.submissions > 0 ? Math.round((e.total_score / e.submissions) * 100) / 100 : 0,
    })),
    recruitment_round_wise: Array.from(byRecruitment.values()).map((r) => ({
      ...r,
      average_score: r.submissions > 0 ? Math.round((r.total_score / r.submissions) * 100) / 100 : 0,
    })),
  };
}

export async function exportManagerCodingResultReport(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized managers can export coding result reports");
  }

  const filter = buildSubmissionListFilter(query, ctx);
  const subs =
    (await resolveQuery(
      tbl_coding_practice_submission.find(filter).sort({ createdAt: -1 }).limit(1000)
    )) || [];

  const rows = subs.map((s) => {
    const res = buildAuthoritativeCodingResult(s);
    return {
      result_id: res.result_id,
      submission_id: String(res.submission_id),
      submission_code: res.submission_code || "",
      student_id: String(res.student_id),
      problem_id: String(res.problem_id),
      language: res.language,
      submission_type: res.submission_type,
      result_status: res.result_status,
      total_score: res.total_score,
      max_marks: res.max_marks,
      percentage_score: res.percentage_score,
      passed_test_cases: res.passed_test_cases,
      total_test_cases: res.total_test_cases,
      runtime_ms: res.runtime_ms,
      memory_kb: res.memory_kb,
      evaluated_at: res.evaluated_at,
    };
  });

  const format = String(query.format || "json").toLowerCase();
  if (format === "csv") {
    const headers = [
      "result_id",
      "submission_id",
      "submission_code",
      "student_id",
      "problem_id",
      "language",
      "submission_type",
      "result_status",
      "total_score",
      "max_marks",
      "percentage_score",
      "passed_test_cases",
      "total_test_cases",
      "runtime_ms",
      "memory_kb",
      "evaluated_at",
    ];
    const csvLines = [
      headers.join(","),
      ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? "")).join(",")),
    ];
    return {
      format: "csv",
      exported_at: new Date(),
      total_rows: rows.length,
      csv: csvLines.join("\n"),
    };
  }

  return {
    format: "json",
    exported_at: new Date(),
    total_rows: rows.length,
    rows,
  };
}

export async function syncCodingResultToAssessment(submissionId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized managers can sync coding results to assessments");
  }

  const sub = await resolveQuery(
    tbl_coding_practice_submission.findById(toObjectId(submissionId, "submissionId"))
  );
  if (!sub) throw httpError(404, "Submission not found");
  if (!ctx.isAdmin && sub.institute_id && String(sub.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institute assessment sync denied");
  }
  if (!sub.exam_id || sub.submission_type !== "ASSESSMENT") {
    throw httpError(400, "Submission is not linked to an assessment");
  }

  const alreadySynced = Array.isArray(sub.evaluation_history)
    ? sub.evaluation_history.some((h) => h.reason === `SYNCED_ASSESSMENT:${sub.exam_id}`)
    : false;
  if (alreadySynced) {
    return {
      synced: false,
      duplicate_prevented: true,
      submission_id: sub._id,
      exam_id: sub.exam_id,
      score: Number(sub.score || 0),
    };
  }

  const result = buildAuthoritativeCodingResult(sub);
  if (Array.isArray(sub.evaluation_history) && typeof sub.save === "function") {
    sub.evaluation_history.push({
      verdict: sub.verdict,
      score: Number(sub.score || 0),
      evaluated_at: new Date(),
      evaluated_by: ctx.userId,
      reason: `SYNCED_ASSESSMENT:${sub.exam_id}`,
    });
    await sub.save();
  }

  return {
    synced: true,
    duplicate_prevented: false,
    submission_id: sub._id,
    exam_id: sub.exam_id,
    attempt_id: sub.attempt_id || null,
    authoritative_score: result.total_score,
    max_marks: result.max_marks,
    result_status: result.result_status,
  };
}

export async function syncCodingResultToRecruitment(submissionId, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized managers can sync coding results to recruitment rounds");
  }

  const sub = await resolveQuery(
    tbl_coding_practice_submission.findById(toObjectId(submissionId, "submissionId"))
  );
  if (!sub) throw httpError(404, "Submission not found");
  if (!ctx.isAdmin && sub.institute_id && String(sub.institute_id) !== String(ctx.instituteId)) {
    throw httpError(403, "Cross-institute recruitment sync denied");
  }
  if (!sub.placement_drive_id || sub.submission_type !== "RECRUITMENT_ROUND") {
    throw httpError(400, "Submission is not linked to a placement recruitment round");
  }

  const result = buildAuthoritativeCodingResult(sub);
  return {
    synced: true,
    auto_decision_applied: false, // Never auto-select/reject candidates outside recruitment rules
    submission_id: sub._id,
    placement_drive_id: sub.placement_drive_id,
    student_id: sub.student_id,
    authoritative_score: result.total_score,
    max_marks: result.max_marks,
    result_status: result.result_status,
    test_case_breakdown: result.test_case_breakdown,
  };
}

// ---------- S11-11 CODING PERFORMANCE ANALYTICS ----------

function resolveAnalyticsDateRange(query = {}) {
  const now = new Date();
  let dateFrom = query.date_from ? new Date(query.date_from) : null;
  let dateTo = query.date_to ? new Date(query.date_to) : null;

  if (dateFrom && Number.isNaN(dateFrom.getTime())) {
    throw httpError(400, "Invalid date_from query parameter");
  }
  if (dateTo && Number.isNaN(dateTo.getTime())) {
    throw httpError(400, "Invalid date_to query parameter");
  }

  const period = String(query.period || "").toLowerCase();
  if (!dateFrom && ["7d", "30d", "90d"].includes(period)) {
    const days = Number(period.replace("d", ""));
    dateFrom = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw httpError(400, "date_from cannot be after date_to");
  }
  return { dateFrom, dateTo };
}

function computeCodingStreak(subs = []) {
  const dayKeys = Array.from(
    new Set(
      subs
        .map((s) => s.createdAt)
        .filter(Boolean)
        .map((d) => new Date(d).toISOString().slice(0, 10))
    )
  ).sort((a, b) => (a > b ? -1 : 1));

  if (dayKeys.length === 0) return 0;
  let streak = 1;
  for (let i = 1; i < dayKeys.length; i += 1) {
    const prev = new Date(`${dayKeys[i - 1]}T00:00:00Z`).getTime();
    const curr = new Date(`${dayKeys[i]}T00:00:00Z`).getTime();
    if (prev - curr === 24 * 60 * 60 * 1000) {
      streak += 1;
    } else {
      break;
    }
  }
  return streak;
}

async function loadAnalyticsDataset(query = {}, ctx = {}, { studentOnly = false } = {}) {
  const { dateFrom, dateTo } = resolveAnalyticsDateRange(query);
  const filter = buildSubmissionListFilter(
    {
      ...query,
      date_from: dateFrom ? dateFrom.toISOString() : undefined,
      date_to: dateTo ? dateTo.toISOString() : undefined,
      student_id: studentOnly ? undefined : query.student_id,
    },
    studentOnly ? { ...ctx, isManager: false } : ctx
  );

  const rawSubs =
    (await resolveQuery(
      tbl_coding_practice_submission.find(filter).sort({ createdAt: -1 }).limit(2000)
    )) || [];

  const problemIds = Array.from(new Set(rawSubs.map((s) => String(s.problem_id)).filter(Boolean)));
  let problemDocs = [];
  if (problemIds.length > 0 && isModelActive(tbl_coding_problem, "find")) {
    problemDocs =
      (await resolveQuery(
        tbl_coding_problem
          .find({ _id: { $in: problemIds } })
          .select("title slug difficulty category_id category_name topic_name tags is_deleted status scope institute_id supported_languages")
      )) || [];
  }
  const problemMap = new Map(problemDocs.map((p) => [String(p._id), p]));

  const subs = rawSubs.filter((s) => {
    const p = problemMap.get(String(s.problem_id));
    if (query.difficulty && p && String(p.difficulty).toLowerCase() !== String(query.difficulty).toLowerCase()) {
      return false;
    }
    if (query.category_id && p && String(p.category_id) !== String(query.category_id)) {
      return false;
    }
    if (query.topic && p) {
      const tLower = String(query.topic).toLowerCase();
      const matchesTopic =
        String(p.topic_name || "").toLowerCase() === tLower ||
        (Array.isArray(p.tags) && p.tags.some((t) => String(t).toLowerCase() === tLower));
      if (!matchesTopic) return false;
    }
    return true;
  });

  return { subs, problemMap, dateFrom, dateTo };
}

function computeCoreCodingMetrics(subs = [], problemMap = new Map()) {
  const attemptedProblems = new Set();
  const solvedProblems = new Set();
  const partiallySolvedProblems = new Set();
  const langUsage = new Map();
  const contextBreakdown = {
    PRACTICE: { total_submissions: 0, unique_solved_set: new Set() },
    ASSESSMENT: { total_submissions: 0, unique_solved_set: new Set() },
    RECRUITMENT_ROUND: { total_submissions: 0, unique_solved_set: new Set() },
  };

  let successfulSubmissions = 0;
  let failedSubmissions = 0;
  let infraFailures = 0;

  const attemptsPerProblem = new Map();
  const firstAcceptedOrder = new Map();

  const chronological = [...subs].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  for (const s of chronological) {
    const pid = String(s.problem_id);
    const status = resolveAuthoritativeResultStatus(s);
    const ctxType = s.submission_type || "PRACTICE";
    if (!contextBreakdown[ctxType]) {
      contextBreakdown[ctxType] = { total_submissions: 0, unique_solved_set: new Set() };
    }
    contextBreakdown[ctxType].total_submissions += 1;

    attemptedProblems.add(pid);
    attemptsPerProblem.set(pid, (attemptsPerProblem.get(pid) || 0) + 1);

    const lang = s.language || "unknown";
    langUsage.set(lang, (langUsage.get(lang) || 0) + 1);

    if (status === "ACCEPTED") {
      successfulSubmissions += 1;
      solvedProblems.add(pid);
      contextBreakdown[ctxType].unique_solved_set.add(pid);
      if (!firstAcceptedOrder.has(pid)) {
        firstAcceptedOrder.set(pid, attemptsPerProblem.get(pid));
      }
    } else if (status === "PARTIALLY_ACCEPTED") {
      partiallySolvedProblems.add(pid);
      failedSubmissions += 1;
    } else if (status === "EVALUATION_FAILED") {
      infraFailures += 1;
    } else if (!["PENDING", "PROCESSING"].includes(status)) {
      failedSubmissions += 1;
    }
  }

  for (const pid of solvedProblems) {
    partiallySolvedProblems.delete(pid);
  }

  let totalAttemptsForSolved = 0;
  for (const pid of solvedProblems) {
    totalAttemptsForSolved += firstAcceptedOrder.get(pid) || 1;
  }
  const avgAttemptsPerSolved =
    solvedProblems.size > 0 ? Math.round((totalAttemptsForSolved / solvedProblems.size) * 100) / 100 : 0;

  let mostUsedLanguage = null;
  let maxLangCount = 0;
  for (const [lang, cnt] of langUsage.entries()) {
    if (cnt > maxLangCount) {
      maxLangCount = cnt;
      mostUsedLanguage = lang;
    }
  }

  const normalizedContext = {};
  for (const [k, v] of Object.entries(contextBreakdown)) {
    normalizedContext[k] = {
      total_submissions: v.total_submissions,
      unique_problems_solved: v.unique_solved_set.size,
    };
  }

  const { categoryWise, difficultyWise, topicWise } = buildResultAnalyticsGroups(subs, problemMap);

  return {
    total_problems_attempted: attemptedProblems.size,
    unique_problems_solved: solvedProblems.size,
    total_problems_solved: solvedProblems.size,
    total_problems_partially_solved: partiallySolvedProblems.size,
    total_successful_submissions: successfulSubmissions,
    total_failed_submissions: failedSubmissions,
    infrastructure_failures: infraFailures,
    total_submissions: subs.length,
    average_attempts_per_solved_problem: avgAttemptsPerSolved,
    overall_success_rate:
      subs.length > 0 ? Math.round((successfulSubmissions / subs.length) * 10000) / 100 : 0,
    current_streak_days: computeCodingStreak(subs),
    most_used_language: mostUsedLanguage,
    context_breakdown: normalizedContext,
    categoryWise,
    difficultyWise,
    topicWise,
    solvedSet: solvedProblems,
  };
}

export async function getStudentCodingOverview(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const { subs, problemMap, dateFrom } = await loadAnalyticsDataset(query, ctx, { studentOnly: true });
  const metrics = computeCoreCodingMetrics(subs, problemMap);

  // Previous-period comparison when period/dateFrom is provided
  let previousPeriodDelta = null;
  if (dateFrom) {
    const windowMs = Date.now() - dateFrom.getTime();
    if (windowMs > 0) {
      const prevFrom = new Date(dateFrom.getTime() - windowMs);
      const prevDataset = await loadAnalyticsDataset(
        { ...query, period: undefined, date_from: prevFrom.toISOString(), date_to: dateFrom.toISOString() },
        ctx,
        { studentOnly: true }
      );
      const prevMetrics = computeCoreCodingMetrics(prevDataset.subs, prevDataset.problemMap);
      previousPeriodDelta = {
        success_rate_delta: Math.round((metrics.overall_success_rate - prevMetrics.overall_success_rate) * 100) / 100,
        unique_solved_delta: metrics.unique_problems_solved - prevMetrics.unique_problems_solved,
        submissions_delta: metrics.total_submissions - prevMetrics.total_submissions,
      };
    }
  }

  // Strengths & weaknesses (explainable rules, minimum 2 attempts threshold)
  const eligibleCats = metrics.categoryWise.filter((c) => c.attempts >= 2);
  const sortedCats = [...eligibleCats].sort((a, b) => b.success_rate - a.success_rate);
  const eligibleDiffs = metrics.difficultyWise.filter((d) => d.attempt_count >= 2);
  const sortedDiffs = [...eligibleDiffs].sort((a, b) => b.success_rate - a.success_rate);

  return {
    summary: {
      total_problems_attempted: metrics.total_problems_attempted,
      unique_problems_solved: metrics.unique_problems_solved,
      total_problems_partially_solved: metrics.total_problems_partially_solved,
      total_successful_submissions: metrics.total_successful_submissions,
      total_failed_submissions: metrics.total_failed_submissions,
      total_submissions: metrics.total_submissions,
      average_attempts_per_solved_problem: metrics.average_attempts_per_solved_problem,
      overall_success_rate: metrics.overall_success_rate,
      current_streak_days: metrics.current_streak_days,
      most_used_language: metrics.most_used_language,
    },
    context_breakdown: metrics.context_breakdown,
    strengths_and_weaknesses: {
      insufficient_data: metrics.total_submissions < 3,
      strongest_categories: sortedCats.slice(0, 3),
      weakest_categories: sortedCats.filter((c) => c.success_rate < 60).slice(-3).reverse(),
      best_difficulty: sortedDiffs[0] || null,
      weakest_difficulty: sortedDiffs.length > 1 ? sortedDiffs[sortedDiffs.length - 1] : null,
      frequently_failed_topics: metrics.topicWise.filter((t) => t.attempts >= 2 && t.success_rate < 50),
      previous_period_delta: previousPeriodDelta,
    },
    recent_activity: subs.slice(0, 10).map((s) => ({
      submission_id: s._id,
      submission_code: s.submission_code || null,
      problem_id: s.problem_id,
      problem_title: problemMap.get(String(s.problem_id))?.title || "Coding Problem",
      language: s.language,
      submission_type: s.submission_type || "PRACTICE",
      result_status: resolveAuthoritativeResultStatus(s),
      score: Number(s.score || 0),
      createdAt: s.createdAt,
    })),
  };
}

export async function getStudentCodingDifficultyAnalytics(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const { subs, problemMap } = await loadAnalyticsDataset(query, ctx, { studentOnly: true });

  const levels = ["Easy", "Medium", "Hard"];
  const map = new Map();
  for (const lvl of levels) {
    map.set(lvl, {
      difficulty: lvl,
      attempted_set: new Set(),
      solved_set: new Set(),
      total_submissions: 0,
      accepted_submissions: 0,
      accepted_runtimes: [],
      attempts_to_solve: [],
      first_accepted_seen: new Set(),
      attempt_counter: new Map(),
      recent_statuses: [],
    });
  }

  const chronological = [...subs].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  for (const s of chronological) {
    const prob = problemMap.get(String(s.problem_id)) || {};
    const lvl = levels.includes(prob.difficulty) ? prob.difficulty : "Medium";
    const acc = map.get(lvl);
    const pid = String(s.problem_id);
    const status = resolveAuthoritativeResultStatus(s);

    acc.attempted_set.add(pid);
    acc.total_submissions += 1;
    acc.attempt_counter.set(pid, (acc.attempt_counter.get(pid) || 0) + 1);
    acc.recent_statuses.push(status);

    if (status === "ACCEPTED") {
      acc.accepted_submissions += 1;
      acc.solved_set.add(pid);
      if (Number(s.runtime_ms || 0) > 0) acc.accepted_runtimes.push(Number(s.runtime_ms));
      if (!acc.first_accepted_seen.has(pid)) {
        acc.first_accepted_seen.add(pid);
        acc.attempts_to_solve.push(acc.attempt_counter.get(pid));
      }
    }
  }

  return {
    difficulties: levels.map((lvl) => {
      const a = map.get(lvl);
      const avgRuntime =
        a.accepted_runtimes.length > 0
          ? Math.round((a.accepted_runtimes.reduce((x, y) => x + y, 0) / a.accepted_runtimes.length) * 100) / 100
          : null;
      const avgAttempts =
        a.attempts_to_solve.length > 0
          ? Math.round((a.attempts_to_solve.reduce((x, y) => x + y, 0) / a.attempts_to_solve.length) * 100) / 100
          : 0;
      const rate =
        a.total_submissions > 0
          ? Math.round((a.accepted_submissions / a.total_submissions) * 10000) / 100
          : 0;
      return {
        difficulty: lvl,
        problems_attempted: a.attempted_set.size,
        unique_problems_solved: a.solved_set.size,
        total_submissions: a.total_submissions,
        success_rate: rate,
        average_attempts_to_solve: avgAttempts,
        average_runtime_ms: avgRuntime,
        recent_trend: a.recent_statuses.slice(-5),
        needs_improvement: a.total_submissions >= 2 && rate < 60,
      };
    }),
  };
}

export async function getStudentCodingCategoryAnalytics(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const { subs, problemMap } = await loadAnalyticsDataset(query, ctx, { studentOnly: true });
  const { categoryWise, topicWise } = buildResultAnalyticsGroups(subs, problemMap);

  return {
    categories: categoryWise.map((c) => ({
      ...c,
      unique_problems_solved: c.problems_solved,
      unsolved_problem_count: Math.max(0, c.problems_attempted - c.problems_solved),
    })),
    topics: topicWise,
  };
}

export async function getStudentCodingLanguageAnalytics(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const { subs } = await loadAnalyticsDataset(query, ctx, { studentOnly: true });

  let langConfigs = [];
  if (isModelActive(tbl_coding_language_config, "find")) {
    langConfigs = (await resolveQuery(tbl_coding_language_config.find({}))) || [];
  }
  const configMap = new Map(langConfigs.map((l) => [String(l.language).toLowerCase(), l]));

  const byLang = new Map();
  for (const s of subs) {
    const lang = String(s.language || "unknown").toLowerCase();
    if (!byLang.has(lang)) {
      const cfg = configMap.get(lang);
      byLang.set(lang, {
        language: lang,
        display_name: cfg?.display_name || lang.toUpperCase(),
        is_active: cfg ? cfg.is_active !== false : false,
        total_submissions: 0,
        accepted_submissions: 0,
        solved_set: new Set(),
        runtimes: [],
      });
    }
    const acc = byLang.get(lang);
    acc.total_submissions += 1;
    if (resolveAuthoritativeResultStatus(s) === "ACCEPTED") {
      acc.accepted_submissions += 1;
      acc.solved_set.add(String(s.problem_id));
      if (Number(s.runtime_ms || 0) > 0) acc.runtimes.push(Number(s.runtime_ms));
    }
  }

  const languages = Array.from(byLang.values())
    .map((a) => ({
      language: a.language,
      display_name: a.display_name,
      is_active: a.is_active,
      total_submissions: a.total_submissions,
      unique_problems_solved: a.solved_set.size,
      success_rate:
        a.total_submissions > 0
          ? Math.round((a.accepted_submissions / a.total_submissions) * 10000) / 100
          : 0,
      avg_runtime_ms:
        a.runtimes.length > 0
          ? Math.round((a.runtimes.reduce((x, y) => x + y, 0) / a.runtimes.length) * 100) / 100
          : null,
    }))
    .sort((a, b) => b.total_submissions - a.total_submissions);

  return {
    most_used_language: languages[0]?.language || null,
    languages,
  };
}

export async function getStudentCodingTrendsAnalytics(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const { subs, problemMap } = await loadAnalyticsDataset(query, ctx, { studentOnly: true });

  const daily = new Map();
  for (const s of subs) {
    if (!s.createdAt) continue;
    const day = new Date(s.createdAt).toISOString().slice(0, 10);
    if (!daily.has(day)) {
      daily.set(day, {
        date: day,
        submissions: 0,
        accepted: 0,
        attempted_set: new Set(),
        solved_set: new Set(),
        difficulty_breakdown: { Easy: 0, Medium: 0, Hard: 0 },
      });
    }
    const acc = daily.get(day);
    acc.submissions += 1;
    acc.attempted_set.add(String(s.problem_id));
    const status = resolveAuthoritativeResultStatus(s);
    if (status === "ACCEPTED") {
      acc.accepted += 1;
      acc.solved_set.add(String(s.problem_id));
    }
    const diff = problemMap.get(String(s.problem_id))?.difficulty || "Medium";
    if (acc.difficulty_breakdown[diff] !== undefined) {
      acc.difficulty_breakdown[diff] += 1;
    }
  }

  const timeline = Array.from(daily.values())
    .sort((a, b) => (a.date > b.date ? 1 : -1))
    .map((d) => ({
      date: d.date,
      submissions: d.submissions,
      problems_attempted: d.attempted_set.size,
      unique_problems_solved: d.solved_set.size,
      success_rate: d.submissions > 0 ? Math.round((d.accepted / d.submissions) * 10000) / 100 : 0,
      difficulty_breakdown: d.difficulty_breakdown,
    }));

  return { timeline };
}

export async function getStudentCodingEfficiencyAnalytics(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const { subs } = await loadAnalyticsDataset(query, ctx, { studentOnly: true });

  const errorFrequencies = {
    COMPILATION_ERROR: 0,
    RUNTIME_ERROR: 0,
    WRONG_ANSWER: 0,
    PARTIALLY_ACCEPTED: 0,
    TIME_LIMIT_EXCEEDED: 0,
    MEMORY_LIMIT_EXCEEDED: 0,
  };
  let infrastructureFailures = 0;
  const acceptedRuntimes = [];
  const acceptedMemories = [];
  const problemFirstStatus = new Map();
  const attemptsBeforeSuccess = [];
  const attemptCounts = new Map();
  const solvedTracked = new Set();

  const chronological = [...subs].sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );

  for (const s of chronological) {
    const pid = String(s.problem_id);
    const status = resolveAuthoritativeResultStatus(s);
    attemptCounts.set(pid, (attemptCounts.get(pid) || 0) + 1);
    if (!problemFirstStatus.has(pid)) {
      problemFirstStatus.set(pid, status);
    }

    if (status === "ACCEPTED") {
      if (!solvedTracked.has(pid)) {
        solvedTracked.add(pid);
        attemptsBeforeSuccess.push(attemptCounts.get(pid));
      }
      if (Number(s.runtime_ms || 0) > 0) acceptedRuntimes.push(Number(s.runtime_ms));
      if (Number(s.memory_kb || 0) > 0) acceptedMemories.push(Number(s.memory_kb));
    } else if (status === "EVALUATION_FAILED") {
      infrastructureFailures += 1;
    } else if (errorFrequencies[status] !== undefined) {
      errorFrequencies[status] += 1;
    }
  }

  const firstAttemptSuccesses = Array.from(problemFirstStatus.values()).filter((v) => v === "ACCEPTED").length;
  const firstAttemptSuccessRate =
    problemFirstStatus.size > 0
      ? Math.round((firstAttemptSuccesses / problemFirstStatus.size) * 10000) / 100
      : 0;

  return {
    average_attempts_before_success:
      attemptsBeforeSuccess.length > 0
        ? Math.round((attemptsBeforeSuccess.reduce((a, b) => a + b, 0) / attemptsBeforeSuccess.length) * 100) / 100
        : 0,
    first_attempt_success_rate: firstAttemptSuccessRate,
    accepted_avg_runtime_ms:
      acceptedRuntimes.length > 0
        ? Math.round((acceptedRuntimes.reduce((a, b) => a + b, 0) / acceptedRuntimes.length) * 100) / 100
        : null,
    accepted_avg_memory_kb:
      acceptedMemories.length > 0
        ? Math.round((acceptedMemories.reduce((a, b) => a + b, 0) / acceptedMemories.length) * 100) / 100
        : null,
    error_frequencies: errorFrequencies,
    infrastructure_failures: infrastructureFailures,
  };
}

export async function getStudentCodingRecommendations(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  const { subs, problemMap } = await loadAnalyticsDataset(query, ctx, { studentOnly: true });
  const metrics = computeCoreCodingMetrics(subs, problemMap);

  const weakCategories = metrics.categoryWise
    .filter((c) => c.attempts >= 1 && c.success_rate < 60)
    .map((c) => c.category_name);

  // Suggest next difficulty progression
  const easyRate = metrics.difficultyWise.find((d) => d.difficulty === "Easy")?.success_rate ?? 0;
  const medRate = metrics.difficultyWise.find((d) => d.difficulty === "Medium")?.success_rate ?? 0;
  const targetDifficulty = easyRate < 60 ? "Easy" : medRate < 60 ? "Medium" : "Hard";

  const probFilter = {
    status: "PUBLISHED",
    is_deleted: { $ne: true },
  };
  if (!ctx.isAdmin) {
    probFilter.$or = [{ scope: "GLOBAL" }, { institute_id: ctx.instituteId }];
  }

  let candidateProblems = [];
  if (isModelActive(tbl_coding_problem, "find")) {
    candidateProblems =
      (await resolveQuery(
        tbl_coding_problem
          .find(probFilter)
          .select("title slug difficulty category_name topic_name supported_languages")
          .limit(50)
      )) || [];
  }

  const unsolved = candidateProblems.filter((p) => !metrics.solvedSet.has(String(p._id)));
  const prioritized = unsolved
    .map((p) => {
      let priority = 0;
      let reason = `Practice ${p.difficulty} problem`;
      if (weakCategories.includes(p.category_name)) {
        priority += 2;
        reason = `Strengthen weak category: ${p.category_name}`;
      }
      if (p.difficulty === targetDifficulty) {
        priority += 1;
      }
      return {
        problem_id: p._id,
        title: p.title,
        slug: p.slug,
        difficulty: p.difficulty,
        category_name: p.category_name || null,
        topic_name: p.topic_name || null,
        supported_languages: p.supported_languages || [],
        reason,
        priority,
      };
    })
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 6);

  return {
    insufficient_data: subs.length < 2,
    message:
      subs.length < 2
        ? "Attempt a few more coding problems to unlock personalized category and difficulty insights."
        : "Recommendations prioritized by your weak categories and difficulty progression.",
    target_difficulty: targetDifficulty,
    recommendations: prioritized,
  };
}

export async function getAdminCodingOverview(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isAdmin) {
    throw httpError(403, "Only Admins can view platform-wide coding analytics");
  }
  const { subs, problemMap } = await loadAnalyticsDataset(query, ctx, { studentOnly: false });
  const metrics = computeCoreCodingMetrics(subs, problemMap);
  const { timeline } = await getStudentCodingTrendsAnalyticsForList(subs, problemMap);

  return {
    summary: {
      total_problems_attempted: metrics.total_problems_attempted,
      unique_problems_solved: metrics.unique_problems_solved,
      total_submissions: metrics.total_submissions,
      overall_success_rate: metrics.overall_success_rate,
    },
    difficulty_wise: metrics.difficultyWise,
    category_wise: metrics.categoryWise,
    context_breakdown: metrics.context_breakdown,
    timeline,
  };
}

function getStudentCodingTrendsAnalyticsForList(subs = [], problemMap = new Map()) {
  const daily = new Map();
  for (const s of subs) {
    if (!s.createdAt) continue;
    const day = new Date(s.createdAt).toISOString().slice(0, 10);
    if (!daily.has(day)) {
      daily.set(day, { date: day, submissions: 0, accepted: 0 });
    }
    const acc = daily.get(day);
    acc.submissions += 1;
    if (resolveAuthoritativeResultStatus(s) === "ACCEPTED") acc.accepted += 1;
  }
  return {
    timeline: Array.from(daily.values())
      .sort((a, b) => (a.date > b.date ? 1 : -1))
      .map((d) => ({
        ...d,
        success_rate: d.submissions > 0 ? Math.round((d.accepted / d.submissions) * 10000) / 100 : 0,
      })),
  };
}

export async function getTpoCodingOverview(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized managers can view TPO coding analytics");
  }
  const { subs, problemMap } = await loadAnalyticsDataset(query, ctx, { studentOnly: false });
  const metrics = computeCoreCodingMetrics(subs, problemMap);

  const studentIds = Array.from(new Set(subs.map((s) => String(s.student_id)).filter(Boolean)));
  let studentDocs = [];
  if (studentIds.length > 0 && isModelActive(tbl_student, "find")) {
    studentDocs =
      (await resolveQuery(
        tbl_student
          .find({ _id: { $in: studentIds } })
          .select("student_name branch_id academic_batch institute_id")
      )) || [];
  }
  const studentMap = new Map(studentDocs.map((st) => [String(st._id), st]));

  const byBatch = new Map();
  const byStudent = new Map();
  for (const s of subs) {
    const st = studentMap.get(String(s.student_id)) || {};
    const batch = st.academic_batch || "Unspecified";
    if (!byBatch.has(batch)) {
      byBatch.set(batch, { batch, submissions: 0, accepted: 0, students_set: new Set() });
    }
    const bAcc = byBatch.get(batch);
    bAcc.submissions += 1;
    bAcc.students_set.add(String(s.student_id));
    const isAccepted = resolveAuthoritativeResultStatus(s) === "ACCEPTED";
    if (isAccepted) bAcc.accepted += 1;

    const sid = String(s.student_id);
    if (!byStudent.has(sid)) {
      byStudent.set(sid, {
        student_id: s.student_id,
        student_name: st.student_name || "Student",
        batch,
        submissions: 0,
        accepted: 0,
      });
    }
    const sAcc = byStudent.get(sid);
    sAcc.submissions += 1;
    if (isAccepted) sAcc.accepted += 1;
  }

  const studentsSummary = Array.from(byStudent.values()).map((st) => ({
    ...st,
    success_rate: st.submissions > 0 ? Math.round((st.accepted / st.submissions) * 10000) / 100 : 0,
  }));

  return {
    summary: {
      total_problems_attempted: metrics.total_problems_attempted,
      unique_problems_solved: metrics.unique_problems_solved,
      total_submissions: metrics.total_submissions,
      overall_success_rate: metrics.overall_success_rate,
    },
    context_breakdown: metrics.context_breakdown,
    batch_comparison: Array.from(byBatch.values()).map((b) => ({
      batch: b.batch,
      active_students: b.students_set.size,
      submissions: b.submissions,
      success_rate: b.submissions > 0 ? Math.round((b.accepted / b.submissions) * 10000) / 100 : 0,
    })),
    students_needing_practice: studentsSummary
      .filter((st) => st.submissions >= 2 && st.success_rate < 50)
      .slice(0, 20),
    category_wise: metrics.categoryWise,
    difficulty_wise: metrics.difficultyWise,
  };
}

export async function getFacultyCodingOverview(query = {}, actor = {}) {
  const ctx = await resolveActorContext(actor, {});
  if (!ctx.isManager) {
    throw httpError(403, "Only authorized faculty or managers can view faculty coding analytics");
  }
  // Reuse strictly institute-scoped TPO/manager dataset, optionally filtered by batch or branch
  const overview = await getTpoCodingOverview(query, actor);
  return {
    summary: overview.summary,
    category_wise: overview.category_wise,
    difficulty_wise: overview.difficulty_wise,
    batch_comparison: overview.batch_comparison,
    students_needing_practice: overview.students_needing_practice,
  };
}
