import mongoose from "mongoose";
import {
  tbl_trainer_profile,
  tbl_training_attendance,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_program,
  tbl_training_progress,
  tbl_training_session,
} from "./training.model.js";
import { computeAttendanceMetrics } from "./training.service.js";
import tbl_assignment, { MODULE_SCOPE, SUBMISSION_STATUS, tbl_assignment_submission } from "../assignment/assignment.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_paper from "../exam/paper.model.js";
import tbl_training_certificate, { CERTIFICATE_STATUSES } from "../certificate/certificate.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);
const ACTIVE_ENROLLMENT_STATUSES = new Set(["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"]);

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

function resolveAnalyticsScope(actor = {}, query = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!MANAGER_ROLES.has(actor.role) && actor.role !== "Student") {
    throw httpError(403, "Unauthorized analytics access");
  }
  const inst = query.institute_id || query.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && actor.role !== "Student" && !inst) {
    throw httpError(403, "Institute scope is not configured");
  }
  if (actor.role !== "Admin" && actor.instituteId && query.institute_id && String(query.institute_id) !== String(actor.instituteId)) {
    throw httpError(403, "Cross-institute analytics access denied");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function loadScopedTrainingDataset(query = {}, actor = {}) {
  const instituteId = resolveAnalyticsScope(actor, query);
  const instFilter = instituteId ? { institute_id: instituteId } : {};

  const progFilter = { is_deleted: { $ne: true }, ...instFilter };
  if (query.program_id) progFilter._id = toObjectId(query.program_id, "program_id");
  if (query.category) progFilter.category = query.category;

  const batchFilter = { is_deleted: { $ne: true }, ...instFilter };
  if (query.program_id) batchFilter.program_id = toObjectId(query.program_id, "program_id");
  if (query.batch_id) batchFilter._id = toObjectId(query.batch_id, "batch_id");

  const [programs, batches, enrollments, sessions, attendance, assignments, submissions, exams, papers, progressDocs, certificates, trainers] =
    await Promise.all([
      isModelActive(tbl_training_program, "find") ? resolveQuery(tbl_training_program.find(progFilter)) : [],
      isModelActive(tbl_training_batch, "find") ? resolveQuery(tbl_training_batch.find(batchFilter)) : [],
      isModelActive(tbl_training_enrollment, "find")
        ? resolveQuery(tbl_training_enrollment.find(instFilter).populate("student_id", "student_name email branch_id degree_id"))
        : [],
      isModelActive(tbl_training_session, "find") ? resolveQuery(tbl_training_session.find(instFilter)) : [],
      isModelActive(tbl_training_attendance, "find") ? resolveQuery(tbl_training_attendance.find(instFilter)) : [],
      isModelActive(tbl_assignment, "find")
        ? resolveQuery(tbl_assignment.find({ is_deleted: { $ne: true }, module_scope: MODULE_SCOPE.TRAINING, ...instFilter }))
        : [],
      isModelActive(tbl_assignment_submission, "find") ? resolveQuery(tbl_assignment_submission.find(instFilter)) : [],
      isModelActive(tbl_exam, "find")
        ? resolveQuery(tbl_exam.find({ module_scope: "TRAINING", lifecycle_status: { $ne: "CANCELLED" }, ...instFilter }))
        : [],
      isModelActive(tbl_paper, "find") ? resolveQuery(tbl_paper.find(instFilter)) : [],
      isModelActive(tbl_training_progress, "find") ? resolveQuery(tbl_training_progress.find(instFilter)) : [],
      isModelActive(tbl_training_certificate, "find") ? resolveQuery(tbl_training_certificate.find(instFilter)) : [],
      isModelActive(tbl_trainer_profile, "find") ? resolveQuery(tbl_trainer_profile.find({ is_deleted: { $ne: true }, ...instFilter })) : [],
    ]);

  // Date-range filtering on enrollments/attendance/certificates if supplied
  const fromDate = query.start_date ? new Date(query.start_date) : null;
  const toDate = query.end_date ? new Date(query.end_date) : null;
  const inDateRange = (dt) => {
    if (!fromDate && !toDate) return true;
    if (!dt) return true;
    const t = new Date(dt).getTime();
    if (fromDate && t < fromDate.getTime()) return false;
    if (toDate && t > toDate.getTime()) return false;
    return true;
  };

  let scopedBatches = batches;
  if (actor.role === "Faculty") {
    const uid = String(actor.userId || "");
    const myProfileIds = trainers.filter((t) => String(t.user_id || "") === uid).map((t) => String(t._id));
    const trainerIds = new Set([uid, ...myProfileIds]);
    scopedBatches = batches.filter(
      (b) =>
        trainerIds.has(String(b.assigned_trainer_id || "")) ||
        (b.assigned_trainer_ids || []).some((id) => trainerIds.has(String(id))),
    );
  }

  const batchIdSet = new Set(scopedBatches.map((b) => String(b._id)));
  const progIdSet = new Set(programs.map((p) => String(p._id)));

  const scopedEnrollments = enrollments.filter((e) => {
    if (actor.role === "Student" && String(e.student_id?._id || e.student_id) !== String(actor.userId)) {
      return false;
    }
    if (query.program_id && !progIdSet.has(String(e.program_id))) return false;
    if ((query.batch_id || actor.role === "Faculty") && !batchIdSet.has(String(e.batch_id))) return false;
    return inDateRange(e.enrolled_at || e.createdAt);
  });

  const activeEnrollments = scopedEnrollments.filter((e) => ACTIVE_ENROLLMENT_STATUSES.has(e.status));
  const withdrawnCount = scopedEnrollments.filter((e) => ["WITHDRAWN", "REMOVED"].includes(e.status)).length;

  return {
    programs,
    batches: scopedBatches,
    enrollments: scopedEnrollments,
    activeEnrollments,
    withdrawnCount,
    sessions: sessions.filter((s) => !query.batch_id || String(s.batch_id) === String(query.batch_id)),
    attendance: attendance.filter((a) => !query.batch_id || String(a.batch_id) === String(query.batch_id)),
    assignments,
    submissions,
    exams,
    papers: papers.filter((p) => p.status !== "in_progress"),
    progressDocs: progressDocs.filter((p) => (!query.program_id || String(p.program_id) === String(query.program_id)) && (!query.batch_id || String(p.batch_id) === String(query.batch_id))),
    certificates: certificates.filter((c) => c.certificate_status !== CERTIFICATE_STATUSES.ARCHIVED),
    trainers,
  };
}

export async function getTrainingAnalyticsOverview(query = {}, actor = {}) {
  const ds = await loadScopedTrainingDataset(query, actor);
  const uniqueStudents = new Set(ds.activeEnrollments.map((e) => String(e.student_id?._id || e.student_id)));
  const completedProgress = ds.progressDocs.filter((p) => p.completion_status === "COMPLETED");
  const atRiskProgress = ds.progressDocs.filter((p) => p.completion_status === "AT_RISK");
  const delayedProgress = ds.progressDocs.filter((p) => p.completion_status === "DELAYED");
  const validIssuedCerts = ds.certificates.filter((c) => c.certificate_status === CERTIFICATE_STATUSES.ISSUED);

  const attMetrics = computeAttendanceMetrics(ds.attendance);
  const doneSubStatuses = new Set([
    SUBMISSION_STATUS.SUBMITTED,
    SUBMISSION_STATUS.LATE_SUBMITTED,
    SUBMISSION_STATUS.RESUBMITTED,
    SUBMISSION_STATUS.EVALUATED,
  ]);
  const completedSubs = ds.submissions.filter((s) => doneSubStatuses.has(s.status));
  const evaluatedPapers = ds.papers.filter((p) => p.evaluation_status === "evaluated");
  const passedPapers = evaluatedPapers.filter((p) => p.passed === true);

  const avgProgress =
    ds.progressDocs.length > 0
      ? Number((ds.progressDocs.reduce((s, p) => s + Number(p.overall_progress || 0), 0) / ds.progressDocs.length).toFixed(2))
      : 0;
  const avgAssessScore =
    evaluatedPapers.length > 0
      ? Number((evaluatedPapers.reduce((s, p) => s + Number(p.percentage || 0), 0) / evaluatedPapers.length).toFixed(2))
      : null;

  const activeDenom = ds.activeEnrollments.length;

  return {
    overview: {
      total_programs: ds.programs.length,
      active_programs: ds.programs.filter((p) => ["PUBLISHED", "ONGOING"].includes(p.status)).length,
      completed_programs: ds.programs.filter((p) => p.status === "COMPLETED").length,
      upcoming_programs: ds.programs.filter((p) => p.status === "DRAFT").length,
      total_batches: ds.batches.length,
      active_batches: ds.batches.filter((b) => ["SCHEDULED", "ONGOING", "ACTIVE"].includes(b.status)).length,
      total_enrolled_students: activeDenom,
      unique_students_trained: uniqueStudents.size,
      withdrawn_students: ds.withdrawnCount,
      students_completed: completedProgress.length,
      students_at_risk: atRiskProgress.length,
      students_delayed: delayedProgress.length,
      total_certificates_issued: validIssuedCerts.length,
    },
    performance: {
      overall_completion_rate:
        activeDenom > 0 ? Number(((completedProgress.length / activeDenom) * 100).toFixed(2)) : 0,
      average_student_progress: avgProgress,
      average_attendance_percentage: attMetrics.attendance_percentage,
      assignment_completion_rate:
        ds.assignments.length > 0 && activeDenom > 0
          ? Number(Math.min(100, (completedSubs.length / (ds.assignments.length * activeDenom)) * 100).toFixed(2))
          : 0,
      assessment_pass_rate:
        evaluatedPapers.length > 0 ? Number(((passedPapers.length / evaluatedPapers.length) * 100).toFixed(2)) : 0,
      average_assessment_score: avgAssessScore,
      certificate_issuance_rate:
        completedProgress.length > 0
          ? Number(Math.min(100, (validIssuedCerts.length / completedProgress.length) * 100).toFixed(2))
          : 0,
    },
  };
}

export async function getProgramAnalytics(query = {}, actor = {}) {
  const ds = await loadScopedTrainingDataset(query, actor);
  const programAnalytics = ds.programs.map((p) => {
    const pid = String(p._id);
    const pBatches = ds.batches.filter((b) => String(b.program_id) === pid);
    const pEnrolls = ds.activeEnrollments.filter((e) => String(e.program_id) === pid);
    const pProg = ds.progressDocs.filter((pr) => String(pr.program_id) === pid);
    const pCerts = ds.certificates.filter(
      (c) => String(c.training_program_id) === pid && c.certificate_status === CERTIFICATE_STATUSES.ISSUED,
    );
    const completed = pProg.filter((pr) => pr.completion_status === "COMPLETED").length;
    const avgProg =
      pProg.length > 0 ? Number((pProg.reduce((s, x) => s + Number(x.overall_progress || 0), 0) / pProg.length).toFixed(2)) : 0;

    return {
      program_id: pid,
      program_name: p.title,
      category: p.category,
      duration: p.duration_label || "",
      batch_count: pBatches.length,
      enrolled_students: pEnrolls.length,
      completed_students: completed,
      at_risk_students: pProg.filter((pr) => pr.completion_status === "AT_RISK").length,
      delayed_students: pProg.filter((pr) => pr.completion_status === "DELAYED").length,
      average_progress: avgProg,
      certificates_issued: pCerts.length,
      completion_rate: pEnrolls.length > 0 ? Number(((completed / pEnrolls.length) * 100).toFixed(2)) : 0,
    };
  });

  return { programs: programAnalytics };
}

export async function getBatchAnalytics(query = {}, actor = {}) {
  const ds = await loadScopedTrainingDataset(query, actor);
  const batchAnalytics = ds.batches.map((b) => {
    const bid = String(b._id);
    const bEnrolls = ds.activeEnrollments.filter((e) => String(e.batch_id) === bid);
    const bAtt = ds.attendance.filter((a) => String(a.batch_id) === bid);
    const attMetrics = computeAttendanceMetrics(bAtt);
    const bProg = ds.progressDocs.filter((pr) => String(pr.batch_id) === bid);
    const completed = bProg.filter((pr) => pr.completion_status === "COMPLETED").length;
    const avgProg =
      bProg.length > 0 ? Number((bProg.reduce((s, x) => s + Number(x.overall_progress || 0), 0) / bProg.length).toFixed(2)) : 0;

    return {
      batch_id: bid,
      batch_name: b.batch_name,
      batch_code: b.batch_code,
      program_id: String(b.program_id),
      capacity: b.capacity,
      enrolled_students: bEnrolls.length,
      completed_students: completed,
      at_risk_students: bProg.filter((pr) => pr.completion_status === "AT_RISK").length,
      average_attendance: attMetrics.attendance_percentage,
      average_progress: avgProg,
      completion_rate: bEnrolls.length > 0 ? Number(((completed / bEnrolls.length) * 100).toFixed(2)) : 0,
    };
  });

  return { batches: batchAnalytics };
}

export async function getStudentTrainingAnalytics(query = {}, actor = {}) {
  const ds = await loadScopedTrainingDataset(query, actor);
  const page = Math.max(1, Number(query.page || 1));
  const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));

  const studentMap = new Map();
  for (const e of ds.activeEnrollments) {
    const stuObj = e.student_id && typeof e.student_id === "object" ? e.student_id : null;
    const sid = String(stuObj?._id || e.student_id);
    if (!studentMap.has(sid)) {
      studentMap.set(sid, {
        student_id: sid,
        student_name: stuObj?.student_name || "Student",
        email: stuObj?.email || "",
        enrolled_batches: 0,
        overall_progress: 0,
        attendance_percentage: 0,
        completion_status: "NOT_STARTED",
        classification: "PROGRESSING_NORMALLY",
        certificates_issued: 0,
      });
    }
    studentMap.get(sid).enrolled_batches += 1;
  }

  for (const [sid, st] of studentMap.entries()) {
    const sAtt = ds.attendance.filter((a) => String(a.student_id) === sid);
    st.attendance_percentage = computeAttendanceMetrics(sAtt).attendance_percentage;
    const sProg = ds.progressDocs.filter((p) => String(p.student_id) === sid);
    if (sProg.length > 0) {
      st.overall_progress = Number((sProg.reduce((s, p) => s + Number(p.overall_progress || 0), 0) / sProg.length).toFixed(2));
      st.completion_status = sProg[0].completion_status;
    }
    st.certificates_issued = ds.certificates.filter(
      (c) => String(c.student_id) === sid && c.certificate_status === CERTIFICATE_STATUSES.ISSUED,
    ).length;

    if (st.completion_status === "COMPLETED") st.classification = "COMPLETED";
    else if (st.completion_status === "DELAYED") st.classification = "DELAYED";
    else if (st.completion_status === "AT_RISK") st.classification = "AT_RISK";
    else if (st.overall_progress >= 75 && st.attendance_percentage >= 80) st.classification = "PERFORMING_WELL";
    else st.classification = "PROGRESSING_NORMALLY";
  }

  const all = [...studentMap.values()];
  const total = all.length;
  const students = all.slice((page - 1) * limit, page * limit);
  return { total, page, limit, students };
}

export async function getTrainerWorkloadAnalytics(query = {}, actor = {}) {
  const ds = await loadScopedTrainingDataset(query, actor);
  const trainers = ds.trainers.map((t) => {
    const tid = String(t._id);
    const uid = String(t.user_id || "");
    const assignedBatches = ds.batches.filter(
      (b) =>
        [tid, uid].includes(String(b.assigned_trainer_id || "")) ||
        (b.assigned_trainer_ids || []).some((id) => [tid, uid].includes(String(id))),
    );
    const bIds = new Set(assignedBatches.map((b) => String(b._id)));
    const studentsHandled = ds.activeEnrollments.filter((e) => bIds.has(String(e.batch_id))).length;
    const tSessions = ds.sessions.filter((s) => bIds.has(String(s.batch_id)));
    const completedSessions = tSessions.filter((s) => s.status === "COMPLETED").length;
    const attSubmittedSessions = tSessions.filter((s) => ["SUBMITTED", "LOCKED"].includes(s.attendance_status)).length;
    const pendingEvaluations = ds.submissions.filter(
      (s) => bIds.has(String(s.batch_id || "")) && ["SUBMITTED", "LATE_SUBMITTED", "RESUBMITTED"].includes(s.status),
    ).length;

    return {
      trainer_id: tid,
      trainer_name: t.full_name || "Trainer",
      trainer_type: t.trainer_type || "INTERNAL",
      assigned_batches: assignedBatches.length,
      active_batches: assignedBatches.filter((b) => ["SCHEDULED", "ONGOING", "ACTIVE"].includes(b.status)).length,
      students_handled: studentsHandled,
      total_sessions: tSessions.length,
      completed_sessions: completedSessions,
      attendance_submission_rate:
        tSessions.length > 0 ? Number(((attSubmittedSessions / tSessions.length) * 100).toFixed(2)) : 0,
      pending_assignment_evaluations: pendingEvaluations,
    };
  });

  return { trainers };
}

export async function getTrainingTrendsAndInsights(query = {}, actor = {}) {
  const ds = await loadScopedTrainingDataset(query, actor);
  const { overview, performance } = await getTrainingAnalyticsOverview(query, actor);
  const { programs } = await getProgramAnalytics(query, actor);
  const { batches } = await getBatchAnalytics(query, actor);

  // Monthly enrollment & completion trends
  const monthlyMap = new Map();
  for (const e of ds.activeEnrollments) {
    const dt = e.enrolled_at || e.createdAt;
    if (!dt) continue;
    const month = new Date(dt).toISOString().slice(0, 7);
    if (!monthlyMap.has(month)) monthlyMap.set(month, { month, enrollments: 0, completions: 0, certificates: 0 });
    monthlyMap.get(month).enrollments += 1;
  }
  for (const p of ds.progressDocs.filter((x) => x.completion_status === "COMPLETED" && x.actual_completion_date)) {
    const month = new Date(p.actual_completion_date).toISOString().slice(0, 7);
    if (!monthlyMap.has(month)) monthlyMap.set(month, { month, enrollments: 0, completions: 0, certificates: 0 });
    monthlyMap.get(month).completions += 1;
  }
  for (const c of ds.certificates.filter((x) => x.certificate_status === CERTIFICATE_STATUSES.ISSUED && x.issue_date)) {
    const month = new Date(c.issue_date).toISOString().slice(0, 7);
    if (!monthlyMap.has(month)) monthlyMap.set(month, { month, enrollments: 0, completions: 0, certificates: 0 });
    monthlyMap.get(month).certificates += 1;
  }

  const insights = [];
  if (programs.length > 0) {
    const topProg = [...programs].sort((a, b) => b.completion_rate - a.completion_rate)[0];
    insights.push({
      type: "TOP_PROGRAM_COMPLETION",
      message: `"${topProg.program_name}" has the highest completion rate at ${topProg.completion_rate}%.`,
      metric: { program_id: topProg.program_id, completion_rate: topProg.completion_rate },
    });
  }
  if (batches.length > 0) {
    const lowAttBatch = [...batches].sort((a, b) => a.average_attendance - b.average_attendance)[0];
    if (lowAttBatch.average_attendance < 75) {
      insights.push({
        type: "LOW_ATTENDANCE_BATCH",
        message: `Batch "${lowAttBatch.batch_name}" has low attendance (${lowAttBatch.average_attendance}%).`,
        metric: { batch_id: lowAttBatch.batch_id, average_attendance: lowAttBatch.average_attendance },
      });
    }
  }
  if (overview.students_at_risk > 0 || overview.students_delayed > 0) {
    insights.push({
      type: "STUDENTS_NEEDING_ATTENTION",
      message: `${overview.students_at_risk} at-risk and ${overview.students_delayed} delayed students need follow-up.`,
      metric: { at_risk: overview.students_at_risk, delayed: overview.students_delayed },
    });
  }

  return {
    trends: [...monthlyMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
    insights,
    performance,
  };
}

export async function exportTrainingAnalyticsReport(query = {}, actor = {}) {
  const [ov, progRes, batchRes] = await Promise.all([
    getTrainingAnalyticsOverview(query, actor),
    getProgramAnalytics(query, actor),
    getBatchAnalytics(query, actor),
  ]);

  if (isModelActive(tbl_audit_log, "create")) {
    await tbl_audit_log
      .create({
        actor_id: actor?.userId || null,
        actor_role: actor?.role || "SYSTEM",
        action: "TRAINING_ANALYTICS_EXPORTED",
        entity_type: "TRAINING_ANALYTICS",
        details: { query },
      })
      .catch(() => {});
  }

  const lines = [
    `Generated At,${new Date().toISOString()}`,
    `Total Programs,${ov.overview.total_programs}`,
    `Total Enrolled Students,${ov.overview.total_enrolled_students}`,
    `Overall Completion Rate %,${ov.performance.overall_completion_rate}`,
    `Average Attendance %,${ov.performance.average_attendance_percentage}`,
    `Assessment Pass Rate %,${ov.performance.assessment_pass_rate}`,
    `Certificates Issued,${ov.overview.total_certificates_issued}`,
    "",
    "Program,Enrolled,Completed,Avg Progress %,Completion Rate %,Certificates Issued",
    ...progRes.programs.map(
      (p) => `"${p.program_name}",${p.enrolled_students},${p.completed_students},${p.average_progress},${p.completion_rate},${p.certificates_issued}`,
    ),
    "",
    "Batch,Enrolled,Completed,Avg Attendance %,Avg Progress %,Completion Rate %",
    ...batchRes.batches.map(
      (b) => `"${b.batch_name}",${b.enrolled_students},${b.completed_students},${b.average_attendance},${b.average_progress},${b.completion_rate}`,
    ),
  ];

  return {
    filename: "training_analytics_report.csv",
    csv: lines.join("\n"),
    overview: ov,
    programs: progRes.programs,
    batches: batchRes.batches,
  };
}
