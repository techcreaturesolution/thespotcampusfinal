import tbl_exam from "./exam.model.js";
import tbl_job from "../job/job.model.js";
import { RecruitmentSubscription } from "../subscription/subscription.model.js";
import { StatusCodes } from "http-status-codes";
import { NotFoundError } from "../../errors/customErrors.js";
import generateMCQs, {
  AI_ERROR_CODES,
  generateFromJobDescriptionResult,
} from "../../utils/generateMCQs.js";
import { EXAM_STATUS } from "../../utils/constants.js";
import { CANONICAL_ROLES, normalizeRole } from "../../rbac/roleRegistry.js";
import { recordAuditLog } from "../audit/audit.service.js";

export const getAllExams = async (req, res) => {
  try {
    const exams = await tbl_exam
      .find({ company_id: req.user.userId })
      .sort("-createdAt");
    res.status(StatusCodes.OK).json({ exams });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

// Generate exam paper from Job Description
export const createExamFromJD = async (req, res) => {
  try {
    const company_id = req.user.userId;

    // Subscription check bypassed for companies (subscription feature removed for company)

    const {
      job_id,
      title,
      noOfQuestion,
      hard,
      medium,
      easy,
      timeLimit,
      proctoring,
    } = req.body;

    if (!job_id) {
      return res.status(400).json({
        success: false,
        message: "job_id is required to generate exam from JD",
      });
    }

    const job = await tbl_job.findById(job_id);
    if (!job) {
      return res.status(404).json({
        success: false,
        message: "Job not found",
      });
    }

    // Company ownership validation
    if (req.user.role !== "Admin" && job.job_company_id?.toString() !== company_id) {
      return res.status(StatusCodes.FORBIDDEN).json({
        success: false,
        message: "Access denied: you can only generate exams for your own jobs",
      });
    }

    const jobDescription = `
Title: ${job.job_title}
Position: ${job.job_position}
Type: ${job.job_type}
Work Mode: ${job.job_work_mode}
Skills Required: ${job.job_skills}
Description: ${job.job_desc || ""}
Experience: ${job.job_exp || "Not specified"}
    `.trim();

    const totalDifficulty = (hard || 30) + (medium || 40) + (easy || 30);
    if (totalDifficulty !== 100) {
      return res.status(400).json({
        success: false,
        message: "Difficulty percentages must sum to 100.",
      });
    }

    const totalQ = noOfQuestion || 20;
    const hardCount = Math.round(((hard || 30) / 100) * totalQ);
    const mediumCount = Math.round(((medium || 40) / 100) * totalQ);
    const easyCount = totalQ - hardCount - mediumCount;

    const actorContext = {
      userId: req.user?.userId,
      role: req.user?.role,
      companyId: company_id,
    };

    const batchSpecs = [
      { count: hardCount, difficulty: "hard" },
      { count: mediumCount, difficulty: "medium" },
      { count: easyCount, difficulty: "easy" },
    ].filter((b) => b.count > 0);

    const batchResults = await Promise.all(
      batchSpecs.map((b) =>
        generateFromJobDescriptionResult(jobDescription, b.count, b.difficulty, { actor: actorContext }),
      ),
    );

    const failedBatch = batchResults.find((r) => !r.success);
    if (failedBatch) {
      const httpStatus =
        failedBatch.errorCode === AI_ERROR_CODES.INVALID_PROMPT
          ? StatusCodes.BAD_REQUEST
          : failedBatch.errorCode === AI_ERROR_CODES.RATE_LIMITED
            ? StatusCodes.TOO_MANY_REQUESTS
            : StatusCodes.BAD_GATEWAY;
      return res.status(httpStatus).json({
        success: false,
        provider: failedBatch.provider,
        generationStatus: "failed",
        generatedQuestions: [],
        errorCode: failedBatch.errorCode,
        userSafeMessage: failedBatch.userSafeMessage,
        requestId: failedBatch.requestId,
        message: failedBatch.userSafeMessage,
      });
    }

    const questions = batchResults.flatMap((r) => r.generatedQuestions);
    const firstMeta = batchResults[0] || {};

    const newExam = new tbl_exam({
      company_id,
      job_id,
      title: title || `Assessment for ${job.job_title}`,
      subject: `Job Role: ${job.job_title} - ${job.job_position}`,
      noOfQuestion: questions.length,
      timeLimit: timeLimit || 60,
      questions,
      generatedFromJD: true,
      status: EXAM_STATUS.DRAFT,
      ai_review_required: true,
      ai_generation_meta: {
        requestId: firstMeta.requestId || null,
        provider: firstMeta.provider || "openai",
        model: firstMeta.model || null,
        generationStatus: "completed",
      },
      proctoring: proctoring || {
        enabled: true,
        tabLockEnabled: true,
        cameraEnabled: true,
        cameraIntervalSeconds: 30,
        maxViolations: 5,
        autoSubmitOnMaxViolations: true,
        fullScreenRequired: true,
        copyPasteDisabled: true,
        rightClickDisabled: true,
        screenshotBlocked: true,
      },
      instructions: `This exam has been auto-generated based on the Job Description for "${job.job_title}". 
Answer all questions within the time limit. Tab switching and camera monitoring are enabled.`,
    });

    await newExam.save();

    res.status(StatusCodes.CREATED).json({
      success: true,
      provider: firstMeta.provider || "openai",
      generationStatus: "completed",
      generatedQuestions: newExam.questions,
      errorCode: null,
      userSafeMessage: "AI questions generated in Draft status. Human review is required before publishing.",
      requestId: firstMeta.requestId || null,
      message: "Exam draft generated from Job Description (pending human review)",
      data: newExam,
    });
  } catch (error) {
    console.error("Error creating exam from JD:", { message: error.message });
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      provider: "openai",
      generationStatus: "failed",
      generatedQuestions: [],
      errorCode: AI_ERROR_CODES.PROVIDER_UNAVAILABLE,
      userSafeMessage: "Failed to generate exam from Job Description. Please retry or add questions manually.",
      requestId: null,
      message: "Failed to generate exam from Job Description",
    });
  }
};

export const reviewGeneratedExamQuestions = async (req, res) => {
  try {
    const { id } = req.params;
    const exam = await tbl_exam.findById(id);
    if (!exam) throw new NotFoundError(`No Exam with id: ${id}`);

    const canonicalRole = normalizeRole(req.user?.canonicalRole || req.user?.role);
    if (
      canonicalRole !== CANONICAL_ROLES.SUPER_ADMIN &&
      exam.company_id?.toString() !== String(req.user?.companyId || req.user?.userId)
    ) {
      return res.status(StatusCodes.FORBIDDEN).json({
        success: false,
        message: "Access denied: cannot review questions for another company's exam",
      });
    }

    const decisions = Array.isArray(req.body?.decisions) ? req.body.decisions : [];
    const decisionMap = new Map(decisions.map((d) => [String(d.questionId), d.review_status]));

    for (const q of exam.questions) {
      const nextStatus = decisionMap.get(String(q._id));
      if (nextStatus && ["APPROVED", "REJECTED", "PENDING_REVIEW"].includes(nextStatus)) {
        q.review_status = nextStatus;
        if (nextStatus === "REJECTED") q.is_active = false;
      }
    }

    const hasPending = exam.questions.some((q) => q.review_status === "PENDING_REVIEW" && q.is_active !== false);
    exam.ai_review_required = hasPending;
    if (!hasPending && req.body?.publish === true) {
      exam.status = EXAM_STATUS.PUBLISHED;
    }

    await exam.save();

    recordAuditLog({
      actorId: req.user?.userId,
      actorRole: canonicalRole || req.user?.role,
      targetUserId: req.user?.userId,
      targetModel: "tbl_exam",
      targetId: exam._id,
      companyId: exam.company_id || null,
      action: "AI_EXAM_QUESTIONS_REVIEWED",
      newValues: { status: exam.status, ai_review_required: exam.ai_review_required },
    }).catch(() => {});

    return res.status(StatusCodes.OK).json({
      success: true,
      exam,
      ai_review_required: exam.ai_review_required,
    });
  } catch (error) {
    return res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: error.message,
    });
  }
};

// Helper: sanitize exam questions for candidate so isCorrect is not revealed
const sanitizeExamQuestions = (questions) => {
  if (!Array.isArray(questions)) return [];
  return questions.map((q) => {
    const qObj = typeof q.toObject === "function" ? q.toObject() : { ...q };
    if (Array.isArray(qObj.options)) {
      qObj.options = qObj.options.map((opt) => ({
        _id: opt._id,
        optionText: opt.optionText,
      }));
    }
    return qObj;
  });
};

export const getExam = async (req, res) => {
  try {
    const { id } = req.params;
    const exam = await tbl_exam.findOne({ job_id: id }).populate("job_id");
    if (!exam) throw new NotFoundError(`No Exam with id: ${id}`);
    if (exam.job_id && exam.job_id.job_status === "0") {
      throw new NotFoundError(`Exam is no longer active`);
    }

    // Never leak answer keys to candidates / students taking the exam
    if (req.user && req.user.role === "Student") {
      const sanitized = exam.toObject();
      sanitized.questions = sanitizeExamQuestions(sanitized.questions);
      return res.status(StatusCodes.OK).json({ exam: sanitized });
    }

    res.status(StatusCodes.OK).json({ exam });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const getExamById = async (req, res) => {
  try {
    const { id } = req.params;
    const exam = await tbl_exam.findById(id).populate("job_id");
    if (!exam) throw new NotFoundError(`No Exam with id: ${id}`);
    if (exam.job_id && exam.job_id.job_status === "0") {
      throw new NotFoundError(`Exam is no longer active`);
    }

    // Never leak answer keys to candidates / students
    if (req.user && req.user.role === "Student") {
      const sanitized = exam.toObject();
      sanitized.questions = sanitizeExamQuestions(sanitized.questions);
      return res.status(StatusCodes.OK).json({ exam: sanitized });
    }

    res.status(StatusCodes.OK).json({ exam });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const updateExam = async (req, res) => {
  try {
    const { id } = req.params;
    const existingExam = await tbl_exam.findById(id);
    if (!existingExam) throw new NotFoundError(`No exam with id: ${id}`);

    // Company ownership check
    if (req.user.role !== "Admin" && existingExam.company_id.toString() !== req.user.userId) {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot modify another company's exam" });
    }

    const updatedExam = await tbl_exam.findByIdAndUpdate(id, req.body, {
      new: true,
    });
    res
      .status(StatusCodes.OK)
      .json({ msg: "Exam modified", exam: updatedExam });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const deleteExam = async (req, res) => {
  try {
    const { id } = req.params;
    const existingExam = await tbl_exam.findById(id);
    if (!existingExam) throw new NotFoundError(`No exam with id: ${id}`);

    // Company ownership check
    if (req.user.role !== "Admin" && existingExam.company_id.toString() !== req.user.userId) {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot delete another company's exam" });
    }

    const removedExam = await tbl_exam.findByIdAndDelete(id);
    res
      .status(StatusCodes.OK)
      .json({ msg: "Exam deleted", exam: removedExam });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const updateProctoringSettings = async (req, res) => {
  try {
    const { id } = req.params;
    const existingExam = await tbl_exam.findById(id);
    if (!existingExam) throw new NotFoundError(`No exam with id: ${id}`);

    // Company ownership check
    if (req.user.role !== "Admin" && existingExam.company_id.toString() !== req.user.userId) {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot update proctoring settings for another company's exam" });
    }

    const { proctoring } = req.body;
    const updatedExam = await tbl_exam.findByIdAndUpdate(
      id,
      { proctoring },
      { new: true }
    );
    res.status(StatusCodes.OK).json({
      msg: "Proctoring settings updated",
      exam: updatedExam,
    });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};
