import mongoose from "mongoose";
import tbl_assessment_integration_mapping, {
  ASSESSMENT_SOURCE_TYPE,
} from "./examIntegration.model.js";
import TestAttempt from "../preparation/mocktest/testattempt.model.js";
import MockTest from "../preparation/mocktest/mocktest.model.js";
import Question from "../preparation/question/question.model.js";
import { startSeriesTest } from "../testSeries/testSeries.service.js";
import { startScheduledPracticeTest } from "../scheduledPractice/scheduledPractice.service.js";
import { startCompanyMockAttempt } from "../companyMockTemplate/companyMockTemplate.service.js";
import tbl_mock_placement_campaign, {
  MOCK_CAMPAIGN_STATUS,
  MOCK_DECISION_STATUS,
  tbl_mock_campaign_evaluation,
  tbl_mock_campaign_registration,
  tbl_mock_campaign_stage,
} from "../mockCampaign/mockCampaign.model.js";
import tbl_assignment, {
  ASSIGNMENT_STATUS,
  ASSIGNMENT_TYPE,
  SUBMISSION_STATUS,
  tbl_assignment_allocation,
  tbl_assignment_submission,
} from "../assignment/assignment.model.js";
import {
  PRACTICE_REGISTRATION_STATUS,
  tbl_practice_registration,
} from "../scheduledPractice/scheduledPractice.model.js";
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

function assertStudentActor(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (actor.role !== "Student") {
    throw httpError(403, "Only students can launch or attempt assessments");
  }
  return toObjectId(actor.userId, "student_id");
}

function sanitizeQuestionsForStudent(questions = []) {
  return questions.map((q) => {
    const obj = typeof q.toObject === "function" ? q.toObject() : { ...q };
    delete obj.correct_option_index;
    delete obj.explanation;
    if (Array.isArray(obj.options)) {
      obj.options = obj.options.map((opt) => ({ _id: opt._id, text: opt.text }));
    }
    return obj;
  });
}

async function recordIntegrationMapping({
  sourceType,
  sourceId,
  subSourceId = null,
  mockTestId,
  studentId,
  attemptId,
}) {
  if (!isModelActive(tbl_assessment_integration_mapping, "findOne")) return null;
  const existing = await tbl_assessment_integration_mapping.findOne({ attempt_id: attemptId });
  if (existing) return existing;
  return tbl_assessment_integration_mapping.create({
    source_type: sourceType,
    source_id: toObjectId(sourceId, "sourceId"),
    sub_source_id: subSourceId ? toObjectId(subSourceId, "subSourceId") : null,
    mock_test_id: toObjectId(mockTestId, "mockTestId"),
    student_id: studentId,
    attempt_id: attemptId,
  });
}

// ==================== UNIFIED LAUNCH WORKFLOW ====================

export async function launchUnifiedAssessment(
  sourceType,
  sourceId,
  payload = {},
  actor = {},
  now = new Date(),
) {
  const studentId = assertStudentActor(actor);
  const type = String(sourceType || "").toUpperCase();

  if (!Object.values(ASSESSMENT_SOURCE_TYPE).includes(type)) {
    throw httpError(400, `Unsupported assessment sourceType: ${sourceType}`);
  }

  let launchResult;
  let mockTestId;
  let subSourceId = null;

  if (type === ASSESSMENT_SOURCE_TYPE.TEST_SERIES) {
    const itemId = payload.test_item_id || payload.mock_test_id;
    if (!itemId) throw httpError(400, "test_item_id is required for TEST_SERIES");
    launchResult = await startSeriesTest(sourceId, itemId, actor);
    mockTestId = launchResult.attempt?.mock_test_id || payload.mock_test_id;
    subSourceId = itemId;
  } else if (type === ASSESSMENT_SOURCE_TYPE.SCHEDULED_PRACTICE) {
    launchResult = await startScheduledPracticeTest(sourceId, actor, now);
    mockTestId = launchResult.attempt?.mock_test_id;
  } else if (type === ASSESSMENT_SOURCE_TYPE.COMPANY_MOCK) {
    launchResult = await startCompanyMockAttempt(sourceId, actor, now);
    mockTestId = launchResult.attempt?.mock_test_id;
  } else if (type === ASSESSMENT_SOURCE_TYPE.MOCK_CAMPAIGN) {
    const campId = toObjectId(sourceId, "campaignId");
    const campaign = await tbl_mock_placement_campaign.findById(campId);
    if (!campaign || campaign.is_deleted) throw httpError(404, "Mock placement campaign not found");
    if (
      ![
        MOCK_CAMPAIGN_STATUS.PUBLISHED,
        MOCK_CAMPAIGN_STATUS.REGISTRATION_OPEN,
        MOCK_CAMPAIGN_STATUS.ONGOING,
      ].includes(campaign.status)
    ) {
      throw httpError(403, "Mock campaign is not active for assessments");
    }
    const reg = await tbl_mock_campaign_registration.findOne({
      campaign_id: campId,
      student_id: studentId,
    });
    if (!reg || reg.status === "CANCELLED" || reg.status === "REJECTED") {
      throw httpError(403, "Active campaign registration is required");
    }
    if (!payload.stage_id) throw httpError(400, "stage_id is required for MOCK_CAMPAIGN");
    const stage = await tbl_mock_campaign_stage.findById(toObjectId(payload.stage_id, "stage_id"));
    if (!stage || String(stage.campaign_id) !== String(campId) || !stage.is_enabled) {
      throw httpError(404, "Enabled campaign stage not found");
    }
    if (!stage.mock_test_id) {
      throw httpError(400, "No exam engine mock test linked to this campaign stage");
    }
    subSourceId = stage._id;
    mockTestId = stage.mock_test_id;

    const mockTest = await MockTest.findById(mockTestId);
    if (!mockTest) throw httpError(404, "Linked mock test not found");
    const existing = await TestAttempt.findOne({
      student_id: studentId,
      mock_test_id: mockTest._id,
      status: "in_progress",
    });
    if (existing) {
      const qs = await resolveQuery(
        Question.find({ _id: { $in: existing.answers.map((a) => a.question_id) } }),
      );
      const elapsedMs = now.getTime() - new Date(existing.started_at || now).getTime();
      launchResult = {
        attempt: existing,
        questions: sanitizeQuestionsForStudent(qs),
        resumed: true,
        remaining_seconds: Math.max(
          0,
          Math.ceil(((mockTest.duration_minutes || 30) * 60 * 1000 - elapsedMs) / 1000),
        ),
      };
    } else {
      const qs = await resolveQuery(Question.find({ _id: { $in: mockTest.questions || [] } }));
      const durationMs = (mockTest.duration_minutes || 30) * 60 * 1000;
      const attempt = await TestAttempt.create({
        student_id: studentId,
        test_type: "mock_test",
        mock_test_id: mockTest._id,
        total_questions: qs.length,
        max_score: qs.length * (mockTest.marks_per_question || 1),
        answers: qs.map((q) => ({ question_id: q._id, selected_option: -1 })),
        started_at: now,
        expires_at: new Date(now.getTime() + durationMs),
      });
      launchResult = {
        attempt,
        questions: sanitizeQuestionsForStudent(qs),
        resumed: false,
        remaining_seconds: (mockTest.duration_minutes || 30) * 60,
      };
    }
  } else if (type === ASSESSMENT_SOURCE_TYPE.ASSIGNMENT_OBJECTIVE) {
    const assignId = toObjectId(sourceId, "assignmentId");
    const assignment = await tbl_assignment.findById(assignId);
    if (!assignment || assignment.is_deleted) throw httpError(404, "Assignment not found");
    if (![ASSIGNMENT_TYPE.MCQ, ASSIGNMENT_TYPE.MULTIPLE_SELECT].includes(assignment.assignment_type)) {
      throw httpError(
        400,
        "Only objective MCQ/MULTIPLE_SELECT assignments can be launched via the Exam Engine",
      );
    }
    if ([ASSIGNMENT_STATUS.DRAFT, ASSIGNMENT_STATUS.CLOSED, ASSIGNMENT_STATUS.ARCHIVED].includes(assignment.status)) {
      throw httpError(403, "Assignment is not open");
    }
    if (assignment.visibility !== "ALL_INSTITUTE" && isModelActive(tbl_assignment_allocation, "findOne")) {
      const alloc = await tbl_assignment_allocation.findOne({
        assignment_id: assignId,
        student_id: studentId,
      });
      if (!alloc) throw httpError(403, "You are not allocated to this assignment");
    }
    if (!payload.mock_test_id) {
      throw httpError(400, "mock_test_id is required to launch objective assignment in Exam Engine");
    }
    mockTestId = toObjectId(payload.mock_test_id, "mock_test_id");
    const mockTest = await MockTest.findById(mockTestId);
    if (!mockTest) throw httpError(404, "Linked mock test not found");
    const qs = await resolveQuery(Question.find({ _id: { $in: mockTest.questions || [] } }));
    const durationMs = (mockTest.duration_minutes || 30) * 60 * 1000;
    const attempt = await TestAttempt.create({
      student_id: studentId,
      test_type: "mock_test",
      mock_test_id: mockTest._id,
      total_questions: qs.length,
      max_score: assignment.total_marks || qs.length,
      answers: qs.map((q) => ({ question_id: q._id, selected_option: -1 })),
      started_at: now,
      expires_at: new Date(now.getTime() + durationMs),
    });
    launchResult = {
      attempt,
      questions: sanitizeQuestionsForStudent(qs),
      resumed: false,
      remaining_seconds: (mockTest.duration_minutes || 30) * 60,
    };
  }

  if (launchResult?.attempt?._id && mockTestId) {
    await recordIntegrationMapping({
      sourceType: type,
      sourceId,
      subSourceId,
      mockTestId,
      studentId,
      attemptId: launchResult.attempt._id,
    });
  }

  return { source_type: type, source_id: String(sourceId), ...launchResult };
}

// ==================== RESUME, AUTOSAVE & UNIFIED SUBMISSION ====================

export async function getUnifiedAttemptState(attemptId, actor = {}, now = new Date()) {
  const studentId = assertStudentActor(actor);
  const attempt = await TestAttempt.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw httpError(404, "Test attempt not found");
  if (String(attempt.student_id) !== String(studentId)) {
    throw httpError(403, "Cannot access another student's attempt");
  }

  const mockTest = attempt.mock_test_id ? await MockTest.findById(attempt.mock_test_id) : null;
  const durationMinutes = mockTest?.duration_minutes || 30;
  const elapsedMs = now.getTime() - new Date(attempt.started_at || now).getTime();
  const remainingSeconds =
    attempt.status === "completed"
      ? 0
      : Math.max(0, Math.ceil((durationMinutes * 60 * 1000 - elapsedMs) / 1000));

  const qIds = (attempt.answers || []).map((a) => a.question_id);
  const qs = qIds.length > 0 ? await resolveQuery(Question.find({ _id: { $in: qIds } })) : [];

  return {
    attempt,
    questions: sanitizeQuestionsForStudent(qs),
    remaining_seconds: remainingSeconds,
    is_expired: attempt.status !== "completed" && remainingSeconds <= 0,
  };
}

export async function saveUnifiedAnswers(attemptId, answers = [], actor = {}, now = new Date()) {
  const studentId = assertStudentActor(actor);
  const attempt = await TestAttempt.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw httpError(404, "Test attempt not found");
  if (String(attempt.student_id) !== String(studentId)) {
    throw httpError(403, "Cannot update another student's attempt");
  }
  if (attempt.status === "completed") {
    throw httpError(409, "Cannot modify answers on a completed attempt");
  }

  const mockTest = attempt.mock_test_id ? await MockTest.findById(attempt.mock_test_id) : null;
  const durationMinutes = mockTest?.duration_minutes || 30;
  const elapsedMs = now.getTime() - new Date(attempt.started_at || now).getTime();
  if (elapsedMs > durationMinutes * 60 * 1000) {
    // Auto-submit on expiry!
    return submitUnifiedAttempt(attemptId, answers, actor, now, true);
  }

  const incomingMap = new Map(
    (answers || []).map((a) => [String(a.question_id), a]),
  );
  attempt.answers = (attempt.answers || []).map((existing) => {
    const upd = incomingMap.get(String(existing.question_id));
    if (!upd) return existing;
    const sel = upd.selected_option !== undefined ? Number(upd.selected_option) : existing.selected_option;
    return {
      ...existing,
      selected_option: sel,
      is_skipped: sel < 0,
      time_spent_seconds:
        upd.time_spent_seconds !== undefined
          ? Number(upd.time_spent_seconds)
          : existing.time_spent_seconds || 0,
    };
  });

  if (typeof attempt.save === "function") await attempt.save();
  return { saved: true, attempt };
}

export async function submitUnifiedAttempt(
  attemptId,
  answers = [],
  actor = {},
  now = new Date(),
  autoSubmitted = false,
) {
  const studentId = assertStudentActor(actor);
  const attempt = await TestAttempt.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw httpError(404, "Test attempt not found");
  if (String(attempt.student_id) !== String(studentId)) {
    throw httpError(403, "Cannot submit another student's attempt");
  }
  if (attempt.status === "completed") {
    throw httpError(409, "Attempt has already been submitted", "DUPLICATE_SUBMISSION");
  }

  const mockTest = attempt.mock_test_id ? await MockTest.findById(attempt.mock_test_id) : null;
  const marksPerQ = Number(mockTest?.marks_per_question ?? 1);
  const negEnabled = Boolean(mockTest?.negative_marking);
  const negVal = Number(mockTest?.negative_mark_value ?? 0.25);
  const passingPct = Number(mockTest?.passing_percentage ?? 40);

  const qIds = (attempt.answers || []).map((a) => a.question_id);
  const questions = qIds.length > 0 ? await resolveQuery(Question.find({ _id: { $in: qIds } })) : [];
  const qMap = new Map(questions.map((q) => [String(q._id), q]));
  const incomingMap = new Map((answers || []).map((a) => [String(a.question_id), a]));

  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  let score = 0;

  attempt.answers = (attempt.answers || []).map((ans) => {
    const qIdStr = String(ans.question_id);
    const upd = incomingMap.get(qIdStr);
    const selected =
      upd && upd.selected_option !== undefined ? Number(upd.selected_option) : Number(ans.selected_option ?? -1);
    const q = qMap.get(qIdStr);
    const isSkipped = selected < 0;
    const isCorrect = !isSkipped && q && Number(q.correct_option_index) === selected;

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
      time_spent_seconds:
        upd?.time_spent_seconds !== undefined
          ? Number(upd.time_spent_seconds)
          : ans.time_spent_seconds || 0,
    };
  });

  const maxScore = Number(attempt.max_score || qIds.length * marksPerQ || 1);
  const finalScore = Number(score.toFixed(2));
  const percentage = Number(Math.max(0, (finalScore / maxScore) * 100).toFixed(2));

  attempt.correct_answers = correctCount;
  attempt.wrong_answers = wrongCount;
  attempt.skipped_questions = skippedCount;
  attempt.score = finalScore;
  attempt.max_score = maxScore;
  attempt.percentage = percentage;
  attempt.passed = percentage >= passingPct;
  attempt.status = "completed";
  attempt.completed_at = now;
  if (typeof attempt.save === "function") await attempt.save();

  // Retryable downstream sync (never corrupts authoritative exam submission!)
  let downstreamSynced = true;
  let downstreamError = "";
  const mapping = isModelActive(tbl_assessment_integration_mapping, "findOne")
    ? await tbl_assessment_integration_mapping.findOne({ attempt_id: attempt._id })
    : null;

  if (mapping) {
    try {
      if (
        mapping.source_type === ASSESSMENT_SOURCE_TYPE.SCHEDULED_PRACTICE &&
        isModelActive(tbl_practice_registration, "findOne")
      ) {
        const reg = await tbl_practice_registration.findOne({
          schedule_id: mapping.source_id,
          student_id: studentId,
        });
        if (reg) {
          reg.status = PRACTICE_REGISTRATION_STATUS.COMPLETED;
          if (typeof reg.save === "function") await reg.save();
        }
      } else if (
        mapping.source_type === ASSESSMENT_SOURCE_TYPE.MOCK_CAMPAIGN &&
        mapping.sub_source_id &&
        isModelActive(tbl_mock_campaign_evaluation, "create")
      ) {
        await tbl_mock_campaign_evaluation.create({
          campaign_id: mapping.source_id,
          stage_id: mapping.sub_source_id,
          student_id: studentId,
          evaluator_id: studentId,
          score: finalScore,
          max_score: maxScore,
          decision: attempt.passed ? MOCK_DECISION_STATUS.QUALIFIED : MOCK_DECISION_STATUS.REJECTED,
        });
      } else if (
        mapping.source_type === ASSESSMENT_SOURCE_TYPE.ASSIGNMENT_OBJECTIVE &&
        isModelActive(tbl_assignment_submission, "findOne")
      ) {
        const sub = await tbl_assignment_submission.findOne({
          assignment_id: mapping.source_id,
          student_id: studentId,
        });
        if (sub) {
          sub.marks_obtained = finalScore;
          sub.status = SUBMISSION_STATUS.EVALUATED;
          sub.submitted_at = now;
          if (typeof sub.save === "function") await sub.save();
        } else if (isModelActive(tbl_assignment_submission, "create")) {
          const assign = isModelActive(tbl_assignment, "findById")
            ? await resolveQuery(tbl_assignment.findById(mapping.source_id))
            : null;
          await tbl_assignment_submission.create({
            assignment_id: mapping.source_id,
            institute_id: assign?.institute_id || null,
            student_id: studentId,
            attempt_number: 1,
            status: SUBMISSION_STATUS.EVALUATED,
            submitted_at: now,
            marks_obtained: finalScore,
            results_published: Boolean(assign?.results_published),
          });
        }
      }
    } catch (err) {
      downstreamSynced = false;
      downstreamError = err.message || "Downstream sync error";
    }

    mapping.downstream_synced = downstreamSynced;
    mapping.downstream_synced_at = downstreamSynced ? now : null;
    mapping.downstream_sync_error = downstreamError;
    if (typeof mapping.save === "function") await mapping.save();
  }

  return {
    attempt,
    auto_submitted: autoSubmitted,
    downstream_synced: downstreamSynced,
  };
}

export async function getUnifiedAttemptResult(attemptId, actor = {}) {
  const studentId = assertStudentActor(actor);
  const attempt = await TestAttempt.findById(toObjectId(attemptId, "attemptId"));
  if (!attempt) throw httpError(404, "Test attempt not found");
  if (String(attempt.student_id) !== String(studentId)) {
    throw httpError(403, "Cannot view another student's result");
  }
  if (attempt.status !== "completed") {
    throw httpError(400, "Result is not available until the attempt is submitted");
  }
  return {
    attempt_id: String(attempt._id),
    score: attempt.score,
    max_score: attempt.max_score,
    percentage: attempt.percentage,
    passed: attempt.passed,
    correct_answers: attempt.correct_answers,
    wrong_answers: attempt.wrong_answers,
    skipped_questions: attempt.skipped_questions,
    completed_at: attempt.completed_at,
  };
}
