import { CODING_LANGUAGE_OPTIONS } from "./codingRound.js";

export const PROBLEM_DIFFICULTIES = ["Easy", "Medium", "Hard"];
export const CODING_DIFFICULTY_LEVELS = Object.freeze([
  { slug: "easy", name: "Easy", display_order: 1 },
  { slug: "medium", name: "Medium", display_order: 2 },
  { slug: "hard", name: "Hard", display_order: 3 },
]);
export const PROBLEM_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"];

export function filterTopicsByCategory(categories = [], categoryId = "") {
  const list = Array.isArray(categories) ? categories : [];
  return list.filter(
    (c) =>
      c.type === "TOPIC" &&
      (!categoryId || String(c.parent_category_id || "") === String(categoryId))
  );
}

export function filterSubtopicsByTopic(categories = [], topicId = "") {
  const list = Array.isArray(categories) ? categories : [];
  return list.filter(
    (c) =>
      c.type === "SUBTOPIC" &&
      (!topicId || String(c.parent_category_id || "") === String(topicId))
  );
}

export function buildProblemSlug(title = "") {
  return String(title || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function validateProblemForm(form = {}) {
  const title = String(form.title || "").trim();
  if (!title || title.length > 200) {
    return { valid: false, error: "Problem title must be between 1 and 200 characters." };
  }
  const slug = buildProblemSlug(form.slug || title);
  if (!slug) {
    return { valid: false, error: "A valid unique problem slug/identifier is required." };
  }
  const description = String(form.description || "").trim();
  const statement = String(form.statement || "").trim();
  if (!description || !statement) {
    return { valid: false, error: "Problem description and statement are required." };
  }
  const langs = Array.isArray(form.supported_languages) ? form.supported_languages : [];
  if (langs.length === 0) {
    return { valid: false, error: "Select at least one supported programming language." };
  }
  const allowedValues = new Set(CODING_LANGUAGE_OPTIONS.map((o) => o.value));
  for (const lang of langs) {
    if (!allowedValues.has(lang)) {
      return { valid: false, error: `Unsupported programming language: ${lang}` };
    }
  }
  return { valid: true, slug };
}

export function getStarterCodeForLanguage(problem = {}, language = "python") {
  const list = Array.isArray(problem?.starter_code) ? problem.starter_code : [];
  const found = list.find(
    (s) => String(s.language || "").toLowerCase() === String(language || "").toLowerCase() && s.is_active !== false
  );
  if (found) {
    return [found.import_statements, found.starter_code || found.boilerplate_code]
      .filter(Boolean)
      .join("\n\n");
  }
  return "";
}

export function getDifficultyBadgeClass(difficulty = "Medium") {
  const d = String(difficulty || "Medium").toLowerCase();
  if (d === "easy") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (d === "hard") return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-amber-50 text-amber-700 border-amber-200";
}

export function getStatusBadgeClass(status = "DRAFT") {
  const s = String(status || "DRAFT").toUpperCase();
  if (s === "PUBLISHED") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (s === "ARCHIVED") return "bg-slate-100 text-slate-600 border-slate-300";
  return "bg-amber-50 text-amber-700 border-amber-200";
}

export function sanitizeRichTextHtml(raw = "") {
  return String(raw || "")
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<object[\s\S]*?>[\s\S]*?<\/object>/gi, "")
    .replace(/<embed[\s\S]*?>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

export function validateSampleExample(example = {}, requireOutput = true) {
  const output = String(example?.output ?? "");
  if (requireOutput && !output.trim()) {
    return { valid: false, error: "Sample output is required." };
  }
  const order = Number(example?.order ?? 1);
  if (!Number.isInteger(order) || order < 1) {
    return { valid: false, error: "Example order must be a positive integer." };
  }
  return { valid: true };
}

export function validateStructuredConstraint(expr = "", isNumericRange = false) {
  const clean = String(expr || "").trim();
  if (!clean) return { valid: false, error: "Constraint expression cannot be empty." };
  if (isNumericRange) {
    const match = clean.match(/^\s*(-?\d+(?:\.\d+)?)\s*<=?\s*[A-Za-z_][A-Za-z0-9_[\]]*\s*<=?\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (!match) {
      return { valid: false, error: "Numeric range must look like '1 <= N <= 100000'." };
    }
    if (Number(match[1]) > Number(match[2])) {
      return { valid: false, error: "Lower bound cannot exceed upper bound." };
    }
  }
  return { valid: true };
}
