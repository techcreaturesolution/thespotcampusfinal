import mongoose from "mongoose";
import {
  tbl_trainer_profile,
  tbl_training_attendance,
  tbl_training_batch,
  tbl_training_completion_rule,
  tbl_training_enrollment,
  tbl_training_module,
  tbl_training_module_progress,
  tbl_training_program,
  tbl_training_progress,
} from "./training.model.js";
import { computeAttendanceMetrics } from "./training.service.js";
import tbl_assignment, {
  MODULE_SCOPE,
  SUBMISSION_STATUS,
  tbl_assignment_submission,
} from "../assignment/assignment.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_paper from "../exam/paper.model.js";
import tbl_training_certificate from "../certificate/certificate.model.js";
import tbl_notification from "../notifications/notification.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { toObjectId } from "../exam/aptitude.service.js";
import { enqueueReadinessRecalculation } from "../readiness/readiness.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College", "Faculty"]);
const COORDINATOR_ROLES = new Set(["Admin", "TPO", "College"]);
const ACTIVE_ENROLLMENT_STATUSES = ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"];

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

function resolveManagerInstitute(actor = {}, payload = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!MANAGER_ROLES.has(actor.role)) {
    throw httpError(403, "Only Admin, TPO, College, or Faculty can access completion tracking");
  }
  const inst = payload.institute_id || payload.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && !inst) throw httpError(403, "Institute scope is not configured");
  return inst ? toObjectId(inst, "institute_id") : null;
}

async function sendNotificationSafe({ userId, title, message, meta = {} }) {
  if (!userId || !isModelActive(tbl_notification, "create")) return;
  try {
    await tbl_notification.create({ user_id: userId, title, message, type: "INFO", metadata: meta });
  } catch {
    // Non-blocking
  }
}

async function writeAuditSafe({ actor, action, targetId, details = {} }) {
  if (!isModelActive(tbl_audit_log, "create")) return;
  try {
    await tbl_audit_log.create({
      actor_id: actor?.userId || null,
      actor_role: actor?.role || "SYSTEM",
      action,
      entity_type: "TRAINING_COMPLETION",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

// ==================== COMPLETION RULES ====================

export async function upsertCompletionRule(programId, payload = {}, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Admin, TPO, or College Coordinator can configure completion rules");
  }
  const instituteId = resolveManagerInstitute(actor, payload);
  const pId = toObjectId(programId, "programId");

  const method = payload.calculation_method === "WEIGHTED" ? "WEIGHTED" : "MODULE_BASED";
  const weights = {
    modules: Number(payload.weights?.modules ?? 40),
    attendance: Number(payload.weights?.attendance ?? 20),
    assignments: Number(payload.weights?.assignments ?? 20),
    assessments: Number(payload.weights?.assessments ?? 20),
  };
  if (method === "WEIGHTED") {
    const sum = weights.modules + weights.attendance + weights.assignments + weights.assessments;
    if (sum !== 100) {
      throw httpError(400, `Weighted progress component weights must total 100% (got ${sum}%)`);
    }
  }

  const minAtt = Number(payload.min_attendance_percentage ?? 75);
  const minAssess = Number(payload.min_assessment_score_percentage ?? 40);
  if (minAtt < 0 || minAtt > 100 || minAssess < 0 || minAssess > 100) {
    throw httpError(400, "Percentage thresholds must be between 0 and 100");
  }

  return tbl_training_completion_rule.findOneAndUpdate(
    { institute_id: instituteId, program_id: pId },
    {
      institute_id: instituteId,
      program_id: pId,
      calculation_method: method,
      weights,
      min_attendance_percentage: minAtt,
      require_mandatory_modules: payload.require_mandatory_modules !== false,
      require_mandatory_assignments: payload.require_mandatory_assignments !== false,
      require_mandatory_assessments: payload.require_mandatory_assessments !== false,
      min_assessment_score_percentage: minAssess,
      require_manual_approval: Boolean(payload.require_manual_approval),
      at_risk_days_threshold: Math.max(1, Number(payload.at_risk_days_threshold || 7)),
      updated_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    },
    { upsert: true, new: true },
  );
}

export async function getCompletionRule(programId, actor = {}) {
  const instituteId = resolveManagerInstitute(actor, {});
  const pId = toObjectId(programId, "programId");
  const rule = isModelActive(tbl_training_completion_rule, "findOne")
    ? await resolveQuery(
        tbl_training_completion_rule.findOne({ program_id: pId, ...(instituteId ? { institute_id: instituteId } : {}) }),
      )
    : null;
  return (
    rule || {
      program_id: pId,
      calculation_method: "MODULE_BASED",
      weights: { modules: 40, attendance: 20, assignments: 20, assessments: 20 },
      min_attendance_percentage: 75,
      require_mandatory_modules: true,
      require_mandatory_assignments: true,
      require_mandatory_assessments: true,
      min_assessment_score_percentage: 40,
      require_manual_approval: false,
      at_risk_days_threshold: 7,
    }
  );
}

// ==================== PROGRESS CALCULATION ENGINE ====================

export async function calculateAndPersistStudentProgress({
  studentId,
  programId,
  batchId,
  actor = {},
  now = new Date(),
}) {
  const sId = toObjectId(studentId, "student_id");
  const pId = toObjectId(programId, "program_id");
  const bId = toObjectId(batchId, "batch_id");

  const [program, batch, enrollment, ruleDoc] = await Promise.all([
    resolveQuery(tbl_training_program.findById(pId)),
    resolveQuery(tbl_training_batch.findById(bId)),
    isModelActive(tbl_training_enrollment, "findOne")
      ? resolveQuery(tbl_training_enrollment.findOne({ batch_id: bId, student_id: sId }))
      : null,
    isModelActive(tbl_training_completion_rule, "findOne")
      ? resolveQuery(tbl_training_completion_rule.findOne({ program_id: pId }))
      : null,
  ]);

  if (!program || program.is_deleted) throw httpError(404, "Training program not found");
  if (!batch || batch.is_deleted) throw httpError(404, "Training batch not found");

  const rule = {
    calculation_method: ruleDoc?.calculation_method || "MODULE_BASED",
    weights: ruleDoc?.weights || { modules: 40, attendance: 20, assignments: 20, assessments: 20 },
    min_attendance_percentage: ruleDoc?.min_attendance_percentage ?? 75,
    require_mandatory_modules: ruleDoc?.require_mandatory_modules ?? true,
    require_mandatory_assignments: ruleDoc?.require_mandatory_assignments ?? true,
    require_mandatory_assessments: ruleDoc?.require_mandatory_assessments ?? true,
    min_assessment_score_percentage: ruleDoc?.min_assessment_score_percentage ?? 40,
    require_manual_approval: ruleDoc?.require_manual_approval ?? false,
    at_risk_days_threshold: ruleDoc?.at_risk_days_threshold ?? 7,
  };

  // 1. Modules (mandatory vs optional)
  const allModules = isModelActive(tbl_training_module, "find")
    ? await resolveQuery(tbl_training_module.find({ program_id: pId, is_deleted: { $ne: true } }))
    : [];
  const mandatoryModules = allModules.filter((m) => m.is_mandatory !== false);
  const modProgressDocs = isModelActive(tbl_training_module_progress, "find")
    ? await resolveQuery(tbl_training_module_progress.find({ student_id: sId, batch_id: bId }))
    : [];
  const modProgMap = new Map(modProgressDocs.map((mp) => [String(mp.module_id), mp]));
  const completedMandatoryCount = mandatoryModules.filter(
    (m) => modProgMap.get(String(m._id))?.completion_status === "COMPLETED",
  ).length;
  const modulePct =
    mandatoryModules.length > 0
      ? Number(((completedMandatoryCount / mandatoryModules.length) * 100).toFixed(2))
      : 100;

  // 2. Attendance (S12-05)
  const attRecords = isModelActive(tbl_training_attendance, "find")
    ? await resolveQuery(tbl_training_attendance.find({ batch_id: bId, student_id: sId }))
    : [];
  const attMetrics = computeAttendanceMetrics(attRecords, rule.min_attendance_percentage);
  const attPct = attMetrics.total_records > 0 ? attMetrics.attendance_percentage : 100;

  // 3. Assignments (S12-06)
  const assignDocs = isModelActive(tbl_assignment, "find")
    ? await resolveQuery(
        tbl_assignment.find({
          is_deleted: { $ne: true },
          module_scope: MODULE_SCOPE.TRAINING,
          training_program_id: pId,
          $or: [{ training_batch_id: bId }, { training_batch_ids: bId }],
        }),
      )
    : [];
  const assignIds = assignDocs.map((a) => a._id);
  let completedAssignments = 0;
  if (assignIds.length > 0 && isModelActive(tbl_assignment_submission, "find")) {
    const subs = await resolveQuery(
      tbl_assignment_submission.find({ assignment_id: { $in: assignIds }, student_id: sId }),
    );
    const doneStatuses = new Set([
      SUBMISSION_STATUS.SUBMITTED,
      SUBMISSION_STATUS.LATE_SUBMITTED,
      SUBMISSION_STATUS.RESUBMITTED,
      SUBMISSION_STATUS.EVALUATED,
    ]);
    completedAssignments = subs.filter((s) => doneStatuses.has(s.status)).length;
  }
  const assignPct =
    assignIds.length > 0 ? Number(((completedAssignments / assignIds.length) * 100).toFixed(2)) : 100;

  // 4. Assessments (S12-07)
  const examDocs = isModelActive(tbl_exam, "find")
    ? await resolveQuery(
        tbl_exam.find({
          module_scope: "TRAINING",
          training_program_id: pId,
          $or: [{ training_batch_id: bId }, { training_batch_ids: bId }],
          lifecycle_status: { $ne: "CANCELLED" },
        }),
      )
    : [];
  const examIds = examDocs.map((e) => String(e._id));
  let completedAssessments = 0;
  let avgAssessmentScore = null;
  if (examIds.length > 0 && isModelActive(tbl_paper, "find")) {
    const papers = await resolveQuery(
      tbl_paper.find({ exam_id: { $in: examIds }, student_id: sId, evaluation_status: "evaluated" }),
    );
    const best = new Map();
    for (const p of papers) {
      const prev = best.get(String(p.exam_id));
      if (!prev || Number(p.percentage || 0) >= Number(prev.percentage || 0)) {
        best.set(String(p.exam_id), p);
      }
    }
    completedAssessments = best.size;
    const pcts = [...best.values()].map((p) => Number(p.percentage || 0));
    if (pcts.length > 0) {
      avgAssessmentScore = Number((pcts.reduce((s, v) => s + v, 0) / pcts.length).toFixed(2));
    }
  }
  const assessPct =
    examIds.length > 0 ? Number(((completedAssessments / examIds.length) * 100).toFixed(2)) : 100;

  // 5. Overall Progress Calculation
  let overallProgress = modulePct;
  if (rule.calculation_method === "WEIGHTED") {
    const w = rule.weights;
    overallProgress = Number(
      (
        (modulePct * w.modules +
          attPct * w.attendance +
          assignPct * w.assignments +
          assessPct * w.assessments) /
        100
      ).toFixed(2),
    );
  }

  // 6. Mandatory Completion Criteria
  const missing = [];
  if (rule.require_mandatory_modules && mandatoryModules.length > 0 && completedMandatoryCount < mandatoryModules.length) {
    missing.push(`Modules (${completedMandatoryCount}/${mandatoryModules.length})`);
  }
  if (attMetrics.total_records > 0 && attMetrics.attendance_percentage < rule.min_attendance_percentage) {
    missing.push(`Attendance (${attMetrics.attendance_percentage}% < ${rule.min_attendance_percentage}%)`);
  }
  if (rule.require_mandatory_assignments && assignIds.length > 0 && completedAssignments < assignIds.length) {
    missing.push(`Assignments (${completedAssignments}/${assignIds.length})`);
  }
  if (rule.require_mandatory_assessments && examIds.length > 0) {
    if (completedAssessments < examIds.length) {
      missing.push(`Assessments (${completedAssessments}/${examIds.length})`);
    } else if (avgAssessmentScore !== null && avgAssessmentScore < rule.min_assessment_score_percentage) {
      missing.push(`Assessment Score (${avgAssessmentScore}% < ${rule.min_assessment_score_percentage}%)`);
    }
  }

  const allSatisfied =
    Boolean(enrollment && ACTIVE_ENROLLMENT_STATUSES.includes(enrollment.status)) && missing.length === 0;
  const expectedDate = batch.end_date ? new Date(batch.end_date) : null;

  const existing = isModelActive(tbl_training_progress, "findOne")
    ? await tbl_training_progress.findOne({ student_id: sId, program_id: pId, batch_id: bId })
    : null;

  let status = "IN_PROGRESS";
  let approvalStatus = existing?.approval_status || (rule.require_manual_approval ? "PENDING" : "NOT_REQUIRED");
  let actualCompletionDate = existing?.actual_completion_date || null;

  if (enrollment && ["WITHDRAWN", "REMOVED"].includes(enrollment.status)) {
    status = "WITHDRAWN";
  } else if (allSatisfied) {
    if (rule.require_manual_approval) {
      if (existing?.approval_status === "APPROVED") {
        status = "COMPLETED";
        approvalStatus = "APPROVED";
        actualCompletionDate = actualCompletionDate || now;
      } else {
        status = "PENDING_APPROVAL";
        approvalStatus = "PENDING";
      }
    } else {
      status = "COMPLETED";
      approvalStatus = "NOT_REQUIRED";
      actualCompletionDate = actualCompletionDate || now;
    }
  } else if (expectedDate && now > expectedDate) {
    status = "DELAYED";
  } else if (
    (attMetrics.total_records > 0 && attMetrics.attendance_percentage < rule.min_attendance_percentage) ||
    (expectedDate && (expectedDate.getTime() - now.getTime()) / 86400000 <= rule.at_risk_days_threshold)
  ) {
    status = "AT_RISK";
  } else if (
    completedMandatoryCount === 0 &&
    attMetrics.total_records === 0 &&
    completedAssignments === 0 &&
    completedAssessments === 0
  ) {
    status = "NOT_STARTED";
  } else if (overallProgress >= 50) {
    status = "ON_TRACK";
  } else {
    status = "REQUIREMENTS_PENDING";
  }

  const snapshot = {
    mandatory_modules_total: mandatoryModules.length,
    mandatory_modules_completed: completedMandatoryCount,
    optional_modules_total: allModules.length - mandatoryModules.length,
    module_progress_percentage: modulePct,
    attendance_percentage: attMetrics.attendance_percentage,
    total_sessions: attMetrics.total_records,
    assignments_total: assignIds.length,
    assignments_completed: completedAssignments,
    assessments_total: examIds.length,
    assessments_completed: completedAssessments,
    assessment_average_score: avgAssessmentScore,
    missing_requirements: missing,
  };

  let progressDoc;
  if (existing) {
    const prevStatus = existing.completion_status;
    existing.overall_progress = overallProgress;
    existing.calculation_method = rule.calculation_method;
    existing.completion_status = status;
    existing.eligibility_status = allSatisfied ? "ELIGIBLE" : "NOT_ELIGIBLE";
    existing.approval_status = approvalStatus;
    existing.expected_completion_date = expectedDate;
    existing.actual_completion_date = actualCompletionDate;
    existing.metrics_snapshot = snapshot;
    existing.last_calculated_at = now;
    if (prevStatus !== status) {
      existing.status_history = existing.status_history || [];
      existing.status_history.push({
        from_status: prevStatus,
        to_status: status,
        actor_id: actor.userId ? toObjectId(actor.userId, "userId") : null,
        reason: "Progress recalculated",
        at: now,
      });
    }
    if (typeof existing.save === "function") await existing.save();
    progressDoc = existing;
  } else {
    progressDoc = await tbl_training_progress.create({
      student_id: sId,
      program_id: pId,
      batch_id: bId,
      institute_id: program.institute_id || batch.institute_id || null,
      overall_progress: overallProgress,
      calculation_method: rule.calculation_method,
      completion_status: status,
      eligibility_status: allSatisfied ? "ELIGIBLE" : "NOT_ELIGIBLE",
      approval_status: approvalStatus,
      expected_completion_date: expectedDate,
      actual_completion_date: actualCompletionDate,
      metrics_snapshot: snapshot,
      status_history: [{ from_status: null, to_status: status, reason: "Initial calculation", at: now }],
      last_calculated_at: now,
    });
  }

  if (["AT_RISK", "DELAYED", "PENDING_APPROVAL", "COMPLETED"].includes(status)) {
    await sendNotificationSafe({
      userId: sId,
      title: `Training Status: ${status.replace(/_/g, " ")}`,
      message: `Your progress for "${program.title}" is ${overallProgress}% (${status.replace(/_/g, " ")}).`,
      meta: { program_id: String(pId), batch_id: String(bId), status },
    });
  }

  enqueueReadinessRecalculation({
    studentId: sId,
    instituteId: program?.institute_id || batch?.institute_id || null,
    triggerSource: "TRAINING_COMPLETION_UPDATED",
    idempotencyKey: `training_progress:${String(sId)}:${String(pId)}:${Math.floor(Date.now() / 60000)}`,
  }).catch(() => {});

  return progressDoc;
}

export async function updateModuleProgress(studentId, moduleId, payload = {}, actor = {}) {
  resolveManagerInstitute(actor, payload);
  const sId = toObjectId(studentId, "student_id");
  const mId = toObjectId(moduleId, "module_id");
  const mod = await resolveQuery(tbl_training_module.findById(mId));
  if (!mod || mod.is_deleted) throw httpError(404, "Training module not found");

  const bId = toObjectId(payload.batch_id, "batch_id");
  const status = String(payload.completion_status || "COMPLETED").toUpperCase();
  const pct = status === "COMPLETED" ? 100 : Math.min(100, Math.max(0, Number(payload.progress_percentage ?? 50)));

  const modProg = await tbl_training_module_progress.findOneAndUpdate(
    { student_id: sId, batch_id: bId, module_id: mId },
    {
      student_id: sId,
      program_id: mod.program_id,
      batch_id: bId,
      module_id: mId,
      institute_id: mod.institute_id || null,
      progress_percentage: pct,
      completion_status: status,
      completed_at: status === "COMPLETED" ? new Date() : null,
      remarks: payload.remarks || "",
    },
    { upsert: true, new: true },
  );

  const overall = await calculateAndPersistStudentProgress({
    studentId: sId,
    programId: mod.program_id,
    batchId: bId,
    actor,
  });

  return { module_progress: modProg, training_progress: overall };
}

export async function approveOrRejectCompletion(progressId, payload = {}, actor = {}) {
  if (!COORDINATOR_ROLES.has(actor?.role)) {
    throw httpError(403, "Only Admin, TPO, or College Coordinator can approve/reject completion");
  }
  const instituteId = resolveManagerInstitute(actor, payload);
  const prog = await tbl_training_progress.findById(toObjectId(progressId, "progressId"));
  if (!prog) throw httpError(404, "Training progress record not found");
  if (actor.role !== "Admin" && instituteId && prog.institute_id && String(prog.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute completion approval denied");
  }

  const decision = String(payload.decision || "").toUpperCase();
  if (!["APPROVED", "REJECTED"].includes(decision)) {
    throw httpError(400, "decision must be APPROVED or REJECTED");
  }
  if (decision === "REJECTED" && (!payload.reason || !String(payload.reason).trim())) {
    throw httpError(400, "Rejection reason is mandatory");
  }
  if (decision === "APPROVED" && prog.eligibility_status !== "ELIGIBLE") {
    throw httpError(400, "Cannot approve completion while mandatory requirements are unsatisfied");
  }

  const now = new Date();
  const prevStatus = prog.completion_status;
  prog.approval_status = decision;
  prog.approved_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  prog.approved_at = now;
  prog.rejection_reason = decision === "REJECTED" ? String(payload.reason).trim() : "";
  prog.completion_status = decision === "APPROVED" ? "COMPLETED" : "REQUIREMENTS_PENDING";
  prog.actual_completion_date = decision === "APPROVED" ? now : null;
  prog.status_history = prog.status_history || [];
  prog.status_history.push({
    from_status: prevStatus,
    to_status: prog.completion_status,
    actor_id: prog.approved_by,
    reason: payload.reason || decision,
    at: now,
  });
  if (typeof prog.save === "function") await prog.save();

  await writeAuditSafe({
    actor,
    action: `TRAINING_COMPLETION_${decision}`,
    targetId: prog._id,
    details: { student_id: String(prog.student_id), reason: payload.reason || "" },
  });
  await sendNotificationSafe({
    userId: prog.student_id,
    title: decision === "APPROVED" ? "Training Marked Completed" : "Training Completion Rejected",
    message:
      decision === "APPROVED"
        ? "Congratulations! Your training completion has been approved."
        : `Your training completion was rejected: ${prog.rejection_reason}`,
    meta: { progress_id: String(prog._id) },
  });

  return prog;
}

export async function addTrainerProgressRemark(progressId, remark = "", actor = {}) {
  resolveManagerInstitute(actor, {});
  if (!remark || !String(remark).trim()) throw httpError(400, "remark is required");
  const prog = await tbl_training_progress.findById(toObjectId(progressId, "progressId"));
  if (!prog) throw httpError(404, "Training progress record not found");

  prog.trainer_remarks = prog.trainer_remarks || [];
  prog.trainer_remarks.push({
    trainer_id: actor.userId ? toObjectId(actor.userId, "userId") : null,
    remark: String(remark).trim(),
    created_at: new Date(),
  });
  if (typeof prog.save === "function") await prog.save();
  return prog;
}

export async function getMyTrainingProgress(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");

  const [enrollments, progressDocs, certificates] = await Promise.all([
    isModelActive(tbl_training_enrollment, "find")
      ? resolveQuery(
          tbl_training_enrollment
            .find({ student_id: studentId, status: { $in: ACTIVE_ENROLLMENT_STATUSES } })
            .populate("program_id", "title duration_label")
            .populate("batch_id", "batch_name batch_code end_date"),
        )
      : [],
    isModelActive(tbl_training_progress, "find")
      ? resolveQuery(tbl_training_progress.find({ student_id: studentId }))
      : [],
    isModelActive(tbl_training_certificate, "find")
      ? resolveQuery(tbl_training_certificate.find({ student_id: studentId }))
      : [],
  ]);

  const progMap = new Map(progressDocs.map((p) => [`${String(p.program_id)}:${String(p.batch_id)}`, p]));
  const certMap = new Map(certificates.map((c) => [`${String(c.training_program_id)}:${String(c.training_batch_id)}`, c]));

  const items = enrollments.map((e) => {
    const pId = String(e.program_id?._id || e.program_id);
    const bId = String(e.batch_id?._id || e.batch_id);
    const prog = progMap.get(`${pId}:${bId}`) || null;
    const cert = certMap.get(`${pId}:${bId}`) || null;
    return {
      program: e.program_id,
      batch: e.batch_id,
      overall_progress: prog?.overall_progress ?? 0,
      completion_status: prog?.completion_status ?? "NOT_STARTED",
      eligibility_status: prog?.eligibility_status ?? "NOT_ELIGIBLE",
      metrics: prog?.metrics_snapshot ?? {},
      expected_completion_date: prog?.expected_completion_date || e.batch_id?.end_date || null,
      actual_completion_date: prog?.actual_completion_date || null,
      certificate: cert ? { _id: cert._id, certificate_id: cert.certificate_id, status: cert.certificate_status } : null,
    };
  });

  return { progress: items };
}

export async function getCompletionDashboardAndReports(query = {}, actor = {}) {
  const instituteId = resolveManagerInstitute(actor, query);
  const filter = {};
  if (instituteId) filter.institute_id = instituteId;
  if (query.program_id) filter.program_id = toObjectId(query.program_id, "program_id");
  if (query.batch_id) filter.batch_id = toObjectId(query.batch_id, "batch_id");
  if (query.completion_status) filter.completion_status = query.completion_status;

  let records = isModelActive(tbl_training_progress, "find")
    ? await resolveQuery(
        tbl_training_progress
          .find(filter)
          .populate("student_id", "student_name email")
          .populate("program_id", "title")
          .populate("batch_id", "batch_name batch_code assigned_trainer_id assigned_trainer_ids")
          .sort({ updatedAt: -1 }),
      )
    : [];

  if (actor.role === "Faculty" && isModelActive(tbl_trainer_profile, "find")) {
    const uid = String(actor.userId || "");
    const profiles = await resolveQuery(tbl_trainer_profile.find({ user_id: actor.userId }));
    const trainerIds = new Set([uid, ...profiles.map((p) => String(p._id))]);
    records = records.filter((r) => {
      const b = r.batch_id;
      if (!b || typeof b !== "object") return false;
      const assigned = new Set([
        ...(b.assigned_trainer_id ? [String(b.assigned_trainer_id)] : []),
        ...(b.assigned_trainer_ids || []).map(String),
      ]);
      return [...trainerIds].some((id) => assigned.has(id));
    });
  }

  const summary = {
    total_students: records.length,
    not_started: records.filter((r) => r.completion_status === "NOT_STARTED").length,
    in_progress: records.filter((r) => r.completion_status === "IN_PROGRESS").length,
    on_track: records.filter((r) => r.completion_status === "ON_TRACK").length,
    at_risk: records.filter((r) => r.completion_status === "AT_RISK").length,
    delayed: records.filter((r) => r.completion_status === "DELAYED").length,
    pending_approval: records.filter((r) => r.completion_status === "PENDING_APPROVAL").length,
    completed: records.filter((r) => r.completion_status === "COMPLETED").length,
    average_progress:
      records.length > 0
        ? Number((records.reduce((s, r) => s + Number(r.overall_progress || 0), 0) / records.length).toFixed(2))
        : 0,
  };

  return { summary, records };
}
