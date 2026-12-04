import mongoose from "mongoose";
import {
  PERFORMANCE_AREA_STATUS,
  tbl_section_performance_summary,
  tbl_student_performance_snapshot,
  tbl_topic_performance_summary,
} from "./sectionPerformance.model.js";
import TestAttempt from "../preparation/mocktest/testattempt.model.js";
import MockTest from "../preparation/mocktest/mocktest.model.js";
import Question from "../preparation/question/question.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import { tbl_company_mock_attempt_mapping } from "../companyMockTemplate/companyMockTemplate.model.js";
import { tbl_test_series_enrollment } from "../testSeries/testSeries.model.js";
import { tbl_practice_registration } from "../scheduledPractice/scheduledPractice.model.js";
import { tbl_mock_campaign_evaluation } from "../mockCampaign/mockCampaign.model.js";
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
  if (model[method].name !== method) return true;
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
    throw httpError(403, "Only Admin, TPO, or College users can view institutional performance");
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
    return toObjectId(tpoInst, "institute_id");
  }
  const collegeInst = actor.instituteId || actor.collegeId || actor.userId;
  if (!collegeInst) throw httpError(403, "College institute scope is not configured");
  return toObjectId(collegeInst, "institute_id");
}

function round2(val) {
  return Number(Number(val || 0).toFixed(2));
}

function sanitizeCsvCell(val) {
  const str = String(val ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

// ==================== CORE SECTION/TOPIC/DIFFICULTY AGGREGATION ====================

export async function getStudentSectionPerformance(query = {}, actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const targetStudentId =
    actor.role === "Student"
      ? toObjectId(actor.userId, "student_id")
      : toObjectId(query.student_id || actor.userId, "student_id");

  if (actor.role === "Student" && query.student_id && String(query.student_id) !== String(actor.userId)) {
    throw httpError(403, "Students cannot access another student's performance analytics");
  }

  const attemptFilter = {
    student_id: targetStudentId,
    status: "completed", // never count in-progress attempts
  };
  if (query.mock_test_id) attemptFilter.mock_test_id = toObjectId(query.mock_test_id, "mock_test_id");
  if (query.subject_id) attemptFilter.subject_id = toObjectId(query.subject_id, "subject_id");
  if (query.date_from || query.date_to) {
    attemptFilter.completed_at = {};
    if (query.date_from) attemptFilter.completed_at.$gte = new Date(query.date_from);
    if (query.date_to) attemptFilter.completed_at.$lte = new Date(query.date_to);
  }

  const rawAttempts = isModelActive(TestAttempt, "find")
    ? await resolveQuery(TestAttempt.find(attemptFilter))
    : [];

  // Deduplicate attempts by _id
  const seenAttemptIds = new Set();
  const attempts = rawAttempts.filter((a) => {
    const id = String(a._id);
    if (seenAttemptIds.has(id)) return false;
    seenAttemptIds.add(id);
    return true;
  });

  const mockIds = [...new Set(attempts.map((a) => a.mock_test_id).filter(Boolean).map(String))];
  const qIds = [
    ...new Set(
      attempts.flatMap((a) => (a.answers || []).map((ans) => ans.question_id).filter(Boolean).map(String)),
    ),
  ];

  const [mockTests, questions, companyMappings, seriesEnrollments, scheduledRegs, mockCampaignEvals] =
    await Promise.all([
      mockIds.length > 0 && isModelActive(MockTest, "find")
        ? resolveQuery(MockTest.find({ _id: { $in: mockIds } }))
        : [],
      qIds.length > 0 && isModelActive(Question, "find")
        ? resolveQuery(Question.find({ _id: { $in: qIds } }))
        : [],
      isModelActive(tbl_company_mock_attempt_mapping, "find")
        ? resolveQuery(tbl_company_mock_attempt_mapping.find({ student_id: targetStudentId }))
        : [],
      isModelActive(tbl_test_series_enrollment, "find")
        ? resolveQuery(tbl_test_series_enrollment.find({ student_id: targetStudentId }))
        : [],
      isModelActive(tbl_practice_registration, "find")
        ? resolveQuery(tbl_practice_registration.find({ student_id: targetStudentId }))
        : [],
      isModelActive(tbl_mock_campaign_evaluation, "find")
        ? resolveQuery(tbl_mock_campaign_evaluation.find({ student_id: targetStudentId }))
        : [],
    ]);

  const mockMap = new Map(mockTests.map((m) => [String(m._id), m]));
  const qMap = new Map(questions.map((q) => [String(q._id), q]));

  const sectionsMap = new Map();
  const topicsMap = new Map();
  const difficultyMap = new Map(["easy", "medium", "hard"].map((d) => [d, {
    difficulty: d,
    total_questions: 0,
    attempted: 0,
    correct: 0,
    incorrect: 0,
    marks_obtained: 0,
    time_spent_seconds: 0,
  }]));

  const chronological = [...attempts].sort(
    (a, b) =>
      new Date(a.completed_at || a.createdAt || 0) - new Date(b.completed_at || b.createdAt || 0),
  );

  const attemptTrends = [];

  for (const att of chronological) {
    const mock = att.mock_test_id ? mockMap.get(String(att.mock_test_id)) : null;
    const marksPerQ = Number(mock?.marks_per_question ?? 1);
    const negEnabled = Boolean(mock?.negative_marking);
    const negVal = Number(mock?.negative_mark_value ?? 0);

    const maxScore = Number(att.max_score || (att.total_questions || 1) * marksPerQ || 1);
    const normPct =
      att.percentage !== undefined && att.percentage !== null
        ? Number(att.percentage)
        : round2(Math.max(0, (Number(att.score || 0) / maxScore) * 100));

    attemptTrends.push({
      attempt_id: String(att._id),
      title: mock?.title || att.test_type || "Assessment",
      completed_at: att.completed_at || att.createdAt || null,
      raw_score: Number(att.score || 0),
      max_score: maxScore,
      normalized_percentage: normPct,
    });

    for (const ans of att.answers || []) {
      const q = qMap.get(String(ans.question_id));
      const sectionName = (ans.section_name || q?.category || "General").trim() || "General";
      const difficulty = (q?.difficulty || "medium").toLowerCase();
      const topicList = Array.isArray(q?.tags) && q.tags.length > 0 ? q.tags : [sectionName];

      if (query.section && sectionName.toLowerCase() !== String(query.section).toLowerCase()) {
        continue;
      }
      if (query.difficulty && difficulty !== String(query.difficulty).toLowerCase()) {
        continue;
      }
      if (
        query.topic &&
        !topicList.some((t) => String(t).toLowerCase() === String(query.topic).toLowerCase())
      ) {
        continue;
      }

      const isSkipped = Boolean(ans.is_skipped || ans.selected_option === undefined || ans.selected_option < 0);
      const isCorrect = !isSkipped && Boolean(ans.is_correct);
      const isIncorrect = !isSkipped && !isCorrect;
      const partial = Number(ans.partial_marks || 0);
      const timeSec = Number(ans.time_spent_seconds || 0);

      let qMarks = 0;
      let qNeg = 0;
      if (isCorrect) qMarks = marksPerQ;
      else if (partial > 0) qMarks = partial;
      else if (isIncorrect && negEnabled) {
        qMarks = -negVal;
        qNeg = negVal;
      }

      // Section accumulation
      if (!sectionsMap.has(sectionName)) {
        sectionsMap.set(sectionName, {
          section_name: sectionName,
          total_questions: 0,
          attempted_questions: 0,
          correct_answers: 0,
          incorrect_answers: 0,
          unanswered_questions: 0,
          total_marks: 0,
          marks_obtained: 0,
          negative_marks: 0,
          time_spent_seconds: 0,
        });
      }
      const sec = sectionsMap.get(sectionName);
      sec.total_questions += 1;
      sec.total_marks += marksPerQ;
      sec.marks_obtained += qMarks;
      sec.negative_marks += qNeg;
      sec.time_spent_seconds += timeSec;
      if (isSkipped) sec.unanswered_questions += 1;
      else {
        sec.attempted_questions += 1;
        if (isCorrect) sec.correct_answers += 1;
        else sec.incorrect_answers += 1;
      }

      // Difficulty accumulation
      const diffBucket = difficultyMap.get(difficulty) || difficultyMap.get("medium");
      diffBucket.total_questions += 1;
      diffBucket.marks_obtained += qMarks;
      diffBucket.time_spent_seconds += timeSec;
      if (!isSkipped) {
        diffBucket.attempted += 1;
        if (isCorrect) diffBucket.correct += 1;
        else diffBucket.incorrect += 1;
      }

      // Topic accumulation
      for (const topicName of topicList) {
        const key = `${sectionName}::${topicName}`;
        if (!topicsMap.has(key)) {
          topicsMap.set(key, {
            section_name: sectionName,
            topic_name: topicName,
            attempted_questions: 0,
            correct_answers: 0,
            incorrect_answers: 0,
            marks_obtained: 0,
            time_spent_seconds: 0,
          });
        }
        const top = topicsMap.get(key);
        top.marks_obtained += qMarks;
        top.time_spent_seconds += timeSec;
        if (!isSkipped) {
          top.attempted_questions += 1;
          if (isCorrect) top.correct_answers += 1;
          else top.incorrect_answers += 1;
        }
      }
    }
  }

  const minAttempts = Number(query.min_attempts || 3);
  const strongThreshold = Number(query.strong_threshold || 75);
  const weakThreshold = Number(query.weak_threshold || 50);

  const sections = Array.from(sectionsMap.values()).map((s) => {
    const accuracy = s.attempted_questions > 0 ? round2((s.correct_answers / s.attempted_questions) * 100) : 0;
    const completion = s.total_questions > 0 ? round2((s.attempted_questions / s.total_questions) * 100) : 0;
    const sectionPct = s.total_marks > 0 ? round2(Math.max(0, (s.marks_obtained / s.total_marks) * 100)) : 0;
    const avgTime = s.attempted_questions > 0 ? round2(s.time_spent_seconds / s.attempted_questions) : 0;

    let classification = PERFORMANCE_AREA_STATUS.AVERAGE;
    if (s.attempted_questions < minAttempts) classification = PERFORMANCE_AREA_STATUS.INSUFFICIENT_DATA;
    else if (accuracy >= strongThreshold) classification = PERFORMANCE_AREA_STATUS.STRONG;
    else if (accuracy < weakThreshold) classification = PERFORMANCE_AREA_STATUS.WEAK;

    return {
      ...s,
      marks_obtained: round2(s.marks_obtained),
      negative_marks: round2(s.negative_marks),
      accuracy_percentage: accuracy,
      completion_percentage: completion,
      section_percentage: sectionPct,
      avg_time_per_question_seconds: avgTime,
      classification,
    };
  });

  const topics = Array.from(topicsMap.values()).map((t) => {
    const accuracy = t.attempted_questions > 0 ? round2((t.correct_answers / t.attempted_questions) * 100) : 0;
    let classification = PERFORMANCE_AREA_STATUS.AVERAGE;
    if (t.attempted_questions < minAttempts) classification = PERFORMANCE_AREA_STATUS.INSUFFICIENT_DATA;
    else if (accuracy >= strongThreshold) classification = PERFORMANCE_AREA_STATUS.STRONG;
    else if (accuracy < weakThreshold) classification = PERFORMANCE_AREA_STATUS.WEAK;
    return {
      ...t,
      marks_obtained: round2(t.marks_obtained),
      accuracy_percentage: accuracy,
      classification,
    };
  });

  const difficulty_breakdown = Array.from(difficultyMap.values()).map((d) => ({
    ...d,
    marks_obtained: round2(d.marks_obtained),
    accuracy_percentage: d.attempted > 0 ? round2((d.correct / d.attempted) * 100) : 0,
    avg_time_seconds: d.attempted > 0 ? round2(d.time_spent_seconds / d.attempted) : 0,
  }));

  const classifiedSections = sections.filter(
    (s) => s.classification !== PERFORMANCE_AREA_STATUS.INSUFFICIENT_DATA,
  );
  const sortedByAcc = [...classifiedSections].sort(
    (a, b) => b.accuracy_percentage - a.accuracy_percentage,
  );
  const strongestSection = sortedByAcc.length > 0 ? sortedByAcc[0].section_name : null;
  const weakestSection = sortedByAcc.length > 1 ? sortedByAcc[sortedByAcc.length - 1].section_name : null;

  const pcts = attemptTrends.map((t) => t.normalized_percentage);
  const highestPct = pcts.length > 0 ? Math.max(...pcts) : 0;
  const lowestPct = pcts.length > 0 ? Math.min(...pcts) : 0;
  const avgPct = pcts.length > 0 ? round2(pcts.reduce((s, v) => s + v, 0) / pcts.length) : 0;
  const improvementPct =
    pcts.length >= 2 ? round2(pcts[pcts.length - 1] - pcts[0]) : 0;

  const recommendations = [];
  for (const sec of sections) {
    if (sec.classification === PERFORMANCE_AREA_STATUS.WEAK) {
      recommendations.push({
        type: "WEAK_SECTION",
        message: `Improve ${sec.section_name} accuracy (currently ${sec.accuracy_percentage}%)`,
        link: "/dashboard/student/preparation/subjects",
      });
    } else if (sec.avg_time_per_question_seconds > 90) {
      recommendations.push({
        type: "TIME_MANAGEMENT",
        message: `Reduce average time per question in ${sec.section_name} (${sec.avg_time_per_question_seconds}s)`,
        link: "/dashboard/student/preparation/scheduled-tests",
      });
    }
  }
  if (attempts.length === 0) {
    recommendations.push({
      type: "GET_STARTED",
      message: "Attempt a mock test or company template to unlock section-wise insights",
      link: "/dashboard/student/preparation/company-mocks",
    });
  }

  return {
    summary: {
      total_tests_attempted: attempts.length,
      overall_accuracy:
        sections.reduce((s, x) => s + x.attempted_questions, 0) > 0
          ? round2(
              (sections.reduce((s, x) => s + x.correct_answers, 0) /
                sections.reduce((s, x) => s + x.attempted_questions, 0)) *
                100,
            )
          : 0,
      strongest_section: strongestSection,
      weakest_section: weakestSection,
      highest_score_pct: highestPct,
      lowest_score_pct: lowestPct,
      average_score_pct: avgPct,
      improvement_percentage: improvementPct,
      normalization_method: "PERCENTAGE_OF_MAX_SCORE",
    },
    sections,
    topics,
    difficulty_breakdown,
    trends: attemptTrends,
    strong_areas: sections.filter((s) => s.classification === PERFORMANCE_AREA_STATUS.STRONG),
    weak_areas: sections.filter((s) => s.classification === PERFORMANCE_AREA_STATUS.WEAK),
    insufficient_data_areas: sections.filter(
      (s) => s.classification === PERFORMANCE_AREA_STATUS.INSUFFICIENT_DATA,
    ),
    recommendations,
    integrations: {
      company_mock_attempts: companyMappings.length,
      test_series_enrollments: seriesEnrollments.length,
      scheduled_practice_registrations: scheduledRegs.length,
      mock_campaign_evaluations: mockCampaignEvals.length,
    },
  };
}

export async function compareStudentAttempts(attemptIds = [], actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  if (!Array.isArray(attemptIds) || attemptIds.length < 2) {
    throw httpError(400, "At least 2 attempt IDs are required for comparison");
  }
  const objectIds = attemptIds.map((id) => toObjectId(id, "attemptId"));
  const attempts = await resolveQuery(TestAttempt.find({ _id: { $in: objectIds }, status: "completed" }));
  for (const att of attempts) {
    if (actor.role === "Student" && String(att.student_id) !== String(actor.userId)) {
      throw httpError(403, "Cannot compare another student's attempts");
    }
  }
  const compared = attempts.map((a) => ({
    attempt_id: String(a._id),
    score: Number(a.score || 0),
    max_score: Number(a.max_score || 1),
    normalized_percentage: Number(a.percentage ?? round2((Number(a.score || 0) / Number(a.max_score || 1)) * 100)),
    correct_answers: Number(a.correct_answers || 0),
    wrong_answers: Number(a.wrong_answers || 0),
    completed_at: a.completed_at || null,
  }));
  return {
    normalization_method: "PERCENTAGE_OF_MAX_SCORE",
    attempts: compared,
  };
}

// ==================== ADMIN / TPO ANALYTICS & EXPORT ====================

export async function getAdminSectionPerformance(query = {}, actor = {}) {
  const instituteId = await resolveManagerInstitute(actor, query);
  const stuFilter = instituteId ? { institute_id: instituteId } : {};
  if (query.department_id) stuFilter.branch_id = toObjectId(query.department_id, "department_id");
  if (query.course_id) stuFilter.degree_id = toObjectId(query.course_id, "course_id");
  if (query.batch) stuFilter.academic_batch = String(query.batch);

  const students = isModelActive(tbl_student, "find")
    ? await resolveQuery(tbl_student.find(stuFilter))
    : [];
  const studentIds = students.map((s) => s._id);

  const summaries =
    studentIds.length > 0 && isModelActive(tbl_section_performance_summary, "find")
      ? await resolveQuery(
          tbl_section_performance_summary.find({ student_id: { $in: studentIds } }),
        )
      : [];

  const sectionAgg = new Map();
  for (const row of summaries) {
    if (!sectionAgg.has(row.section_name)) {
      sectionAgg.set(row.section_name, {
        section_name: row.section_name,
        entries: 0,
        accuracy_sum: 0,
        score_pct_sum: 0,
      });
    }
    const bucket = sectionAgg.get(row.section_name);
    bucket.entries += 1;
    bucket.accuracy_sum += Number(row.accuracy_percentage || 0);
    bucket.score_pct_sum += Number(row.section_percentage || 0);
  }

  const section_analytics = Array.from(sectionAgg.values()).map((b) => ({
    section_name: b.section_name,
    total_records: b.entries,
    average_accuracy: round2(b.accuracy_sum / b.entries),
    average_section_percentage: round2(b.score_pct_sum / b.entries),
  }));

  const sortedWeakest = [...section_analytics].sort(
    (a, b) => a.average_accuracy - b.average_accuracy,
  );

  return {
    total_students: students.length,
    section_analytics,
    weakest_sections: sortedWeakest.slice(0, 5),
  };
}

export async function exportSectionPerformanceCsv(query = {}, actor = {}) {
  const report = await getStudentSectionPerformance(query, actor);
  const headers = [
    "Section Name",
    "Total Questions",
    "Attempted",
    "Correct",
    "Incorrect",
    "Unanswered",
    "Marks Obtained",
    "Negative Marks",
    "Accuracy (%)",
    "Time Spent (s)",
    "Classification",
  ];
  const rows = report.sections.map((s) => [
    s.section_name,
    s.total_questions,
    s.attempted_questions,
    s.correct_answers,
    s.incorrect_answers,
    s.unanswered_questions,
    s.marks_obtained,
    s.negative_marks,
    s.accuracy_percentage,
    s.time_spent_seconds,
    s.classification,
  ]);

  const csvLines = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(",")),
  ];
  return csvLines.join("\n");
}

// Keep unused model imports referenced cleanly for index/snapshot utilities
export async function refreshStudentPerformanceSnapshot(studentId) {
  const report = await getStudentSectionPerformance({}, { userId: String(studentId), role: "Student" });
  if (isModelActive(tbl_student_performance_snapshot, "findOneAndUpdate")) {
    await tbl_student_performance_snapshot.findOneAndUpdate(
      { student_id: toObjectId(studentId, "student_id") },
      {
        total_tests_attempted: report.summary.total_tests_attempted,
        overall_accuracy: report.summary.overall_accuracy,
        strongest_section: report.summary.strongest_section,
        weakest_section: report.summary.weakest_section,
        improvement_percentage: report.summary.improvement_percentage,
        snapshot_at: new Date(),
      },
      { upsert: true, new: true },
    );
  }
  if (isModelActive(tbl_topic_performance_summary, "find")) {
    // Available for scheduled background sync
  }
  return report;
}
