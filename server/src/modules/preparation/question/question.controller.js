import Question from "./question.model.js";
import { StatusCodes } from "http-status-codes";
import Subject from "../subject/subject.model.js";
import Company from "../../company/company.model.js";
import XLSX from "xlsx";
import fs from "fs";
import { generateStructured } from "../../aiIntegration/aiGateway.service.js";

export const QUESTION_LIFECYCLE_TRANSITIONS = Object.freeze({
  DRAFT: ["REVIEW", "ARCHIVED"],
  REVIEW: ["APPROVED", "DRAFT", "ARCHIVED"],
  APPROVED: ["PUBLISHED", "REVIEW", "ARCHIVED"],
  PUBLISHED: ["ARCHIVED", "DRAFT"],
  ARCHIVED: ["DRAFT"],
});

const STUDENT_PUBLISHED_FILTER = {
  is_active: true,
  $or: [{ lifecycle_status: "PUBLISHED" }, { lifecycle_status: { $exists: false } }],
};

function buildQuestionSnapshot(q, { version, updatedBy = null, changeNote = "" }) {
  return {
    version,
    question_text: q.question_text,
    options: Array.isArray(q.options) ? q.options.map((o) => ({ text: o.text, is_correct: Boolean(o.is_correct) })) : [],
    correct_option_index: q.correct_option_index,
    explanation: q.explanation || "",
    difficulty: q.difficulty || "medium",
    lifecycle_status: q.lifecycle_status || "PUBLISHED",
    updated_by: updatedBy,
    change_note: changeNote,
    snapshot_at: new Date(),
  };
}

// Admin: Create question
export const createQuestion = async (req, res) => {
  const payload = { ...req.body };
  const initialStatus = payload.lifecycle_status || "PUBLISHED";
  payload.lifecycle_status = initialStatus;
  if (payload.is_active === undefined) {
    payload.is_active = initialStatus === "PUBLISHED";
  }
  payload.version = 1;
  payload.version_history = [
    buildQuestionSnapshot(payload, {
      version: 1,
      updatedBy: req.user?.userId || null,
      changeNote: "Initial version",
    }),
  ];
  const question = await Question.create(payload);
  res.status(StatusCodes.CREATED).json({ question });
};

// Admin: Bulk upload questions
export const bulkUploadQuestions = async (req, res) => {
  const { questions } = req.body;
  if (!questions || !Array.isArray(questions) || questions.length === 0) {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: "No questions provided" });
  }
  const inserted = await Question.insertMany(questions);
  res.status(StatusCodes.CREATED).json({ msg: `${inserted.length} questions uploaded`, count: inserted.length });
};

// Admin: Get all questions (paginated)
export const getAllQuestions = async (req, res) => {
  const { subject_id, difficulty, company_name, is_previous_year, lifecycle_status, search, page = 1, limit = 20 } = req.query;
  const filter = {};
  if (subject_id) filter.subject_id = subject_id;
  if (difficulty) filter.difficulty = difficulty;
  if (lifecycle_status) filter.lifecycle_status = lifecycle_status;
  if (company_name) filter.company_name = { $regex: company_name, $options: "i" };
  if (is_previous_year === "true") filter.is_previous_year = true;
  if (search) filter.question_text = { $regex: search, $options: "i" };
  const skip = (Number(page) - 1) * Number(limit);
  const [questions, total, companies] = await Promise.all([
    Question.find(filter)
      .populate("subject_id", "name")
      .sort({ subject_id: 1, createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Question.countDocuments(filter),
    Question.distinct("company_name", { company_name: { $ne: "" } }),
  ]);
  res.status(StatusCodes.OK).json({
    questions,
    total,
    companies: companies.filter(Boolean),
    page: Number(page),
    totalPages: Math.ceil(total / Number(limit)),
  });
};

// Admin: Update question (creates immutable version snapshot on content/lifecycle change)
export const updateQuestion = async (req, res) => {
  const existing = await Question.findById(req.params.id);
  if (!existing) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Question not found" });

  const nextVersion = (existing.version || 1) + 1;
  Object.assign(existing, req.body);
  existing.version = nextVersion;
  existing.version_history = existing.version_history || [];
  existing.version_history.push(
    buildQuestionSnapshot(existing, {
      version: nextVersion,
      updatedBy: req.user?.userId || null,
      changeNote: req.body?.change_note || "Updated question",
    }),
  );

  await existing.save();
  res.status(StatusCodes.OK).json({ question: existing });
};

// Admin/ATC: Transition question lifecycle (DRAFT -> REVIEW -> APPROVED -> PUBLISHED -> ARCHIVED)
export const transitionQuestionLifecycle = async (req, res) => {
  const question = await Question.findById(req.params.id);
  if (!question) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Question not found" });

  const currentStatus = question.lifecycle_status || "PUBLISHED";
  const targetStatus = String(req.body?.lifecycle_status || "").toUpperCase();
  const allowed = QUESTION_LIFECYCLE_TRANSITIONS[currentStatus] || [];

  if (!allowed.includes(targetStatus)) {
    return res.status(StatusCodes.BAD_REQUEST).json({
      msg: `Invalid lifecycle transition from ${currentStatus} to ${targetStatus}`,
      allowedTransitions: allowed,
    });
  }

  const nextVersion = (question.version || 1) + 1;
  question.lifecycle_status = targetStatus;
  question.is_active = targetStatus === "PUBLISHED";
  question.version = nextVersion;

  if (req.body?.review_notes !== undefined) {
    question.review_notes = String(req.body.review_notes);
  }
  if (targetStatus === "APPROVED") {
    question.reviewed_by = req.user?.userId || null;
    question.reviewed_at = new Date();
  }
  if (targetStatus === "PUBLISHED") {
    question.published_by = req.user?.userId || null;
    question.published_at = new Date();
  }

  question.version_history = question.version_history || [];
  question.version_history.push(
    buildQuestionSnapshot(question, {
      version: nextVersion,
      updatedBy: req.user?.userId || null,
      changeNote: req.body?.change_note || `Lifecycle: ${currentStatus} -> ${targetStatus}`,
    }),
  );

  await question.save();
  res.status(StatusCodes.OK).json({ question });
};

// Admin/ATC: Get question version snapshots
export const getQuestionVersions = async (req, res) => {
  const question = await Question.findById(req.params.id).select(
    "version lifecycle_status version_history",
  );
  if (!question) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Question not found" });
  res.status(StatusCodes.OK).json({
    current_version: question.version || 1,
    lifecycle_status: question.lifecycle_status || "PUBLISHED",
    versions: question.version_history || [],
  });
};

// Admin: Delete question
export const deleteQuestion = async (req, res) => {
  const question = await Question.findByIdAndDelete(req.params.id);
  if (!question) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Question not found" });
  res.status(StatusCodes.OK).json({ msg: "Question deleted" });
};

// Student: Get practice questions for a subject
export const getPracticeQuestions = async (req, res) => {
  const { subjectId } = req.params;
  const { limit = 20, difficulty, page = 1 } = req.query;
  const filter = { subject_id: subjectId, ...STUDENT_PUBLISHED_FILTER };
  if (difficulty) filter.difficulty = difficulty;
  const skip = (Number(page) - 1) * Number(limit);
  const [questions, total] = await Promise.all([
    Question.find(filter).skip(skip).limit(Number(limit)),
    Question.countDocuments(filter),
  ]);
  res.status(StatusCodes.OK).json({ questions, total, page: Number(page), totalPages: Math.ceil(total / Number(limit)) });
};

// Student: Get previous year questions
export const getPreviousYearQuestions = async (req, res) => {
  const { company_name, year, difficulty, subject_id, category, page = 1, limit = 20 } = req.query;
  const filter = { is_previous_year: true, ...STUDENT_PUBLISHED_FILTER };
  if (company_name) filter.company_name = { $regex: company_name, $options: "i" };
  if (year) filter.year = Number(year);
  if (difficulty) filter.difficulty = difficulty;
  if (subject_id) filter.subject_id = subject_id;
  if (category) filter.category = category;
  
  const skip = (Number(page) - 1) * Number(limit);
  const [questions, total, companies, years] = await Promise.all([
    Question.find(filter).sort({ company_name: 1, year: -1 }).skip(skip).limit(Number(limit)),
    Question.countDocuments(filter),
    Question.distinct("company_name", { is_previous_year: true, ...STUDENT_PUBLISHED_FILTER, company_name: { $ne: "" } }),
    Question.distinct("year", { is_previous_year: true, ...STUDENT_PUBLISHED_FILTER, year: { $ne: null } }),
  ]);
  res.status(StatusCodes.OK).json({ questions, total, companies, years, page: Number(page), totalPages: Math.ceil(total / Number(limit)) });
};

// Student: Get previous year categories
export const getPreviousYearCategories = async (req, res) => {
  const { year } = req.query;
  const filter = { is_previous_year: true, ...STUDENT_PUBLISHED_FILTER };
  if (year) filter.year = Number(year);
  
  const categories = await Question.distinct("category", filter);
  res.status(StatusCodes.OK).json({ categories: categories.filter(Boolean) });
};

// Student: Get previous year subjects
export const getPreviousYearSubjects = async (req, res) => {
  const { year, category } = req.query;
  const filter = { is_previous_year: true, ...STUDENT_PUBLISHED_FILTER };
  if (year) filter.year = Number(year);
  if (category) filter.category = category;
  
  const subjectIds = await Question.distinct("subject_id", filter);
  const subjects = await Subject.find({ _id: { $in: subjectIds } }).select("name category");
  res.status(StatusCodes.OK).json({ subjects });
};

// Admin: Import questions from CSV/Excel
export const importQuestions = async (req, res) => {
  let filePath = null;
  try {
    if (!req.file) {
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Please upload an Excel file" });
    }

    filePath = req.file.path;
    const { subject_id: bodySubjectId, subject_ids: bodySubjectIdsRaw } = req.body;

    let bodySubjectIds = [];
    if (bodySubjectIdsRaw) {
      if (Array.isArray(bodySubjectIdsRaw)) {
        bodySubjectIds = bodySubjectIdsRaw;
      } else {
        bodySubjectIds = String(bodySubjectIdsRaw).split(",").map(id => id.trim()).filter(Boolean);
      }
    } else if (bodySubjectId) {
      bodySubjectIds = [bodySubjectId];
    }

    // Fetch all active subjects and companies for lookup
    const [allSubjects, allCompanies] = await Promise.all([
      Subject.find({ is_active: true }).select("name category"),
      Company.find({}).select("company_name"),
    ]);

    const fileBuffer = fs.readFileSync(filePath);
    const workbook = XLSX.read(fileBuffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(sheet, { defval: "" });

    if (data.length === 0) {
      if (filePath && fs.existsSync(filePath)) {
        try { fs.unlinkSync(filePath); } catch (_) {}
      }
      return res.status(StatusCodes.BAD_REQUEST).json({ msg: "The file is empty or has no data rows" });
    }

    const getField = (row, aliases) => {
      // First, look for an exact match
      for (const alias of aliases) {
        if (row[alias] !== undefined && row[alias] !== "") return row[alias];
      }
      
      // Fallback: look for keys that start with or are matches to a longer alias to avoid missing optional/renamed headers
      const rowKeys = Object.keys(row);
      for (const alias of aliases) {
        if (alias.length > 2) {
          const matchedKey = rowKeys.find(key => key.startsWith(alias) || alias.startsWith(key));
          if (matchedKey && row[matchedKey] !== undefined && row[matchedKey] !== "") {
            return row[matchedKey];
          }
        }
      }
      return null;
    };

    const selectedSubjects = allSubjects.filter(s => bodySubjectIds.includes(String(s._id)));

    const questions = [];
    const errors = [];

    for (let i = 0; i < data.length; i++) {
      const originalRow = data[i];
      // Normalize keys: trim, lowercase, remove non-alphanumeric characters
      const row = {};
      Object.keys(originalRow).forEach(key => {
        const normalizedKey = key.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
        row[normalizedKey] = typeof originalRow[key] === "string" ? originalRow[key].trim() : originalRow[key];
      });

      try {
        const questionText = getField(row, ["question", "questiontext", "questions", "q", "questiontext"]);
        const optionA = getField(row, ["optiona", "option1", "opta", "choice1", "a", "opt1"]);
        const optionB = getField(row, ["optionb", "option2", "optb", "choice2", "b", "opt2"]);
        const optionC = getField(row, ["optionc", "option3", "optc", "choice3", "c", "opt3"]);
        const optionD = getField(row, ["optiond", "option4", "optd", "choice4", "d", "opt4"]);
        const answer = getField(row, ["answer", "ans", "correctanswer", "correctoption", "correctoptionindex", "correct"]);
        const difficulty = getField(row, ["difficulty", "level", "difficultylevel", "diff"]) || "medium";
        const explanation = getField(row, ["explanation", "explain", "solution", "reason"]) || "";
        const companyName = getField(row, ["company", "companyname", "companyname"]) || "";
        const year = getField(row, ["year", "yr", "whichyearpaper", "paperyear", "yearpaper", "companyyear", "pyqyear"]);
        const isPreviousYearVal = getField(row, ["ispreviousyear", "previousyear", "pyq", "ispyq"]);
        const tagsVal = getField(row, ["tags", "tag"]);
        const excelSubjectName = getField(row, ["subject", "subjectname", "sub"]);
        const category = getField(row, ["category", "categoryname", "cat"]);

        // Validate basic fields
        if (!questionText || !optionA || !optionB || !optionC || !optionD || !answer) {
          const missingFields = [];
          if (!questionText) missingFields.push("Question Text");
          if (!optionA) missingFields.push("Option A");
          if (!optionB) missingFields.push("Option B");
          if (!optionC) missingFields.push("Option C");
          if (!optionD) missingFields.push("Option D");
          if (!answer) missingFields.push("Answer");
          errors.push({ row: i + 2, error: `Missing required fields: ${missingFields.join(", ")}` });
          continue;
        }

        // Determine subject_ids and validate subject & category
        let targetSubjectIds = [];
        let resolvedSubjectsList = [];

        if (excelSubjectName) {
          const matchedByName = allSubjects.find(s => s.name.toLowerCase() === excelSubjectName.toLowerCase());
          
          if (!matchedByName) {
            errors.push({ row: i + 2, error: `Subject '${excelSubjectName}' not found in database` });
            continue;
          }

          // Verify category if specified in Excel row
          if (category && matchedByName.category.toLowerCase() !== String(category).trim().toLowerCase()) {
            errors.push({ 
              row: i + 2, 
              error: `Subject '${excelSubjectName}' exists in database but under category '${matchedByName.category}', not '${category}'` 
            });
            continue;
          }

          // Verify if it mismatches with UI selected subjects
          if (bodySubjectIds.length > 0 && !bodySubjectIds.includes(String(matchedByName._id))) {
            errors.push({ 
              row: i + 2, 
              error: `Subject mismatch: Excel says '${excelSubjectName}' but it is not in your selected default subjects` 
            });
            continue;
          }

          targetSubjectIds = [matchedByName._id];
          resolvedSubjectsList = [matchedByName];
        } else {
          // If no subject name is specified in Excel, verify that Excel category (if present) matches UI selected subjects
          if (bodySubjectIds.length === 0) {
            errors.push({ row: i + 2, error: "Subject is required but not selected or specified in file" });
            continue;
          }

          if (category) {
            const catLower = String(category).trim().toLowerCase();
            const invalidSel = selectedSubjects.find(s => s.category.toLowerCase() !== catLower);
            if (invalidSel) {
              errors.push({ 
                row: i + 2, 
                error: `Category mismatch: Excel says category is '${category}' but selected subject '${invalidSel.name}' is under '${invalidSel.category}'` 
              });
              continue;
            }
          }

          targetSubjectIds = bodySubjectIds;
          resolvedSubjectsList = selectedSubjects;
        }

        if (targetSubjectIds.length === 0) {
          errors.push({ row: i + 2, error: "Subject is required but not selected or specified in file" });
          continue;
        }

        // Parse correct answer
        let correct_option_index = -1;
        const answerStr = String(answer).trim().toLowerCase();
        if (["a", "1", "option a", "option 1"].includes(answerStr)) {
          correct_option_index = 0;
        } else if (["b", "2", "option b", "option 2"].includes(answerStr)) {
          correct_option_index = 1;
        } else if (["c", "3", "option c", "option 3"].includes(answerStr)) {
          correct_option_index = 2;
        } else if (["d", "4", "option d", "option 4"].includes(answerStr)) {
          correct_option_index = 3;
        } else {
          // Fallback: match by option text
          if (answerStr === String(optionA).trim().toLowerCase()) correct_option_index = 0;
          else if (answerStr === String(optionB).trim().toLowerCase()) correct_option_index = 1;
          else if (answerStr === String(optionC).trim().toLowerCase()) correct_option_index = 2;
          else if (answerStr === String(optionD).trim().toLowerCase()) correct_option_index = 3;
        }

        if (correct_option_index === -1) {
          errors.push({ row: i + 2, error: `Invalid answer: '${answer}'. Must be A/B/C/D, 1/2/3/4, or match option text` });
          continue;
        }

        // Validate difficulty
        const diffLower = difficulty.toLowerCase();
        if (!["easy", "medium", "hard"].includes(diffLower)) {
          errors.push({ row: i + 2, error: `Invalid difficulty: '${difficulty}'. Must be easy, medium, or hard` });
          continue;
        }

        // Resolve company_id if companyName provided
        let company_id = null;
        if (companyName) {
          const matchedCompany = allCompanies.find(c => c.company_name.toLowerCase() === companyName.toLowerCase());
          if (matchedCompany) {
            company_id = matchedCompany._id;
          }
        }

        // Parse is_previous_year
        let is_previous_year = false;
        if (isPreviousYearVal) {
          const pyqStr = String(isPreviousYearVal).trim().toLowerCase();
          if (["yes", "true", "1", "y"].includes(pyqStr)) {
            is_previous_year = true;
          }
        }

        // Parse year
        let finalYear = null;
        if (year) {
          const yrNum = Number(year);
          if (!isNaN(yrNum)) {
            finalYear = yrNum;
          }
        }

        // Parse tags
        let tags = [];
        if (tagsVal) {
          tags = String(tagsVal).split(",").map(t => t.trim()).filter(t => t);
        }

        const options = [
          { text: String(optionA), is_correct: correct_option_index === 0 },
          { text: String(optionB), is_correct: correct_option_index === 1 },
          { text: String(optionC), is_correct: correct_option_index === 2 },
          { text: String(optionD), is_correct: correct_option_index === 3 },
        ];

        targetSubjectIds.forEach(subId => {
          const resolvedSub = resolvedSubjectsList.find(s => String(s._id) === String(subId));
          const finalCategory = category ? String(category).trim().toLowerCase() : (resolvedSub ? resolvedSub.category : "");

          questions.push({
            subject_id: subId,
            category: finalCategory,
            company_id,
            company_name: String(companyName),
            year: finalYear,
            question_text: String(questionText),
            options,
            correct_option_index,
            explanation: String(explanation),
            difficulty: diffLower,
            tags,
            is_previous_year,
            is_active: true
          });
        });
      } catch (err) {
        errors.push({ row: i + 2, error: err.message });
      }
    }

    let inserted = [];
    if (questions.length > 0) {
      try {
        inserted = await Question.insertMany(questions, { ordered: false });
      } catch (insertErr) {
        if (insertErr.insertedDocs) {
          inserted = insertErr.insertedDocs;
        }
        console.error("[Import] insertMany error:", insertErr.message);
        if (inserted.length === 0) {
          if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
          return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Failed to save questions: " + insertErr.message });
        }
      }
    }

    if (filePath && fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath); } catch (_) {}
    }

    res.status(StatusCodes.CREATED).json({
      msg: `${inserted.length} questions imported successfully`,
      uploaded: inserted.length,
      total: data.length,
      skipped: errors.length,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (error) {
    console.error("[Import] unexpected error:", error);
    if (filePath && fs.existsSync(filePath)) {
      try { fs.unlinkSync(filePath); } catch (_) {}
    }
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ msg: error.message });
  }
};

// Admin: Bulk delete questions
export const bulkDeleteQuestions = async (req, res) => {
  const { ids } = req.body;
  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: "No question IDs provided" });
  }
  const result = await Question.deleteMany({ _id: { $in: ids } });
  res.status(StatusCodes.OK).json({ msg: `${result.deletedCount} questions deleted`, count: result.deletedCount });
};

// Admin / Coordinator: AI-assisted draft question generation (never auto-published per BR-017)
export const aiGeneratePracticeQuestions = async (req, res) => {
  const {
    subject_id,
    topic = "General",
    difficulty = "medium",
    question_type = "mcq_single",
    question_count = 5,
  } = req.body || {};

  if (!subject_id) {
    return res.status(StatusCodes.BAD_REQUEST).json({ success: false, msg: "subject_id is required" });
  }
  const count = Math.min(20, Math.max(1, Number(question_count) || 5));
  const diff = ["easy", "medium", "hard"].includes(String(difficulty).toLowerCase())
    ? String(difficulty).toLowerCase()
    : "medium";
  const subject = await Subject.findById(subject_id).select("name category").lean();
  const subjectName = subject?.name || "Subject";

  let generated = [];
  let aiSource = "deterministic_fallback";
  try {
    const aiRes = await generateStructured({
      actor: req.user,
      featureKey: "AI_PRACTICE_QUESTION_GENERATOR",
      message: `Generate ${count} ${diff} ${question_type} practice questions for ${subjectName} on topic ${topic}. Return JSON object with "questions" array containing question_text, options (4 strings), correct_option_index (0-3), explanation.`,
      requiredKeys: ["questions"],
    });
    const parsed = Array.isArray(aiRes?.parsed?.questions)
      ? aiRes.parsed.questions
      : Array.isArray(aiRes?.data?.questions)
      ? aiRes.data.questions
      : null;
    if (parsed && parsed.length > 0) {
      generated = parsed.slice(0, count);
      aiSource = "ai_gateway";
    }
  } catch {
    // Fallback to structured draft templates when external AI provider is unconfigured
  }

  if (generated.length === 0) {
    generated = Array.from({ length: count }, (_, idx) => ({
      question_text: `[AI Draft ${idx + 1}] (${subjectName} - ${topic}): Practice question #${idx + 1} (${diff})`,
      options: ["Option A", "Option B", "Option C", "Option D"],
      correct_option_index: 0,
      explanation: `Draft explanation for ${topic} (${diff}). Review and refine before publishing.`,
    }));
  }

  const docs = generated.map((item) => {
    const rawOptions = Array.isArray(item.options) && item.options.length >= 2
      ? item.options
      : ["Option A", "Option B", "Option C", "Option D"];
    const correctIdx = Math.min(
      Math.max(0, Number(item.correct_option_index) || 0),
      rawOptions.length - 1,
    );
    const formattedOptions = rawOptions.map((opt, i) => ({
      text: typeof opt === "string" ? opt : String(opt?.text || `Option ${i + 1}`),
      is_correct: i === correctIdx,
    }));

    const payload = {
      subject_id,
      category: subject?.category || "",
      question_type,
      question_text: String(item.question_text || "").trim(),
      options: formattedOptions,
      correct_option_index: correctIdx,
      explanation: String(item.explanation || ""),
      difficulty: diff,
      tags: ["ai-generated", String(topic).toLowerCase()],
      lifecycle_status: "DRAFT",
      is_active: false,
      version: 1,
    };
    payload.version_history = [
      buildQuestionSnapshot(payload, {
        version: 1,
        updatedBy: req.user?.userId || null,
        changeNote: `AI generated draft (${aiSource})`,
      }),
    ];
    return payload;
  });

  const inserted = await Question.insertMany(docs);
  res.status(StatusCodes.CREATED).json({
    success: true,
    msg: `${inserted.length} AI draft questions generated for review`,
    source: aiSource,
    count: inserted.length,
    questions: inserted,
  });
};
