import MockTest from "./mocktest.model.js";
import Question from "../question/question.model.js";
import TestAttempt from "./testattempt.model.js";
import StudentProgress from "../progress/studentprogress.model.js";
import { StatusCodes } from "http-status-codes";
import mongoose from "mongoose";
import { CANONICAL_ROLES, normalizeRole } from "../../../rbac/roleRegistry.js";
import { enforceResourceScope } from "../../../rbac/rbac.service.js";
import { recordAuditLog } from "../../audit/audit.service.js";

const CLIENT_FORBIDDEN_GRADING_FIELDS = [
  "is_correct",
  "isCorrect",
  "score",
  "marks",
  "marks_obtained",
  "correct_answers",
  "wrong_answers",
  "skipped",
  "accuracy",
  "max_score",
  "passed",
  "status",
  "correctAnswer",
  "correct_option_index",
  "explanation",
  "evaluated_by",
  "evaluation_status",
];

function findTamperedGradingFields(body = {}) {
  const found = [];
  if (body && typeof body === "object") {
    for (const key of CLIENT_FORBIDDEN_GRADING_FIELDS) {
      if (body[key] !== undefined) found.push(key);
    }
    if (Array.isArray(body.answers)) {
      for (const ans of body.answers) {
        if (!ans || typeof ans !== "object") continue;
        for (const key of CLIENT_FORBIDDEN_GRADING_FIELDS) {
          if (ans[key] !== undefined) found.push(`answers[].${key}`);
        }
      }
    }
  }
  return [...new Set(found)];
}

function buildStudentAttemptDto(attempt, { includeGrading = true } = {}) {
  const obj = typeof attempt.toObject === "function" ? attempt.toObject() : { ...attempt };
  if (!includeGrading) {
    delete obj.score;
    delete obj.accuracy;
    delete obj.correct_answers;
    delete obj.wrong_answers;
    delete obj.skipped;
    if (Array.isArray(obj.answers)) {
      obj.answers = obj.answers.map((a) => ({
        question_id: a.question_id,
        selected_option: a.selected_option,
        time_spent_seconds: a.time_spent_seconds || 0,
      }));
    }
  }
  return obj;
}

// Admin: Create mock test
export const createMockTest = async (req, res) => {
  const mockTest = await MockTest.create(req.body);
  res.status(StatusCodes.CREATED).json({ mockTest });
};

// Admin: Get all mock tests
export const getAllMockTests = async (req, res) => {
  const { test_type, search } = req.query;
  const filter = {};
  if (test_type) filter.test_type = test_type;
  if (search) filter.title = { $regex: search, $options: "i" };
  const mockTests = await MockTest.find(filter)
    .populate("subject_id", "name")
    .sort({ createdAt: -1 });
  res.status(StatusCodes.OK).json({ mockTests });
};

// Admin: Update mock test
export const updateMockTest = async (req, res) => {
  const mockTest = await MockTest.findByIdAndUpdate(req.params.id, req.body, { new: true });
  if (!mockTest) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Mock test not found" });
  res.status(StatusCodes.OK).json({ mockTest });
};

// Admin: Delete mock test
export const deleteMockTest = async (req, res) => {
  const mockTest = await MockTest.findByIdAndDelete(req.params.id);
  if (!mockTest) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Mock test not found" });
  res.status(StatusCodes.OK).json({ msg: "Mock test deleted" });
};

// Student: Get active mock tests
export const getActiveMockTests = async (req, res) => {
  const { test_type, company_name, subject_id } = req.query;
  const filter = { is_active: true };
  if (test_type) filter.test_type = test_type;
  if (company_name) filter.company_name = { $regex: company_name, $options: "i" };
  if (subject_id) filter.subject_id = subject_id;
  const mockTests = await MockTest.find(filter)
    .populate("subject_id", "name")
    .sort({ createdAt: -1 });
  res.status(StatusCodes.OK).json({ mockTests });
};

// Helper: Sanitize question for student-facing test start (never leak answers or explanations)
const sanitizeQuestionsForStudent = (questions) => {
  if (!Array.isArray(questions)) return [];
  return questions.map((q) => {
    const obj = typeof q.toObject === "function" ? q.toObject() : { ...q };
    delete obj.correct_option_index;
    delete obj.explanation;
    if (Array.isArray(obj.options)) {
      obj.options = obj.options.map((opt) => ({
        _id: opt._id,
        text: opt.text,
      }));
    }
    return obj;
  });
};

function resolveAttemptExpiry(attempt, durationMinutes = 30) {
  if (attempt?.expires_at) return new Date(attempt.expires_at);
  const startedMs = new Date(attempt?.started_at || Date.now()).getTime();
  return new Date(startedMs + durationMinutes * 60 * 1000);
}

export async function finalizeMockTestAttempt({
  attempt,
  answers = null,
  submissionReason = "manual",
  now = new Date(),
}) {
  const mockTest = await MockTest.findById(attempt.mock_test_id);
  const durationMinutes = mockTest?.duration_minutes || 30;
  const marksPerQuestion = mockTest?.marks_per_question || 1;
  const negativeMarkValue = mockTest?.negative_marking ? (mockTest.negative_mark_value ?? 0.25) : 0;

  const elapsedSeconds = Math.max(
    0,
    Math.floor((now.getTime() - new Date(attempt.started_at || now).getTime()) / 1000),
  );
  const finalTimeTaken = Math.min(elapsedSeconds, durationMinutes * 60);

  const questionIds = (attempt.answers || []).map((a) => a.question_id);
  const dbQuestions = await Question.find({ _id: { $in: questionIds } });
  const questionMap = new Map(dbQuestions.map((q) => [q._id.toString(), q]));

  let correct = 0, wrong = 0, skipped = 0, score = 0;

  const updatedAnswers = (attempt.answers || []).map((a) => {
    const qIdStr = a.question_id.toString();
    const dbQ = questionMap.get(qIdStr);
    const submitted = Array.isArray(answers)
      ? answers.find((s) => (s?.question_id?.toString() || s?.question_id) === qIdStr)
      : null;

    let selectedOpt = -1;
    let timeSpent = a.time_spent_seconds || 0;
    const baseObj = typeof a.toObject === "function" ? a.toObject() : { ...a };

    if (submitted) {
      if (submitted.selected_option !== undefined && submitted.selected_option !== null) {
        selectedOpt = Number(submitted.selected_option);
      } else if (submitted.selected_option_index !== undefined && submitted.selected_option_index !== null) {
        selectedOpt = Number(submitted.selected_option_index);
      }
      if (submitted.time_spent_seconds) timeSpent = Math.max(0, Number(submitted.time_spent_seconds) || 0);
    } else if (a.selected_option !== undefined && a.selected_option !== null && a.selected_option !== -1) {
      selectedOpt = a.selected_option;
    }

    if (
      !Number.isInteger(selectedOpt) ||
      selectedOpt < 0 ||
      !dbQ ||
      !Array.isArray(dbQ.options) ||
      selectedOpt >= dbQ.options.length
    ) {
      skipped++;
      return {
        ...baseObj,
        selected_option: -1,
        is_correct: false,
        is_skipped: true,
        time_spent_seconds: timeSpent,
      };
    }

    const isCorrect = selectedOpt === dbQ.correct_option_index;
    if (isCorrect) {
      correct++;
      score += marksPerQuestion;
    } else {
      wrong++;
      score -= negativeMarkValue;
    }

    return {
      ...baseObj,
      selected_option: selectedOpt,
      is_correct: isCorrect,
      is_skipped: false,
      time_spent_seconds: timeSpent,
    };
  });

  const accuracy = attempt.total_questions > 0 ? Math.round((correct / (correct + wrong || 1)) * 100) : 0;
  const evalStatus = mockTest?.evaluation_mode === "manual" ? "pending" : "evaluated";
  const finalScore = mockTest?.evaluation_mode === "manual" ? 0 : Math.max(score, 0);

  const finalizedAttempt = await TestAttempt.findOneAndUpdate(
    { _id: attempt._id, student_id: attempt.student_id, status: "in_progress" },
    {
      $set: {
        answers: updatedAnswers,
        correct_answers: correct,
        wrong_answers: wrong,
        skipped,
        score: finalScore,
        accuracy,
        time_taken_seconds: finalTimeTaken,
        status: "completed",
        evaluation_status: evalStatus,
        auto_submitted: submissionReason !== "manual",
        submission_reason: submissionReason,
        completed_at: now,
      },
    },
    { new: true },
  );

  if (!finalizedAttempt) {
    return { finalized: false, attempt: null, mockTest };
  }

  await updateStudentProgress(attempt.student_id, finalizedAttempt);
  return { finalized: true, attempt: finalizedAttempt, mockTest, evalStatus };
}

// Student: Start mock test
export const startMockTest = async (req, res) => {
  const { id } = req.params;
  const studentId = req.user.userId;
  const mockTest = await MockTest.findById(id);
  if (!mockTest) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Mock test not found" });

  const now = new Date();
  if (mockTest.available_from && now < new Date(mockTest.available_from)) {
    return res.status(StatusCodes.FORBIDDEN).json({
      msg: "This assessment is not yet open",
      code: "ASSESSMENT_NOT_STARTED",
    });
  }
  if (mockTest.available_until && now > new Date(mockTest.available_until)) {
    return res.status(StatusCodes.FORBIDDEN).json({
      msg: "The start deadline for this assessment has passed",
      code: "START_DEADLINE_PASSED",
    });
  }

  const durationMinutes = mockTest.duration_minutes || 30;

  // Check for existing in-progress attempt
  const existing = await TestAttempt.findOne({ student_id: studentId, mock_test_id: id, status: "in_progress" });
  if (existing) {
    const expiresAt = resolveAttemptExpiry(existing, durationMinutes);
    if (now >= expiresAt) {
      const autoRes = await finalizeMockTestAttempt({
        attempt: existing,
        submissionReason: "timeout",
        now,
      });
      return res.status(StatusCodes.OK).json({
        attempt: buildStudentAttemptDto(autoRes.attempt || existing, { includeGrading: true }),
        questions: [],
        resumed: true,
        expired: true,
        remaining_seconds: 0,
      });
    }

    const questionIds = existing.answers.map((a) => a.question_id);
    const questions = await Question.find({ _id: { $in: questionIds } });
    const remaining_seconds = Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));

    // Sanitize questions so correct answers are not leaked on resume
    const sanitizedQuestions = sanitizeQuestionsForStudent(questions);
    return res.status(StatusCodes.OK).json({
      attempt: buildStudentAttemptDto(existing, { includeGrading: false }),
      questions: sanitizedQuestions,
      resumed: true,
      remaining_seconds,
      last_question_index: existing.last_question_index || 0,
    });
  }

  // Enforce attempt limit if configured (> 0)
  if (Number(mockTest.max_attempts) > 0) {
    const completedCount = await TestAttempt.countDocuments({
      student_id: studentId,
      mock_test_id: id,
      status: "completed",
    });
    if (completedCount >= Number(mockTest.max_attempts)) {
      return res.status(StatusCodes.FORBIDDEN).json({
        msg: `Attempt limit (${mockTest.max_attempts}) reached for this mock test`,
        code: "ATTEMPT_LIMIT_REACHED",
      });
    }
  }

  // Get questions
  let questions;
  if (mockTest.questions && mockTest.questions.length > 0) {
    questions = await Question.find({ _id: { $in: mockTest.questions } });
  } else {
    const filter = { is_active: true };
    if (mockTest.subject_id) filter.subject_id = mockTest.subject_id;
    if (mockTest.company_name) filter.company_name = mockTest.company_name;
    questions = await Question.aggregate([{ $match: filter }, { $sample: { size: mockTest.total_questions } }]);
  }

  if (mockTest.randomize_questions) {
    questions = questions.sort(() => Math.random() - 0.5);
  }

  const startedAt = now;
  const expiresAt = new Date(startedAt.getTime() + durationMinutes * 60 * 1000);

  const attempt = await TestAttempt.create({
    student_id: studentId,
    test_type: "mock_test",
    mock_test_id: id,
    subject_id: mockTest.subject_id,
    total_questions: questions.length,
    max_score: questions.length * (mockTest.marks_per_question || 1),
    started_at: startedAt,
    expires_at: expiresAt,
    answers: questions.map((q) => ({ question_id: q._id, selected_option: -1 })),
  });

  await MockTest.findByIdAndUpdate(id, { $inc: { attempts_count: 1 } });

  // Sanitize questions so correct answers are not exposed in initial test load
  const sanitizedQuestions = sanitizeQuestionsForStudent(questions);

  res.status(StatusCodes.CREATED).json({
    attempt: buildStudentAttemptDto(attempt, { includeGrading: false }),
    questions: sanitizedQuestions,
    remaining_seconds: durationMinutes * 60,
    last_question_index: 0,
  });
};

// Student: Save attempt progress (autosave + stale-write guard + expiry enforcement)
export const saveAttemptProgress = async (req, res) => {
  const { attemptId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid attempt ID" });
  }
  const tampered = findTamperedGradingFields(req.body);
  if (tampered.length > 0) {
    return res.status(StatusCodes.FORBIDDEN).json({
      msg: `Client-provided grading fields are forbidden: ${tampered.join(", ")}`,
      code: "GRADING_TAMPER_BLOCKED",
    });
  }
  const { answers, last_question_index } = req.body;
  const attempt = await TestAttempt.findById(attemptId);
  if (!attempt) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Attempt not found" });
  if (attempt.student_id.toString() !== req.user.userId) {
    return res.status(StatusCodes.FORBIDDEN).json({ msg: "Unauthorized" });
  }
  if (attempt.status === "completed") {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Attempt already completed" });
  }

  const now = new Date();
  const mockTest = await MockTest.findById(attempt.mock_test_id);
  const expiresAt = resolveAttemptExpiry(attempt, mockTest?.duration_minutes || 30);
  if (now >= expiresAt) {
    const autoRes = await finalizeMockTestAttempt({
      attempt,
      submissionReason: "timeout",
      now,
    });
    return res.status(StatusCodes.CONFLICT).json({
      msg: "Attempt time expired and was auto-submitted",
      code: "ATTEMPT_EXPIRED",
      attempt: autoRes.attempt ? buildStudentAttemptDto(autoRes.attempt, { includeGrading: true }) : null,
    });
  }

  const allowedQIds = new Set(attempt.answers.map((a) => a.question_id.toString()));
  if (Array.isArray(answers)) {
    const answerMap = new Map();
    for (const ans of answers) {
      const qId = ans.question_id?.toString();
      if (qId && !allowedQIds.has(qId)) {
        return res.status(StatusCodes.BAD_REQUEST).json({
          msg: `Question ${qId} does not belong to this attempt`,
          code: "INVALID_QUESTION_ID",
        });
      }
      const rawSel =
        ans.selected_option !== undefined
          ? ans.selected_option
          : ans.selected_option_index;
      const parsedSel =
        rawSel !== undefined && rawSel !== null ? Number(rawSel) : -1;
      const safeSel = Number.isInteger(parsedSel) && parsedSel >= -1 ? parsedSel : -1;
      if (qId) {
        answerMap.set(qId, {
          selected_option: safeSel,
          time_spent_seconds: Math.max(0, Number(ans.time_spent_seconds) || 0),
          marked_for_review: ans.marked_for_review === true,
          client_seq: Number.isFinite(Number(ans.client_seq)) ? Number(ans.client_seq) : 0,
        });
      }
    }

    attempt.answers = attempt.answers.map((a) => {
      const qIdStr = a.question_id.toString();
      const baseObj = typeof a.toObject === "function" ? a.toObject() : { ...a };
      if (answerMap.has(qIdStr)) {
        const entry = answerMap.get(qIdStr);
        const storedSeq = Number(baseObj.client_seq || 0);
        // Stale-write protection: ignore older out-of-order saves when client_seq is provided
        if (entry.client_seq > 0 && storedSeq > 0 && entry.client_seq < storedSeq) {
          return baseObj;
        }
        return {
          ...baseObj,
          selected_option: entry.selected_option,
          is_skipped: entry.selected_option === -1,
          time_spent_seconds: entry.time_spent_seconds,
          marked_for_review: entry.marked_for_review,
          client_seq: Math.max(storedSeq, entry.client_seq),
          updated_at: now,
        };
      }
      return baseObj;
    });
  }

  if (Number.isInteger(Number(last_question_index)) && Number(last_question_index) >= 0) {
    attempt.last_question_index = Number(last_question_index);
  }
  attempt.last_saved_at = now;
  // Server-authoritative elapsed time (never trust client time_taken_seconds)
  attempt.time_taken_seconds = Math.max(
    0,
    Math.floor((now.getTime() - new Date(attempt.started_at || now).getTime()) / 1000),
  );

  await attempt.save();
  const remaining_seconds = Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
  res.status(StatusCodes.OK).json({
    msg: "Progress saved",
    attempt: buildStudentAttemptDto(attempt, { includeGrading: false }),
    remaining_seconds,
    saved_at: now,
  });
};

// Student: Recover in-progress or expired attempt state on refresh/reconnection
export const recoverAttemptState = async (req, res) => {
  const { attemptId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid attempt ID" });
  }
  const attempt = await TestAttempt.findById(attemptId);
  if (!attempt) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Attempt not found" });
  if (attempt.student_id.toString() !== req.user.userId) {
    return res.status(StatusCodes.FORBIDDEN).json({ msg: "Unauthorized" });
  }

  const mockTest = await MockTest.findById(attempt.mock_test_id);
  const now = new Date();
  const expiresAt = resolveAttemptExpiry(attempt, mockTest?.duration_minutes || 30);

  if (attempt.status === "in_progress" && now >= expiresAt) {
    const autoRes = await finalizeMockTestAttempt({
      attempt,
      submissionReason: "timeout",
      now,
    });
    return res.status(StatusCodes.OK).json({
      attempt: buildStudentAttemptDto(autoRes.attempt || attempt, { includeGrading: true }),
      questions: [],
      remaining_seconds: 0,
      expired: true,
    });
  }

  const questionIds = (attempt.answers || []).map((a) => a.question_id);
  const questions = await Question.find({ _id: { $in: questionIds } });
  const remaining_seconds =
    attempt.status === "completed"
      ? 0
      : Math.max(0, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));

  res.status(StatusCodes.OK).json({
    attempt: buildStudentAttemptDto(attempt, { includeGrading: attempt.status === "completed" }),
    questions: sanitizeQuestionsForStudent(questions),
    remaining_seconds,
    last_question_index: attempt.last_question_index || 0,
    expired: attempt.status === "completed",
  });
};

// Student: Submit mock test (Server-authoritative evaluation and timer enforcement)
export const submitMockTest = async (req, res) => {
  const { attemptId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid attempt ID" });
  }
  const tampered = findTamperedGradingFields(req.body);
  if (tampered.length > 0) {
    return res.status(StatusCodes.FORBIDDEN).json({
      msg: `Client-provided grading fields are forbidden: ${tampered.join(", ")}`,
      code: "GRADING_TAMPER_BLOCKED",
    });
  }

  const { answers } = req.body;
  const attempt = await TestAttempt.findById(attemptId);
  if (!attempt) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Attempt not found" });
  if (attempt.student_id.toString() !== req.user.userId) {
    return res.status(StatusCodes.FORBIDDEN).json({ msg: "Unauthorized" });
  }

  // Prevent duplicate submissions
  if (attempt.status === "completed") {
    return res.status(StatusCodes.BAD_REQUEST).json({
      msg: "This test attempt has already been submitted and completed.",
      code: "DUPLICATE_SUBMISSION",
    });
  }

  const allowedQIds = new Set(attempt.answers.map((a) => a.question_id.toString()));
  if (Array.isArray(answers)) {
    for (const s of answers) {
      const qId = (s?.question_id?.toString() || s?.question_id || "").toString();
      if (qId && !allowedQIds.has(qId)) {
        return res.status(StatusCodes.BAD_REQUEST).json({
          msg: `Question ${qId} does not belong to this attempt`,
          code: "INVALID_QUESTION_ID",
        });
      }
    }
  }

  const now = new Date();
  const mockTest = await MockTest.findById(attempt.mock_test_id);
  const expiresAt = resolveAttemptExpiry(attempt, mockTest?.duration_minutes || 30);
  const submissionReason = now >= expiresAt ? "timeout" : "manual";

  const result = await finalizeMockTestAttempt({
    attempt,
    answers,
    submissionReason,
    now,
  });

  if (!result.finalized) {
    return res.status(StatusCodes.CONFLICT).json({
      msg: "This test attempt has already been submitted or modified concurrently.",
      code: "DUPLICATE_SUBMISSION",
    });
  }

  const answersReleased =
    result.evalStatus !== "pending" &&
    result.mockTest?.release_answers !== false &&
    (!result.mockTest?.release_results_at || now >= new Date(result.mockTest.release_results_at));

  res.status(StatusCodes.OK).json({
    attempt: buildStudentAttemptDto(result.attempt, { includeGrading: result.evalStatus !== "pending" }),
    answersReleased,
  });
};

// Student / Authorized Evaluator: Get test result
export const getTestResult = async (req, res) => {
  const { attemptId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid attempt ID" });
  }
  const attempt = await TestAttempt.findById(attemptId)
    .populate("mock_test_id", "title duration_minutes negative_marking marks_per_question passing_percentage release_answers release_results_at evaluation_mode");
  if (!attempt) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Attempt not found" });

  const canonicalRole = normalizeRole(req.user.canonicalRole || req.user.role);
  const isOwnerStudent = attempt.student_id.toString() === req.user.userId;
  if (!isOwnerStudent && canonicalRole !== CANONICAL_ROLES.SUPER_ADMIN) {
    if (canonicalRole === CANONICAL_ROLES.EVALUATOR_MENTOR) {
      enforceResourceScope(req.user, {
        examId: attempt.mock_test_id?._id || attempt.mock_test_id,
      });
    } else {
      return res.status(StatusCodes.FORBIDDEN).json({ msg: "Unauthorized access to test result" });
    }
  }

  const questionIds = attempt.answers.map((a) => a.question_id);
  const questions = await Question.find({ _id: { $in: questionIds } });

  const durationMinutes = attempt.mock_test_id?.duration_minutes || 30;
  const elapsedMs = Date.now() - new Date(attempt.started_at).getTime();
  const remaining_seconds = Math.max(0, Math.ceil((durationMinutes * 60 * 1000 - elapsedMs) / 1000));

  const isCompleted = attempt.status === "completed";
  const isEvaluated = attempt.evaluation_status !== "pending";
  const releaseTimeReached =
    !attempt.mock_test_id?.release_results_at ||
    new Date() >= new Date(attempt.mock_test_id.release_results_at);
  const answersReleased =
    isCompleted &&
    isEvaluated &&
    attempt.mock_test_id?.release_answers !== false &&
    releaseTimeReached;

  const questionsToReturn = answersReleased
    ? questions
    : sanitizeQuestionsForStudent(questions);

  const attemptDto = buildStudentAttemptDto(attempt, { includeGrading: isCompleted && isEvaluated });

  res.status(StatusCodes.OK).json({
    attempt: attemptDto,
    questions: questionsToReturn,
    remaining_seconds,
    answersReleased,
  });
};

// Evaluator / Coordinator / Admin: Manual evaluation override with assignment & audit
export const evaluateMockTestAttempt = async (req, res) => {
  const { attemptId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    return res.status(StatusCodes.BAD_REQUEST).json({ msg: "Invalid attempt ID" });
  }
  const attempt = await TestAttempt.findById(attemptId);
  if (!attempt) return res.status(StatusCodes.NOT_FOUND).json({ msg: "Attempt not found" });

  const canonicalRole = normalizeRole(req.user.canonicalRole || req.user.role);
  if (canonicalRole === CANONICAL_ROLES.EVALUATOR_MENTOR) {
    enforceResourceScope(req.user, { examId: attempt.mock_test_id });
  }

  const nextScore = Number(req.body?.score);
  if (!Number.isFinite(nextScore) || nextScore < 0 || (attempt.max_score > 0 && nextScore > attempt.max_score)) {
    return res.status(StatusCodes.BAD_REQUEST).json({
      msg: `Score must be between 0 and ${attempt.max_score}`,
    });
  }

  const prevScore = attempt.score;
  attempt.score = nextScore;
  attempt.evaluation_status = req.body?.release === true ? "released" : "evaluated";
  attempt.evaluated_by = req.user.userId;
  attempt.evaluated_at = new Date();
  if (req.body?.evaluator_remarks !== undefined) {
    attempt.evaluator_remarks = String(req.body.evaluator_remarks).trim().slice(0, 2000);
  }
  await attempt.save();

  recordAuditLog({
    actorId: req.user.userId,
    actorRole: canonicalRole || req.user.role,
    targetUserId: attempt.student_id,
    targetModel: "tbl_prep_testattempt",
    targetId: attempt._id,
    action: "MOCK_ATTEMPT_EVALUATED",
    relatedEntityType: "tbl_prep_testattempt",
    relatedEntityId: attempt._id,
    previousValues: { score: prevScore },
    newValues: { score: nextScore, evaluation_status: attempt.evaluation_status },
  }).catch(() => {});

  return res.status(StatusCodes.OK).json({ msg: "Attempt evaluated", attempt });
};

// Student: Get my attempts
export const getMyAttempts = async (req, res) => {
  const { test_type, page = 1, limit = 10 } = req.query;
  const filter = { student_id: req.user.userId, status: "completed" };
  if (test_type) filter.test_type = test_type;
  const skip = (Number(page) - 1) * Number(limit);
  const [attempts, total] = await Promise.all([
    TestAttempt.find(filter)
      .populate("mock_test_id", "title test_type")
      .populate("subject_id", "name")
      .sort({ completed_at: -1 })
      .skip(skip)
      .limit(Number(limit)),
    TestAttempt.countDocuments(filter),
  ]);
  res.status(StatusCodes.OK).json({ attempts, total, page: Number(page), totalPages: Math.ceil(total / Number(limit)) });
};

// Helper: Update student progress
async function updateStudentProgress(studentId, attempt) {
  let progress = await StudentProgress.findOne({ student_id: studentId });
  if (!progress) {
    progress = await StudentProgress.create({ student_id: studentId });
  }
  progress.total_questions_solved += attempt.correct_answers + attempt.wrong_answers;
  progress.total_correct += attempt.correct_answers;
  progress.tests_attempted += 1;
  progress.overall_accuracy = progress.total_questions_solved > 0
    ? Math.round((progress.total_correct / progress.total_questions_solved) * 100)
    : 0;

  const today = new Date().toISOString().split("T")[0];
  if (progress.last_active_date === today) {
    // Already active today
  } else {
    const yesterday = new Date(Date.now() - 86400000).toISOString().split("T")[0];
    if (progress.last_active_date === yesterday) {
      progress.current_streak += 1;
    } else {
      progress.current_streak = 1;
    }
    progress.last_active_date = today;
  }
  if (progress.current_streak > progress.longest_streak) {
    progress.longest_streak = progress.current_streak;
  }

  // Update weekly activity
  const weekEntry = progress.weekly_activity.find((w) => w.date === today);
  if (weekEntry) {
    weekEntry.questions_solved += attempt.correct_answers + attempt.wrong_answers;
    weekEntry.correct += attempt.correct_answers;
  } else {
    progress.weekly_activity.push({ date: today, questions_solved: attempt.correct_answers + attempt.wrong_answers, correct: attempt.correct_answers });
    if (progress.weekly_activity.length > 30) progress.weekly_activity.shift();
  }

  // Update subject progress
  if (attempt.subject_id) {
    const sp = progress.subject_progress.find((s) => s.subject_id?.toString() === attempt.subject_id?.toString());
    if (sp) {
      sp.questions_attempted += attempt.correct_answers + attempt.wrong_answers;
      sp.correct_answers += attempt.correct_answers;
      sp.accuracy = Math.round((sp.correct_answers / sp.questions_attempted) * 100);
    } else {
      const Subject = (await import("../subject/subject.model.js")).default;
      const subj = await Subject.findById(attempt.subject_id);
      progress.subject_progress.push({
        subject_id: attempt.subject_id,
        subject_name: subj?.name || "",
        questions_attempted: attempt.correct_answers + attempt.wrong_answers,
        correct_answers: attempt.correct_answers,
        accuracy: Math.round((attempt.correct_answers / (attempt.correct_answers + attempt.wrong_answers || 1)) * 100),
      });
    }
  }

  await progress.save();
}
