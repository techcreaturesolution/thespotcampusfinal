import tbl_paper from "./paper.model.js";
import tbl_exam from "./exam.model.js";
import tbl_candidate_round from "../interview/round.model.js";
import tbl_application from "../application/application.model.js";
import { StatusCodes } from "http-status-codes";
import mongoose from "mongoose";
import { NotFoundError, UnauthorizedError } from "../../errors/customErrors.js";
import { RECRUITER_PERMISSIONS } from "../../utils/constants.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import { CANONICAL_ROLES, normalizeRole } from "../../rbac/roleRegistry.js";
import { enforceResourceScope } from "../../rbac/rbac.service.js";
import { recordAuditLog } from "../audit/audit.service.js";

function sanitizeExamForRead(examDoc) {
  if (!examDoc) return null;
  const obj = typeof examDoc.toObject === "function" ? examDoc.toObject() : { ...examDoc };
  if (Array.isArray(obj.questions)) {
    obj.questions = obj.questions.map((q) => ({
      ...q,
      options: Array.isArray(q.options)
        ? q.options.map((opt) => ({ _id: opt._id, optionText: opt.optionText }))
        : [],
    }));
  }
  return obj;
}

async function authorizeCompanyExamAccess(
  reqUser,
  exam,
  { permission = RECRUITER_PERMISSIONS.VIEW_CANDIDATES, mode = "read" } = {},
) {
  if (!reqUser || !reqUser.userId) {
    throw new UnauthorizedError("Authentication required");
  }
  const canonicalRole = normalizeRole(reqUser.canonicalRole || reqUser.role);
  if (canonicalRole === CANONICAL_ROLES.SUPER_ADMIN) {
    return { canonicalRole, isCompanyOwner: true };
  }
  if (canonicalRole === CANONICAL_ROLES.RECRUITER_COMPANY_HR) {
    const ctx = await resolveCompanyRecruitmentActor(reqUser, {
      requiredPermission: permission,
      mode,
    });
    const examCompanyId = exam?.company_id?._id
      ? String(exam.company_id._id)
      : exam?.company_id
        ? String(exam.company_id)
        : null;
    if (!examCompanyId || examCompanyId !== String(ctx.effectiveCompanyId)) {
      throw new UnauthorizedError(
        "Access denied: cannot access exam papers belonging to another company",
      );
    }
    return { canonicalRole, effectiveCompanyId: ctx.effectiveCompanyId, isCompanyOwner: true };
  }
  if (
    mode === "read" &&
    (canonicalRole === CANONICAL_ROLES.COLLEGE_ADMIN ||
      canonicalRole === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER ||
      canonicalRole === CANONICAL_ROLES.ACADEMIC_TRAINING_COORDINATOR ||
      canonicalRole === CANONICAL_ROLES.EVALUATOR_MENTOR)
  ) {
    if (exam?.institute_id) {
      enforceResourceScope(reqUser, { collegeId: exam.institute_id });
    }
    return { canonicalRole, isCompanyOwner: false };
  }
  throw new UnauthorizedError("Access denied");
}

export const getAllPaper = async (req, res) => {
  try {
    if (!req.params.id || !mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ error: "Invalid exam/job ID" });
    }
    const exam = await tbl_exam.findOne({ job_id: req.params.id }).populate("job_id");
    if (!exam) throw new NotFoundError(`No exam found for job id: ${req.params.id}`);

    const authCtx = await authorizeCompanyExamAccess(req.user, exam, {
      permission: RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
      mode: "read",
    });

    const papers = await tbl_paper
      .find({ exam_id: req.params.id, is_archived: { $ne: true } })
      .populate("student_id")
      .sort("-createdAt");

    // Filter out duplicate 'in_progress' papers if a submitted/auto_submitted one exists for the student
    const studentPaperMap = new Map();
    papers.forEach(p => {
      const studentId = p.student_id?._id?.toString() || p.student_id?.toString();
      if (!studentId) return;

      const existing = studentPaperMap.get(studentId);
      if (!existing) {
        studentPaperMap.set(studentId, p);
      } else {
        // If the current one is submitted/auto_submitted, prefer it over in_progress
        if (p.status !== "in_progress" && existing.status === "in_progress") {
          studentPaperMap.set(studentId, p);
        }
      }
    });

    const uniquePapers = Array.from(studentPaperMap.values());

    const enrichedPapers = [];
    for (const paper of uniquePapers) {
      const studentId = paper.student_id?._id || paper.student_id;
      const jobId = exam.job_id?._id || exam.job_id;

      const application = await tbl_application.findOne({ job_id: jobId, student_id: studentId });
      const candidateRound = await tbl_candidate_round.findOne({
        job_id: jobId,
        student_id: studentId,
        round_number: 1,
      });

      const paperObj = paper.toObject();
      paperObj.application = application || null;
      paperObj.candidateRound = candidateRound || null;
      enrichedPapers.push(paperObj);
    }

    const safeExam = authCtx.isCompanyOwner ? exam : sanitizeExamForRead(exam);
    res.status(StatusCodes.OK).json({ papers: enrichedPapers, exam: safeExam });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};


export const createPaper = async (req, res) => {
  const { answers } = req.body;

  try {
    req.body.student_id = req.user.userId;
    req.body.exam_id = req.params.id;

    const exam = await tbl_exam.findOne({ job_id: req.params.id });
    if (!exam) return res.status(404).json({ message: "Exam not found" });

    let score = 0;
    exam.questions.forEach((question, index) => {
      const selected = answers[index];
      if (!selected) return;

      const correctOption = question.options.find((opt) => opt.isCorrect);
      if (!correctOption) return;

      const correctOptionId = correctOption._id.toString();
      const selectedOptionId = selected.selectedOption.toString();

      if (correctOptionId === selectedOptionId) {
        score += 1;
      }
    });

    req.body.score = score;
    req.body.status = "submitted";

    if (req.body.proctoring) {
      req.body.proctoring.submittedAt = new Date();
      if (req.body.proctoring.startedAt) {
        const startTime = new Date(req.body.proctoring.startedAt);
        req.body.proctoring.totalTimeSpentSeconds = Math.floor(
          (Date.now() - startTime.getTime()) / 1000
        );
      }
    }

    let paper = await tbl_paper.findOne({
      exam_id: req.params.id,
      student_id: req.user.userId,
      status: "in_progress",
    });

    if (paper) {
      paper.answers = answers;
      paper.score = score;
      paper.status = "submitted";

      if (!paper.proctoring) {
        paper.proctoring = {};
      }

      // Sync final proctoring duration from client (trustScore remains server-computed)
      if (req.body.proctoring) {
        paper.proctoring.totalViolations = paper.proctoring.violations?.length ?? paper.proctoring.totalViolations;

        // Merge violations if needed
        if (req.body.proctoring.violations && req.body.proctoring.violations.length > 0) {
          const dbViolationKeys = new Set(
            paper.proctoring.violations.map(v => `${v.type}-${new Date(v.timestamp).getTime()}`)
          );
          req.body.proctoring.violations.forEach(v => {
            const key = `${v.type}-${new Date(v.timestamp).getTime()}`;
            if (!dbViolationKeys.has(key)) {
              paper.proctoring.violations.push(v);
            }
          });
        }
      }

      paper.proctoring.submittedAt = new Date();
      if (paper.proctoring.startedAt) {
        const startTime = new Date(paper.proctoring.startedAt);
        paper.proctoring.totalTimeSpentSeconds = Math.floor(
          (Date.now() - startTime.getTime()) / 1000
        );
      }

      await paper.save();

    if (!isOwnerStudent) {
      recordAuditLog({
        actorId: req.user?.userId,
        actorRole: canonicalRole || req.user?.role,
        targetUserId: paper.student_id,
        targetModel: "tbl_paper",
        targetId: paper._id,
        action: "COMPANY_PAPER_ADMIN_AUTO_SUBMIT",
        relatedEntityType: "tbl_paper",
        relatedEntityId: paper._id,
        newValues: { reason: reason || "Administrative auto-submit", status: "auto_submitted" },
      }).catch(() => {});
    }
    } else {
      paper = await tbl_paper.create(req.body);
    }

    // Sync score with candidate round in recruitment pipeline
    try {
      const studentId = req.user.userId;
      const jobId = req.params.id;
      if (studentId && jobId) {
        await tbl_candidate_round.findOneAndUpdate(
          { job_id: jobId, student_id: studentId, round_number: 1 },
          { score, max_score: exam.questions.length }
        );
      }
    } catch (syncErr) {
      console.warn("Failed to sync candidate round score:", syncErr);
    }

    res.status(StatusCodes.CREATED).json({ paper });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const recordViolation = async (req, res) => {
  try {
    const { paperId } = req.params;
    const { type, details } = req.body;

    const paper = await tbl_paper.findById(paperId);
    if (!paper) return res.status(404).json({ message: "Paper not found" });

    // Validate that candidate is updating their own paper
    if (req.user.role !== "Admin" && paper.student_id?.toString() !== req.user.userId) {
      return res.status(StatusCodes.FORBIDDEN).json({ message: "Unauthorized to record violation for this paper" });
    }

    paper.proctoring.violations.push({
      type,
      details,
      timestamp: new Date(),
    });
    paper.proctoring.totalViolations += 1;

    // Decrease trust score
    const deduction = type === "tab_switch" ? 10 : type === "face_not_detected" ? 15 : 5;
    paper.proctoring.trustScore = Math.max(
      0,
      paper.proctoring.trustScore - deduction
    );

    await paper.save();

    if (!isOwnerStudent) {
      recordAuditLog({
        actorId: req.user?.userId,
        actorRole: canonicalRole || req.user?.role,
        targetUserId: paper.student_id,
        targetModel: "tbl_paper",
        targetId: paper._id,
        action: "COMPANY_PAPER_ADMIN_AUTO_SUBMIT",
        relatedEntityType: "tbl_paper",
        relatedEntityId: paper._id,
        newValues: { reason: reason || "Administrative auto-submit", status: "auto_submitted" },
      }).catch(() => {});
    }

    res.status(StatusCodes.OK).json({
      totalViolations: paper.proctoring.totalViolations,
      trustScore: paper.proctoring.trustScore,
    });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const saveCameraSnapshot = async (req, res) => {
  try {
    const { paperId } = req.params;
    const { imageUrl, faceDetected, multipleFaces } = req.body;

    const paper = await tbl_paper.findById(paperId);
    if (!paper) return res.status(404).json({ message: "Paper not found" });

    // Validate that candidate is updating their own paper
    if (req.user.role !== "Admin" && paper.student_id?.toString() !== req.user.userId) {
      return res.status(StatusCodes.FORBIDDEN).json({ message: "Unauthorized to upload snapshot for this paper" });
    }

    paper.proctoring.cameraSnapshots.push({
      imageUrl,
      faceDetected,
      multipleFaces,
      timestamp: new Date(),
    });

    if (!faceDetected || multipleFaces) {
      const violationType = !faceDetected
        ? "face_not_detected"
        : "multiple_faces";
      paper.proctoring.violations.push({
        type: violationType,
        details: !faceDetected
          ? "No face detected during camera capture"
          : "Multiple faces detected during camera capture",
        timestamp: new Date(),
      });
      paper.proctoring.totalViolations += 1;
      paper.proctoring.trustScore = Math.max(
        0,
        paper.proctoring.trustScore - 15
      );
    }

    await paper.save();

    if (!isOwnerStudent) {
      recordAuditLog({
        actorId: req.user?.userId,
        actorRole: canonicalRole || req.user?.role,
        targetUserId: paper.student_id,
        targetModel: "tbl_paper",
        targetId: paper._id,
        action: "COMPANY_PAPER_ADMIN_AUTO_SUBMIT",
        relatedEntityType: "tbl_paper",
        relatedEntityId: paper._id,
        newValues: { reason: reason || "Administrative auto-submit", status: "auto_submitted" },
      }).catch(() => {});
    }

    res.status(StatusCodes.OK).json({
      msg: "Snapshot saved",
      totalViolations: paper.proctoring.totalViolations,
      trustScore: paper.proctoring.trustScore,
    });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const autoSubmitPaper = async (req, res) => {
  try {
    const { paperId } = req.params;
    if (!paperId || !mongoose.Types.ObjectId.isValid(paperId)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ message: "Invalid paper ID" });
    }
    if (
      req.body?.score !== undefined ||
      req.body?.trustScore !== undefined ||
      req.body?.status !== undefined
    ) {
      return res.status(StatusCodes.FORBIDDEN).json({
        message: "Client-provided grading or status fields are forbidden",
        code: "GRADING_TAMPER_BLOCKED",
      });
    }

    const { reason, answers } = req.body || {};

    const paper = await tbl_paper.findById(paperId);
    if (!paper) return res.status(StatusCodes.NOT_FOUND).json({ message: "Paper not found" });

    if (["submitted", "auto_submitted", "evaluated"].includes(paper.status)) {
      return res.status(StatusCodes.CONFLICT).json({
        message: "Paper has already been finalized",
        code: "ALREADY_FINALIZED",
      });
    }

    const canonicalRole = normalizeRole(req.user?.canonicalRole || req.user?.role);
    const isOwnerStudent =
      canonicalRole === CANONICAL_ROLES.STUDENT &&
      paper.student_id?.toString() === String(req.user?.userId);

    if (!isOwnerStudent) {
      if (canonicalRole === CANONICAL_ROLES.STUDENT) {
        return res.status(StatusCodes.FORBIDDEN).json({ message: "Unauthorized to submit this paper" });
      }
      const exam = await tbl_exam.findOne({ job_id: paper.exam_id });
      await authorizeCompanyExamAccess(req.user, exam, {
        permission: RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
        mode: "write",
      });
      if (!reason || String(reason).trim().length < 3) {
        return res.status(StatusCodes.BAD_REQUEST).json({
          message: "Administrative auto-submit requires an explicit audit reason",
        });
      }
    }

    if (answers) {
      paper.answers = answers;
      const exam = await tbl_exam.findOne({ job_id: paper.exam_id });
      if (exam) {
        let score = 0;
        exam.questions.forEach((question, index) => {
          const selected = answers[index];
          if (!selected) return;
          const correctOption = question.options.find((opt) => opt.isCorrect);
          if (!correctOption) return;
          if (correctOption._id.toString() === selected.selectedOption.toString()) {
            score += 1;
          }
        });
        paper.score = score;
      }
    }

    // Server-computed trustScore preserved on auto-submit
    if (req.body.proctoring) {
      paper.proctoring.totalViolations = paper.proctoring.violations?.length ?? paper.proctoring.totalViolations;
    }

    paper.status = "auto_submitted";
    paper.proctoring.autoSubmitted = true;
    paper.proctoring.autoSubmitReason = reason || "Maximum violations exceeded";
    paper.proctoring.submittedAt = new Date();

    await paper.save();

    if (!isOwnerStudent) {
      recordAuditLog({
        actorId: req.user?.userId,
        actorRole: canonicalRole || req.user?.role,
        targetUserId: paper.student_id,
        targetModel: "tbl_paper",
        targetId: paper._id,
        action: "COMPANY_PAPER_ADMIN_AUTO_SUBMIT",
        relatedEntityType: "tbl_paper",
        relatedEntityId: paper._id,
        newValues: { reason: reason || "Administrative auto-submit", status: "auto_submitted" },
      }).catch(() => {});
    }

    // Sync score with candidate round in recruitment pipeline
    try {
      const studentId = paper.student_id;
      const jobId = paper.exam_id;
      if (studentId && jobId) {
        // Load exam to know the total questions count
        const exam = await tbl_exam.findOne({ job_id: jobId });
        const maxQuestions = exam ? exam.questions.length : 0;
        await tbl_candidate_round.findOneAndUpdate(
          { job_id: jobId, student_id: studentId, round_number: 1 },
          { score: paper.score, max_score: maxQuestions }
        );
      }
    } catch (syncErr) {
      console.warn("Failed to sync candidate round score on auto-submit:", syncErr);
    }

    res.status(StatusCodes.OK).json({
      msg: "Paper auto-submitted",
      paper,
    });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const startExamSession = async (req, res) => {
  try {
    const { examId } = req.params;
    const studentId = req.user.userId;

    const existingPaper = await tbl_paper.findOne({
      exam_id: examId,
      student_id: studentId,
      status: { $in: ["submitted", "auto_submitted"] },
    });

    if (existingPaper) {
      return res.status(400).json({
        message: "You have already submitted this exam",
      });
    }

    let paper = await tbl_paper.findOne({
      exam_id: examId,
      student_id: studentId,
      status: "in_progress",
    });

    if (!paper) {
      paper = await tbl_paper.create({
        exam_id: examId,
        student_id: studentId,
        answers: [],
        proctoring: {
          startedAt: new Date(),
          browserInfo: req.body.browserInfo || "",
          ipAddress: req.ip,
          violations: [],
          cameraSnapshots: [],
          totalViolations: 0,
          trustScore: 100,
        },
        status: "in_progress",
      });
    }

    res.status(StatusCodes.OK).json({ paper });
  } catch (error) {
    res
      .status(StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const deletePaper = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ error: "Invalid paper ID" });
    }
    const existingPaper = await tbl_paper.findById(id);
    if (!existingPaper) throw new NotFoundError(`no Paper with id : ${id}`);

    const exam = await tbl_exam.findOne({ job_id: existingPaper.exam_id });
    const authCtx = await authorizeCompanyExamAccess(req.user, exam, {
      permission: RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
      mode: "write",
    });

    // Block destructive deletion when linked to an active in-progress attempt
    if (existingPaper.status === "in_progress") {
      return res.status(StatusCodes.CONFLICT).json({
        error: "Cannot delete or archive a paper linked to an active in-progress attempt",
        code: "ACTIVE_ATTEMPT_IN_PROGRESS",
      });
    }

    // Preserve historical attempts via non-destructive archive + audit trail
    const archivedPaper = await tbl_paper.findByIdAndUpdate(
      id,
      {
        $set: {
          is_archived: true,
          archived_at: new Date(),
          archived_by: req.user?.userId || null,
          archive_reason: req.body?.reason || "Archived by authorized company/admin user",
        },
      },
      { new: true },
    );

    recordAuditLog({
      actorId: req.user?.userId,
      actorRole: authCtx.canonicalRole || req.user?.role,
      targetUserId: existingPaper.student_id || req.user?.userId,
      targetModel: "tbl_paper",
      targetId: existingPaper._id,
      companyId: exam?.company_id || null,
      action: "COMPANY_PAPER_ARCHIVED",
      relatedEntityType: "tbl_paper",
      relatedEntityId: existingPaper._id,
      newValues: { is_archived: true, reason: archivedPaper?.archive_reason || "" },
    }).catch(() => {});

    res
      .status(StatusCodes.OK)
      .json({ msg: "Paper archived (historical attempt preserved)", paper: archivedPaper });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const getPaperWithProctoring = async (req, res) => {
  try {
    const { paperId } = req.params;
    if (!paperId || !mongoose.Types.ObjectId.isValid(paperId)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ error: "Invalid paper ID" });
    }
    const paper = await tbl_paper
      .findById(paperId)
      .populate("student_id");

    if (!paper) throw new NotFoundError(`No paper with id: ${paperId}`);

    const canonicalRole = normalizeRole(req.user?.canonicalRole || req.user?.role);
    if (canonicalRole === CANONICAL_ROLES.STUDENT) {
      const studentId = paper.student_id?._id?.toString() || paper.student_id?.toString();
      if (studentId !== req.user.userId) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied to candidate proctoring data" });
      }
    } else {
      const exam = await tbl_exam.findOne({ job_id: paper.exam_id });
      await authorizeCompanyExamAccess(req.user, exam, {
        permission: RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
        mode: "read",
      });
    }

    res.status(StatusCodes.OK).json({ paper });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};
