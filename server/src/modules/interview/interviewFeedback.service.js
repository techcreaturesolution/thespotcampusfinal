import tbl_interview_feedback from "./interviewFeedback.model.js";
import tbl_interview from "./interview.model.js";
import tbl_exam from "../exam/exam.model.js";
import { dispatchApplicationNotification } from "../notifications/notification.service.js";
import {
  FEEDBACK_STATUS,
  FEEDBACK_VISIBILITY,
  HR_RECOMMENDATION,
  INTERVIEW_STATUS,
} from "../../utils/constants.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  authorizeAptitudeManager,
  toObjectId,
  writeAptitudeAudit,
} from "../exam/aptitude.service.js";
import { authorizeAssignedEvaluatorAccess } from "./evaluatorAssignment.service.js";

const VALID_RECOMMENDATIONS = new Set(["", ...Object.values(HR_RECOMMENDATION)]);

export async function configureFeedbackTemplate(examId, payload = {}, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId"));
  if (!exam) throw new NotFoundError("Interview round not found");
  authorizeAptitudeManager(exam, actor);

  const current = exam.feedback_template || {};
  exam.feedback_template = {
    categories: Array.isArray(payload.categories) && payload.categories.length > 0
      ? payload.categories.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
      : current.categories || ["TECHNICAL", "COMMUNICATION", "PROBLEM_SOLVING", "PROFESSIONALISM", "OVERALL"],
    required_fields: Array.isArray(payload.required_fields)
      ? payload.required_fields.map((f) => String(f).trim()).filter(Boolean)
      : current.required_fields || ["strengths", "overall_comments"],
    auto_publish: payload.auto_publish !== undefined ? Boolean(payload.auto_publish) : Boolean(current.auto_publish),
    require_completed_interview:
      payload.require_completed_interview !== undefined
        ? Boolean(payload.require_completed_interview)
        : current.require_completed_interview !== false,
    deadline_hours_after_interview: Number(
      payload.deadline_hours_after_interview ?? current.deadline_hours_after_interview ?? 24,
    ),
  };
  exam.exam_version = (exam.exam_version || 1) + 1;
  await exam.save();

  await writeAptitudeAudit({
    actor,
    targetId: exam._id,
    instituteId: exam.institute_id,
    action: "FEEDBACK_TEMPLATE_UPDATED",
    changedFields: ["feedback_template"],
  });

  return exam.feedback_template;
}

function validateCategoryRatings(ratings = []) {
  return (Array.isArray(ratings) ? ratings : []).map((r) => {
    const category = String(r?.category || "").trim().toUpperCase();
    if (!category) throw new BadRequestError("Each category rating must include a category name");
    const maxRating = Number(r?.max_rating ?? 5);
    const rating = Number(r?.rating);
    if (!Number.isFinite(rating) || rating < 0 || rating > maxRating) {
      throw new BadRequestError(`Rating for '${category}' must be between 0 and ${maxRating}`);
    }
    return {
      category,
      rating,
      max_rating: maxRating,
      comment: String(r?.comment || "").trim().slice(0, 500),
    };
  });
}

function enforceRequiredFeedbackFields(template, payload) {
  const required = Array.isArray(template?.required_fields) ? template.required_fields : [];
  for (const field of required) {
    const val = payload[field];
    if (val === undefined || val === null || (typeof val === "string" && val.trim() === "")) {
      throw new BadRequestError(`Required feedback field '${field}' is missing`);
    }
  }
}

async function authorizeEvaluatorForSession(session, exam, actor) {
  if (!actor || !actor.role) throw new UnauthorizedError("Authentication required");
  if (actor.role === "Student") throw new UnauthorizedError("Students cannot submit interview feedback");
  if (["Admin", "TPO", "College"].includes(actor.role)) {
    if (
      actor.role !== "Admin" &&
      session.institute_id &&
      actor.instituteId &&
      String(session.institute_id) !== String(actor.instituteId)
    ) {
      throw new UnauthorizedError("Cross-institute feedback access is forbidden");
    }
    return true;
  }

  const isInSessionPanel = (session.interviewers || []).some((i) => String(i.user_id) === String(actor.userId));
  if (isInSessionPanel) return true;

  return authorizeAssignedEvaluatorAccess({
    examId: String(exam._id),
    targetKey: `SESSION:${session._id}`,
    actor,
  });
}

export async function saveOrSubmitFeedback(sessionId, payload = {}, actor) {
  const sessionObjId = toObjectId(sessionId, "sessionId");
  const session = await tbl_interview.findById(sessionObjId).lean();
  if (!session) throw new NotFoundError("Interview session not found");

  const exam = await tbl_exam.findById(session.exam_id).lean();
  if (!exam) throw new NotFoundError("Interview round configuration not found");

  await authorizeEvaluatorForSession(session, exam, actor);

  if (session.session_lifecycle === "CANCELLED" || session.status === INTERVIEW_STATUS.CANCELLED) {
    throw new BadRequestError("Cannot submit feedback for a cancelled interview");
  }

  const action = String(payload.action || "submit").toLowerCase();
  const isSubmit = action === "submit";
  const template = exam.feedback_template || {};

  if (
    isSubmit &&
    template.require_completed_interview !== false &&
    !["COMPLETED", "EVALUATED", "RESULT_PUBLISHED"].includes(session.session_lifecycle) &&
    session.status !== INTERVIEW_STATUS.COMPLETED
  ) {
    throw new BadRequestError("Feedback can only be submitted after the interview is completed");
  }

  // Idempotency check
  if (payload.idempotency_key) {
    const existingByKey = await tbl_interview_feedback
      .findOne({ idempotency_key: String(payload.idempotency_key) })
      .lean();
    if (existingByKey) {
      return { idempotent_replay: true, feedback: existingByKey };
    }
  }

  const rec = String(payload.recommendation || "").toUpperCase();
  if (!VALID_RECOMMENDATIONS.has(rec)) {
    throw new BadRequestError(`Invalid recommendation '${payload.recommendation}'`);
  }

  const cleanRatings = validateCategoryRatings(payload.category_ratings || []);
  if (isSubmit) {
    enforceRequiredFeedbackFields(template, payload);
  }

  const evaluatorObjId = toObjectId(actor.userId, "evaluatorId");
  const existing = await tbl_interview_feedback.findOne({
    session_id: sessionObjId,
    evaluator_id: evaluatorObjId,
    is_consolidated: false,
    status: { $ne: FEEDBACK_STATUS.ARCHIVED },
  });

  if (existing) {
    if (payload.expected_version !== undefined && Number(payload.expected_version) !== Number(existing.feedback_version || 1)) {
      throw new ConflictError("Concurrent feedback edit detected; please refresh and retry");
    }
    if ([FEEDBACK_STATUS.APPROVED, FEEDBACK_STATUS.PUBLISHED].includes(existing.status)) {
      throw new ConflictError(`Feedback in ${existing.status} state cannot be modified directly`);
    }

    existing.category_ratings = cleanRatings;
    if (payload.strengths !== undefined) existing.strengths = String(payload.strengths || "").trim();
    if (payload.improvement_areas !== undefined) existing.improvement_areas = String(payload.improvement_areas || "").trim();
    if (payload.overall_comments !== undefined) existing.overall_comments = String(payload.overall_comments || "").trim();
    if (payload.internal_notes !== undefined) {
      existing.internal_notes = {
        observations: String(payload.internal_notes?.observations || "").trim(),
        concerns: String(payload.internal_notes?.concerns || "").trim(),
        hiring_notes: String(payload.internal_notes?.hiring_notes || "").trim(),
      };
    }
    if (rec) existing.recommendation = rec;

    const nextStatus = isSubmit
      ? template.auto_publish
        ? FEEDBACK_STATUS.PUBLISHED
        : FEEDBACK_STATUS.SUBMITTED
      : FEEDBACK_STATUS.DRAFT;
    existing.status = nextStatus;
    if (isSubmit) existing.submitted_at = new Date();
    if (nextStatus === FEEDBACK_STATUS.PUBLISHED) {
      existing.visibility = FEEDBACK_VISIBILITY.PUBLISHED;
      existing.published_at = new Date();
    }
    existing.feedback_version = (existing.feedback_version || 1) + 1;
    existing.version_history.push({
      version: existing.feedback_version,
      updated_by: evaluatorObjId,
      status: nextStatus,
      reason: isSubmit ? "Submitted" : "Draft updated",
    });
    await existing.save();

    await writeAptitudeAudit({
      actor,
      targetId: existing._id,
      targetModel: "tbl_interview_feedback",
      instituteId: session.institute_id,
      action: isSubmit ? "FEEDBACK_SUBMITTED" : "FEEDBACK_UPDATED",
      metadata: { status: nextStatus, version: existing.feedback_version },
    });

    return { idempotent_replay: false, feedback: existing };
  }

  const nextStatus = isSubmit
    ? template.auto_publish
      ? FEEDBACK_STATUS.PUBLISHED
      : FEEDBACK_STATUS.SUBMITTED
    : FEEDBACK_STATUS.DRAFT;

  const deadlineHours = Number(template.deadline_hours_after_interview || 24);
  const baseTime = session.ended_at || session.scheduled_at || new Date();
  const deadlineAt = new Date(new Date(baseTime).getTime() + deadlineHours * 3600 * 1000);

  const created = await tbl_interview_feedback.create({
    institute_id: session.institute_id || null,
    placement_drive_id: session.placement_drive_id || null,
    application_id: session.application_id || null,
    stage_id: session.stage_id || null,
    exam_id: exam._id,
    session_id: session._id,
    student_id: session.student_id,
    evaluator_id: evaluatorObjId,
    is_consolidated: false,
    category_ratings: cleanRatings,
    strengths: String(payload.strengths || "").trim(),
    improvement_areas: String(payload.improvement_areas || "").trim(),
    overall_comments: String(payload.overall_comments || "").trim(),
    internal_notes: {
      observations: String(payload.internal_notes?.observations || "").trim(),
      concerns: String(payload.internal_notes?.concerns || "").trim(),
      hiring_notes: String(payload.internal_notes?.hiring_notes || "").trim(),
    },
    recommendation: rec,
    visibility: nextStatus === FEEDBACK_STATUS.PUBLISHED ? FEEDBACK_VISIBILITY.PUBLISHED : FEEDBACK_VISIBILITY.INTERNAL_ONLY,
    status: nextStatus,
    deadline_at: deadlineAt,
    submitted_at: isSubmit ? new Date() : null,
    published_at: nextStatus === FEEDBACK_STATUS.PUBLISHED ? new Date() : null,
    idempotency_key: payload.idempotency_key ? String(payload.idempotency_key) : undefined,
    feedback_version: 1,
    version_history: [
      {
        version: 1,
        updated_by: evaluatorObjId,
        status: nextStatus,
        reason: isSubmit ? "Initial submission" : "Draft created",
      },
    ],
  });

  await writeAptitudeAudit({
    actor,
    targetId: created._id,
    targetModel: "tbl_interview_feedback",
    instituteId: session.institute_id,
    action: isSubmit ? "FEEDBACK_SUBMITTED" : "FEEDBACK_CREATED",
    metadata: { status: nextStatus },
  });

  if (isSubmit) {
    import("../readiness/readiness.service.js")
      .then(({ enqueueReadinessRecalculation }) =>
        enqueueReadinessRecalculation({
          studentId: session.student_id,
          instituteId: session.institute_id || null,
          triggerSource: "INTERVIEW_FEEDBACK_SUBMITTED",
          idempotencyKey: `feedback_submit:${String(created._id)}:${created.feedback_version || 1}`,
        }),
      )
      .catch(() => {});
  }

  return { idempotent_replay: false, feedback: created };
}

export async function reviewFeedback(feedbackId, { action, reason = "", expected_version } = {}, actor) {
  const feedback = await tbl_interview_feedback.findById(toObjectId(feedbackId, "feedbackId"));
  if (!feedback) throw new NotFoundError("Feedback not found");

  const exam = await tbl_exam.findById(feedback.exam_id).lean();
  authorizeAptitudeManager(exam || feedback, actor);

  if (expected_version !== undefined && Number(expected_version) !== Number(feedback.feedback_version || 1)) {
    throw new ConflictError("Concurrent feedback review detected; please refresh");
  }

  const act = String(action || "").toLowerCase();
  if (act === "approve") {
    if (feedback.status !== FEEDBACK_STATUS.SUBMITTED && feedback.status !== FEEDBACK_STATUS.REVIEW_REQUIRED) {
      throw new ConflictError(`Cannot approve feedback in ${feedback.status} state`);
    }
    feedback.status = FEEDBACK_STATUS.APPROVED;
    feedback.visibility = FEEDBACK_VISIBILITY.CANDIDATE_VISIBLE;
    feedback.approved_at = new Date();
    feedback.approved_by = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  } else if (act === "reject") {
    if (!reason || !String(reason).trim()) {
      throw new BadRequestError("A reason is required when returning/rejecting feedback");
    }
    feedback.status = FEEDBACK_STATUS.REJECTED;
    feedback.review_reason = String(reason).trim();
  } else {
    throw new BadRequestError(`Unsupported review action '${action}'`);
  }

  feedback.feedback_version = (feedback.feedback_version || 1) + 1;
  feedback.version_history.push({
    version: feedback.feedback_version,
    updated_by: actor.userId ? toObjectId(actor.userId, "actorId") : null,
    status: feedback.status,
    reason: String(reason || (act === "approve" ? "Approved" : "Rejected")).trim(),
  });
  await feedback.save();

  await writeAptitudeAudit({
    actor,
    targetId: feedback._id,
    targetModel: "tbl_interview_feedback",
    instituteId: feedback.institute_id,
    action: act === "approve" ? "FEEDBACK_APPROVED" : "FEEDBACK_REJECTED",
  });

  return feedback;
}

export async function publishFeedback(feedbackId, { expected_version } = {}, actor) {
  const feedback = await tbl_interview_feedback.findById(toObjectId(feedbackId, "feedbackId"));
  if (!feedback) throw new NotFoundError("Feedback not found");

  const exam = await tbl_exam.findById(feedback.exam_id).lean();
  authorizeAptitudeManager(exam || feedback, actor);

  if (expected_version !== undefined && Number(expected_version) !== Number(feedback.feedback_version || 1)) {
    throw new ConflictError("Concurrent publication detected; please refresh");
  }
  if (feedback.status === FEEDBACK_STATUS.PUBLISHED) {
    throw new ConflictError("Feedback is already published");
  }
  if (![FEEDBACK_STATUS.APPROVED, FEEDBACK_STATUS.SUBMITTED].includes(feedback.status)) {
    throw new BadRequestError(`Cannot publish feedback in ${feedback.status} state`);
  }

  const now = new Date();
  feedback.status = FEEDBACK_STATUS.PUBLISHED;
  feedback.visibility = FEEDBACK_VISIBILITY.PUBLISHED;
  feedback.published_at = now;
  feedback.published_by = actor.userId ? toObjectId(actor.userId, "actorId") : null;
  feedback.feedback_version = (feedback.feedback_version || 1) + 1;
  feedback.version_history.push({
    version: feedback.feedback_version,
    updated_by: feedback.published_by,
    status: FEEDBACK_STATUS.PUBLISHED,
    reason: "Published to candidate",
  });
  await feedback.save();

  try {
    if (feedback.application_id && typeof dispatchApplicationNotification === "function") {
      await dispatchApplicationNotification({
        eventType: "APPLICATION_STAGE_CHANGED",
        studentId: feedback.student_id,
        applicationId: feedback.application_id,
        driveId: feedback.placement_drive_id || null,
        instituteId: feedback.institute_id || null,
        title: "Interview Feedback Published",
        message: "Your interview feedback is now available to view.",
      });
    }
  } catch {
    // Non-fatal
  }

  await writeAptitudeAudit({
    actor,
    targetId: feedback._id,
    targetModel: "tbl_interview_feedback",
    instituteId: feedback.institute_id,
    action: "FEEDBACK_PUBLISHED",
  });

  return feedback;
}

export async function consolidatePanelFeedback(sessionId, payload = {}, actor) {
  const sessionObjId = toObjectId(sessionId, "sessionId");
  const session = await tbl_interview.findById(sessionObjId).lean();
  if (!session) throw new NotFoundError("Interview session not found");

  const exam = await tbl_exam.findById(session.exam_id).lean();
  authorizeAptitudeManager(exam || session, actor);

  const individualFeedbacks = await tbl_interview_feedback
    .find({
      session_id: sessionObjId,
      is_consolidated: false,
      status: { $in: [FEEDBACK_STATUS.SUBMITTED, FEEDBACK_STATUS.APPROVED, FEEDBACK_STATUS.PUBLISHED] },
    })
    .lean();

  if (individualFeedbacks.length === 0) {
    throw new BadRequestError("No submitted individual evaluator feedback available to consolidate");
  }

  const consolidated = await tbl_interview_feedback.create({
    institute_id: session.institute_id || null,
    placement_drive_id: session.placement_drive_id || null,
    application_id: session.application_id || null,
    stage_id: session.stage_id || null,
    exam_id: exam._id,
    session_id: session._id,
    student_id: session.student_id,
    evaluator_id: toObjectId(actor.userId, "actorId"),
    is_consolidated: true,
    source_feedback_ids: individualFeedbacks.map((f) => f._id),
    strengths: String(payload.strengths || individualFeedbacks.map((f) => f.strengths).filter(Boolean).join(" | ")).trim(),
    improvement_areas: String(
      payload.improvement_areas || individualFeedbacks.map((f) => f.improvement_areas).filter(Boolean).join(" | "),
    ).trim(),
    overall_comments: String(
      payload.overall_comments || individualFeedbacks.map((f) => f.overall_comments).filter(Boolean).join(" | "),
    ).trim(),
    recommendation: payload.recommendation || "",
    visibility: FEEDBACK_VISIBILITY.CANDIDATE_VISIBLE,
    status: FEEDBACK_STATUS.APPROVED,
    approved_at: new Date(),
    approved_by: toObjectId(actor.userId, "actorId"),
    feedback_version: 1,
    version_history: [
      {
        version: 1,
        updated_by: toObjectId(actor.userId, "actorId"),
        status: FEEDBACK_STATUS.APPROVED,
        reason: "Panel feedback consolidated",
      },
    ],
  });

  await writeAptitudeAudit({
    actor,
    targetId: consolidated._id,
    targetModel: "tbl_interview_feedback",
    instituteId: session.institute_id,
    action: "FEEDBACK_CONSOLIDATED",
    metadata: { source_count: individualFeedbacks.length },
  });

  return consolidated;
}

export async function getStudentPublishedFeedback(sessionId, actor) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Student access required");
  }
  const session = await tbl_interview.findById(toObjectId(sessionId, "sessionId")).lean();
  if (!session) throw new NotFoundError("Interview session not found");
  if (String(session.student_id) !== String(actor.userId)) {
    throw new UnauthorizedError("Cross-student feedback access is forbidden");
  }

  const publishedList = await tbl_interview_feedback
    .find({
      session_id: session._id,
      student_id: toObjectId(actor.userId, "studentId"),
      status: FEEDBACK_STATUS.PUBLISHED,
      visibility: FEEDBACK_VISIBILITY.PUBLISHED,
    })
    .sort({ is_consolidated: -1, published_at: -1 })
    .lean();

  // Strictly strip internal_notes, recommendation, and evaluator identity
  return {
    session_id: String(session._id),
    feedbacks: publishedList.map((f) => ({
      _id: f._id,
      is_consolidated: Boolean(f.is_consolidated),
      category_ratings: f.category_ratings || [],
      strengths: f.strengths,
      improvement_areas: f.improvement_areas,
      overall_comments: f.overall_comments,
      published_at: f.published_at,
    })),
  };
}

export async function getManagerFeedbackDashboard(examId, actor) {
  const exam = await tbl_exam.findById(toObjectId(examId, "examId")).lean();
  if (!exam) throw new NotFoundError("Interview round not found");
  authorizeAptitudeManager(exam, actor);

  const feedbacks = await tbl_interview_feedback
    .find({ exam_id: exam._id, status: { $ne: FEEDBACK_STATUS.ARCHIVED } })
    .populate("student_id", "student_name email")
    .populate("evaluator_id", "name email role")
    .sort({ updatedAt: -1 })
    .lean();

  const now = new Date();
  const recommendationDist = {};
  for (const f of feedbacks) {
    if (f.recommendation) {
      recommendationDist[f.recommendation] = (recommendationDist[f.recommendation] || 0) + 1;
    }
  }

  return {
    exam,
    stats: {
      total: feedbacks.length,
      draft: feedbacks.filter((f) => f.status === FEEDBACK_STATUS.DRAFT).length,
      submitted: feedbacks.filter((f) => f.status === FEEDBACK_STATUS.SUBMITTED).length,
      approved: feedbacks.filter((f) => f.status === FEEDBACK_STATUS.APPROVED).length,
      published: feedbacks.filter((f) => f.status === FEEDBACK_STATUS.PUBLISHED).length,
      overdue: feedbacks.filter(
        (f) => f.status === FEEDBACK_STATUS.DRAFT && f.deadline_at && new Date(f.deadline_at) < now,
      ).length,
      recommendationDistribution: recommendationDist,
    },
    feedbacks,
  };
}
