import crypto from "node:crypto";
import mongoose from "mongoose";
import tbl_training_certificate, {
  ALLOWED_CERTIFICATE_PLACEHOLDERS,
  CERTIFICATE_STATUSES,
  CERTIFICATE_TYPES,
  tbl_certificate_rule,
  tbl_certificate_template,
} from "./certificate.model.js";
import {
  tbl_training_attendance,
  tbl_training_batch,
  tbl_training_enrollment,
  tbl_training_program,
} from "../training/training.model.js";
import { computeAttendanceMetrics } from "../training/training.service.js";
import tbl_assignment, {
  MODULE_SCOPE,
  SUBMISSION_STATUS,
  tbl_assignment_allocation,
  tbl_assignment_submission,
} from "../assignment/assignment.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_paper from "../exam/paper.model.js";
import tbl_notification from "../notifications/notification.model.js";
import tbl_audit_log from "../audit/auditLog.model.js";
import { generatePdfFromHtml } from "../../utils/pdfGenerator.js";
import { toObjectId } from "../exam/aptitude.service.js";

const MANAGER_ROLES = new Set(["Admin", "TPO", "College"]);
const COORDINATOR_ROLES = new Set(["Admin", "TPO", "College"]);
const ACTIVE_ENROLLMENT_STATUSES = ["ENROLLED", "CONFIRMED", "ACTIVE", "IN_PROGRESS", "COMPLETED"];

const DEFAULT_CERTIFICATE_HTML = `
<div style="font-family: Georgia, serif; border: 8px double #1e293b; padding: 48px; max-width: 960px; margin: 0 auto; text-align: center; background: #ffffff; color: #0f172a;">
  <div style="font-size: 14px; letter-spacing: 2px; text-transform: uppercase; color: #475569;">{{institution_name}}</div>
  <h1 style="font-size: 36px; margin: 16px 0 8px; color: #1e3a8a;">{{certificate_title}}</h1>
  <p style="font-size: 14px; color: #64748b; margin-bottom: 24px;">Certificate ID: <strong>{{certificate_id}}</strong></p>
  <p style="font-size: 16px; margin: 12px 0;">This is to certify that</p>
  <h2 style="font-size: 30px; margin: 8px 0; color: #0f172a;">{{student_name}}</h2>
  <p style="font-size: 15px; line-height: 1.6; max-width: 700px; margin: 16px auto;">
    has successfully completed the training program <strong>{{program_name}}</strong> (Batch: {{batch_name}})
    with an assessment score of <strong>{{assessment_score}}</strong> on <strong>{{completion_date}}</strong>.
  </p>
  <div style="display: flex; justify-content: space-between; margin-top: 48px; padding-top: 24px; border-top: 1px solid #cbd5e1; font-size: 13px;">
    <div>Issued On: <strong>{{issue_date}}</strong></div>
    <div><strong>{{signatory_name}}</strong><br/><span>{{signatory_designation}}</span></div>
  </div>
</div>
`.trim();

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

function resolveInstituteId(actor = {}, payload = {}) {
  if (!actor || !actor.role) throw httpError(401, "Authentication required");
  if (!MANAGER_ROLES.has(actor.role)) {
    throw httpError(403, "Only Admin, TPO, or College Coordinator can manage certificates");
  }
  const inst = payload.institute_id || payload.instituteId || actor.instituteId || actor.collegeId || null;
  if (actor.role !== "Admin" && !inst) {
    throw httpError(403, "Institute scope is not configured");
  }
  if (actor.role !== "Admin" && actor.instituteId && payload.institute_id && String(payload.institute_id) !== String(actor.instituteId)) {
    throw httpError(403, "Cross-institute certificate access denied");
  }
  return inst ? toObjectId(inst, "institute_id") : null;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function validateTemplatePlaceholders(html = "") {
  const matches = [...String(html || "").matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)];
  const allowedSet = new Set(ALLOWED_CERTIFICATE_PLACEHOLDERS);
  const unknown = [];
  for (const m of matches) {
    if (!allowedSet.has(m[1])) unknown.push(m[1]);
  }
  if (unknown.length > 0) {
    throw httpError(400, `Unsupported template placeholders: ${[...new Set(unknown)].join(", ")}`, "INVALID_PLACEHOLDER");
  }
  return true;
}

export function renderCertificateHtml(htmlTemplate = DEFAULT_CERTIFICATE_HTML, data = {}) {
  let out = String(htmlTemplate || DEFAULT_CERTIFICATE_HTML);
  for (const key of ALLOWED_CERTIFICATE_PLACEHOLDERS) {
    const val = escapeHtml(data[key] ?? "");
    out = out.replace(new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, "g"), val);
  }
  return out;
}

export function generateUniqueCertificateId() {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `TSC-CERT-${ts}-${rnd}`;
}

async function sendNotificationSafe({ userId, title, message, meta = {} }) {
  if (!userId || !isModelActive(tbl_notification, "create")) return;
  try {
    await tbl_notification.create({
      user_id: userId,
      title,
      message,
      type: "INFO",
      metadata: meta,
    });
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
      entity_type: "TRAINING_CERTIFICATE",
      entity_id: targetId ? String(targetId) : null,
      details,
    });
  } catch {
    // Non-blocking
  }
}

// ==================== TEMPLATE MANAGEMENT ====================

export async function createCertificateTemplate(payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  if (!payload.name || !String(payload.name).trim()) {
    throw httpError(400, "Template name is required");
  }
  const html = payload.html_template || DEFAULT_CERTIFICATE_HTML;
  validateTemplatePlaceholders(html);

  const tpl = await tbl_certificate_template.create({
    institute_id: instituteId,
    training_program_id: payload.training_program_id
      ? toObjectId(payload.training_program_id, "training_program_id")
      : null,
    certificate_type: payload.certificate_type || CERTIFICATE_TYPES.COMPLETION,
    name: String(payload.name).trim(),
    title: payload.title || "Certificate of Completion",
    description: payload.description || "",
    html_template: html,
    layout_orientation: payload.layout_orientation === "portrait" ? "portrait" : "landscape",
    institution_name: payload.institution_name || "The Spot Campus",
    logo_url: payload.logo_url || "",
    signatory_name: payload.signatory_name || "Training & Placement Officer",
    signatory_designation: payload.signatory_designation || "Authorized Signatory",
    signature_url: payload.signature_url || "",
    is_active: payload.is_active !== false,
    created_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
  });
  return tpl;
}

export async function listCertificateTemplates(query = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, query);
  const filter = { is_archived: { $ne: true } };
  if (instituteId) filter.institute_id = instituteId;
  if (query.certificate_type) filter.certificate_type = query.certificate_type;
  if (query.is_active !== undefined) filter.is_active = query.is_active === true || query.is_active === "true";

  const templates = await resolveQuery(tbl_certificate_template.find(filter).sort({ createdAt: -1 }));
  return { templates };
}

export async function getCertificateTemplateById(id, actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const tpl = await resolveQuery(tbl_certificate_template.findById(toObjectId(id, "templateId")));
  if (!tpl || tpl.is_archived) throw httpError(404, "Certificate template not found");
  if (actor.role !== "Admin" && instituteId && tpl.institute_id && String(tpl.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute template access denied");
  }
  return tpl;
}

export async function updateCertificateTemplate(id, payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  const tpl = await tbl_certificate_template.findById(toObjectId(id, "templateId"));
  if (!tpl || tpl.is_archived) throw httpError(404, "Certificate template not found");
  if (actor.role !== "Admin" && instituteId && tpl.institute_id && String(tpl.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute template access denied");
  }

  if (payload.html_template !== undefined) {
    validateTemplatePlaceholders(payload.html_template);
    tpl.html_template = payload.html_template;
  }
  const fields = [
    "name",
    "title",
    "description",
    "certificate_type",
    "layout_orientation",
    "institution_name",
    "logo_url",
    "signatory_name",
    "signatory_designation",
    "signature_url",
  ];
  for (const f of fields) {
    if (payload[f] !== undefined) tpl[f] = payload[f];
  }
  if (typeof tpl.save === "function") await tpl.save();
  return tpl;
}

export async function toggleCertificateTemplateStatus(id, isActive, actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const tpl = await tbl_certificate_template.findById(toObjectId(id, "templateId"));
  if (!tpl || tpl.is_archived) throw httpError(404, "Certificate template not found");
  if (actor.role !== "Admin" && instituteId && tpl.institute_id && String(tpl.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute template access denied");
  }
  tpl.is_active = Boolean(isActive);
  if (typeof tpl.save === "function") await tpl.save();
  return tpl;
}

export async function deleteOrArchiveCertificateTemplate(id, actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const tpl = await tbl_certificate_template.findById(toObjectId(id, "templateId"));
  if (!tpl) throw httpError(404, "Certificate template not found");
  if (actor.role !== "Admin" && instituteId && tpl.institute_id && String(tpl.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute template access denied");
  }

  const usedCount = isModelActive(tbl_training_certificate, "countDocuments")
    ? await tbl_training_certificate.countDocuments({ certificate_template_id: tpl._id })
    : 0;
  tpl.is_archived = true;
  tpl.is_active = false;
  if (typeof tpl.save === "function") await tpl.save();
  return { archived: true, hadIssuedCertificates: usedCount > 0 };
}

// ==================== ELIGIBILITY RULES & EVALUATION ====================

export async function upsertCertificateEligibilityRule(payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  const programId = toObjectId(payload.training_program_id, "training_program_id");
  const minAtt = Number(payload.min_attendance_percentage ?? 75);
  const minAssess = Number(payload.min_assessment_score_percentage ?? 40);
  if (minAtt < 0 || minAtt > 100 || minAssess < 0 || minAssess > 100) {
    throw httpError(400, "Percentages must be between 0 and 100");
  }

  return tbl_certificate_rule.findOneAndUpdate(
    { institute_id: instituteId, training_program_id: programId },
    {
      institute_id: instituteId,
      training_program_id: programId,
      min_attendance_percentage: minAtt,
      require_mandatory_assignments: payload.require_mandatory_assignments !== false,
      require_mandatory_assessments: payload.require_mandatory_assessments !== false,
      min_assessment_score_percentage: minAssess,
      require_manual_approval: payload.require_manual_approval !== false,
      updated_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    },
    { upsert: true, new: true },
  );
}

export async function evaluateStudentCertificateEligibility({ studentId, programId, batchId, instituteId }) {
  const sId = toObjectId(studentId, "student_id");
  const pId = toObjectId(programId, "training_program_id");
  const bId = toObjectId(batchId, "training_batch_id");

  const ruleDoc = isModelActive(tbl_certificate_rule, "findOne")
    ? await resolveQuery(tbl_certificate_rule.findOne({ training_program_id: pId, ...(instituteId ? { institute_id: instituteId } : {}) }))
    : null;
  const rule = {
    min_attendance_percentage: ruleDoc?.min_attendance_percentage ?? 75,
    require_mandatory_assignments: ruleDoc?.require_mandatory_assignments ?? true,
    require_mandatory_assessments: ruleDoc?.require_mandatory_assessments ?? true,
    min_assessment_score_percentage: ruleDoc?.min_assessment_score_percentage ?? 40,
    require_manual_approval: ruleDoc?.require_manual_approval ?? true,
  };

  const enrollment = isModelActive(tbl_training_enrollment, "findOne")
    ? await resolveQuery(tbl_training_enrollment.findOne({ batch_id: bId, student_id: sId }))
    : null;
  const reasons = [];
  if (!enrollment || !ACTIVE_ENROLLMENT_STATUSES.includes(enrollment.status)) {
    reasons.push("Student is not actively enrolled in this training batch");
  }

  // S12-05 Attendance
  const attRecords = isModelActive(tbl_training_attendance, "find")
    ? await resolveQuery(tbl_training_attendance.find({ batch_id: bId, student_id: sId }))
    : [];
  const attMetrics = computeAttendanceMetrics(attRecords);
  if (attMetrics.total_records > 0 && attMetrics.attendance_percentage < rule.min_attendance_percentage) {
    reasons.push(
      `Attendance ${attMetrics.attendance_percentage}% is below minimum ${rule.min_attendance_percentage}%`,
    );
  }

  // S12-06 Assignments
  const trainingAssignments = isModelActive(tbl_assignment, "find")
    ? await resolveQuery(
        tbl_assignment.find({
          is_deleted: { $ne: true },
          module_scope: MODULE_SCOPE.TRAINING,
          training_program_id: pId,
          $or: [{ training_batch_id: bId }, { training_batch_ids: bId }],
        }),
      )
    : [];
  const assignIds = trainingAssignments.map((a) => a._id);
  let assignmentsCompleted = 0;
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
    assignmentsCompleted = subs.filter((s) => doneStatuses.has(s.status)).length;
  }
  if (rule.require_mandatory_assignments && assignIds.length > 0 && assignmentsCompleted < assignIds.length) {
    reasons.push(`Completed ${assignmentsCompleted}/${assignIds.length} required training assignments`);
  }

  // S12-07 Assessments (only finalized evaluated attempts)
  const trainingExams = isModelActive(tbl_exam, "find")
    ? await resolveQuery(
        tbl_exam.find({
          module_scope: "TRAINING",
          training_program_id: pId,
          $or: [{ training_batch_id: bId }, { training_batch_ids: bId }],
          lifecycle_status: { $ne: "CANCELLED" },
        }),
      )
    : [];
  const examIds = trainingExams.map((e) => String(e._id));
  let avgAssessmentPct = null;
  let assessmentsCompleted = 0;
  if (examIds.length > 0 && isModelActive(tbl_paper, "find")) {
    const papers = await resolveQuery(
      tbl_paper.find({ exam_id: { $in: examIds }, student_id: sId, evaluation_status: "evaluated" }),
    );
    const bestByExam = new Map();
    for (const p of papers) {
      const prev = bestByExam.get(String(p.exam_id));
      if (!prev || Number(p.percentage || 0) >= Number(prev.percentage || 0)) {
        bestByExam.set(String(p.exam_id), p);
      }
    }
    assessmentsCompleted = bestByExam.size;
    const pcts = [...bestByExam.values()].map((p) => Number(p.percentage || 0));
    if (pcts.length > 0) {
      avgAssessmentPct = Number((pcts.reduce((s, v) => s + v, 0) / pcts.length).toFixed(2));
    }
  }
  if (rule.require_mandatory_assessments && examIds.length > 0) {
    if (assessmentsCompleted < examIds.length) {
      reasons.push(`Completed ${assessmentsCompleted}/${examIds.length} finalized training assessments`);
    } else if (avgAssessmentPct !== null && avgAssessmentPct < rule.min_assessment_score_percentage) {
      reasons.push(
        `Assessment score ${avgAssessmentPct}% is below minimum ${rule.min_assessment_score_percentage}%`,
      );
    }
  }

  return {
    eligible: reasons.length === 0,
    eligibility_status: reasons.length === 0 ? "ELIGIBLE" : "NOT_ELIGIBLE",
    reasons,
    rule,
    metrics: {
      attendance_percentage: attMetrics.attendance_percentage,
      assignments_completed: assignmentsCompleted,
      assignments_required: assignIds.length,
      assessments_completed: assessmentsCompleted,
      assessments_required: examIds.length,
      assessment_percentage: avgAssessmentPct,
    },
  };
}

export async function getCertificateEligibilityDashboard(query = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, query);
  if (!query.training_batch_id) throw httpError(400, "training_batch_id is required");
  const batchId = toObjectId(query.training_batch_id, "training_batch_id");
  const batch = await resolveQuery(tbl_training_batch.findById(batchId));
  if (!batch || batch.is_deleted) throw httpError(404, "Training batch not found");
  if (actor.role !== "Admin" && instituteId && batch.institute_id && String(batch.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute batch access denied");
  }

  const enrollments = isModelActive(tbl_training_enrollment, "find")
    ? await resolveQuery(
        tbl_training_enrollment
          .find({ batch_id: batchId, status: { $in: ACTIVE_ENROLLMENT_STATUSES } })
          .populate("student_id", "student_name email"),
      )
    : [];

  const existingCerts = isModelActive(tbl_training_certificate, "find")
    ? await resolveQuery(tbl_training_certificate.find({ training_batch_id: batchId }))
    : [];
  const certByStudent = new Map();
  for (const c of existingCerts) {
    if (c.certificate_status !== CERTIFICATE_STATUSES.ARCHIVED) {
      certByStudent.set(String(c.student_id), c);
    }
  }

  const students = [];
  for (const enr of enrollments) {
    const stuObj = enr.student_id && typeof enr.student_id === "object" ? enr.student_id : null;
    const sid = String(stuObj?._id || enr.student_id);
    const evalRes = await evaluateStudentCertificateEligibility({
      studentId: sid,
      programId: batch.program_id,
      batchId,
      instituteId: batch.institute_id,
    });
    if (query.eligibility_status && evalRes.eligibility_status !== query.eligibility_status) continue;
    const cert = certByStudent.get(sid) || null;
    students.push({
      student_id: sid,
      student_name: stuObj?.student_name || "Student",
      email: stuObj?.email || "",
      enrollment_status: enr.status,
      ...evalRes,
      certificate: cert,
    });
  }

  return {
    summary: {
      total_enrolled: students.length,
      eligible_count: students.filter((s) => s.eligible).length,
      ineligible_count: students.filter((s) => !s.eligible).length,
      generated_count: existingCerts.filter((c) => c.certificate_status === CERTIFICATE_STATUSES.GENERATED).length,
      pending_approval_count: existingCerts.filter((c) => c.certificate_status === CERTIFICATE_STATUSES.PENDING_APPROVAL).length,
      issued_count: existingCerts.filter((c) => c.certificate_status === CERTIFICATE_STATUSES.ISSUED).length,
    },
    students,
  };
}

// ==================== GENERATION, LIFECYCLE & PDF ====================

export async function generateCertificate(payload = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, payload);
  const studentId = toObjectId(payload.student_id, "student_id");
  const programId = toObjectId(payload.training_program_id, "training_program_id");
  const batchId = toObjectId(payload.training_batch_id, "training_batch_id");
  const certType = payload.certificate_type || CERTIFICATE_TYPES.COMPLETION;

  const [program, batch] = await Promise.all([
    resolveQuery(tbl_training_program.findById(programId)),
    resolveQuery(tbl_training_batch.findById(batchId)),
  ]);
  if (!program || program.is_deleted) throw httpError(404, "Training program not found");
  if (!batch || batch.is_deleted) throw httpError(404, "Training batch not found");
  if (String(batch.program_id) !== String(program._id)) {
    throw httpError(400, "Batch does not belong to the specified training program");
  }

  const eligibility = await evaluateStudentCertificateEligibility({
    studentId,
    programId,
    batchId,
    instituteId: instituteId || program.institute_id,
  });
  if (!eligibility.eligible) {
    throw httpError(400, `Student is not eligible for certificate: ${eligibility.reasons.join("; ")}`, "NOT_ELIGIBLE");
  }

  const existing = isModelActive(tbl_training_certificate, "findOne")
    ? await tbl_training_certificate.findOne({
        student_id: studentId,
        training_program_id: programId,
        training_batch_id: batchId,
        certificate_type: certType,
        certificate_status: {
          $in: [
            CERTIFICATE_STATUSES.PENDING_APPROVAL,
            CERTIFICATE_STATUSES.GENERATED,
            CERTIFICATE_STATUSES.ISSUED,
          ],
        },
      })
    : null;
  if (existing) {
    throw httpError(409, "A certificate already exists for this student, program, batch, and type", "DUPLICATE_CERTIFICATE");
  }

  const tpl = payload.certificate_template_id
    ? await resolveQuery(tbl_certificate_template.findById(toObjectId(payload.certificate_template_id, "certificate_template_id")))
    : null;

  const certificateId = generateUniqueCertificateId();
  const verificationToken = crypto.randomBytes(12).toString("hex");
  const now = new Date();
  const requireApproval = eligibility.rule.require_manual_approval;
  const initialStatus = requireApproval
    ? CERTIFICATE_STATUSES.PENDING_APPROVAL
    : payload.issue_immediately
      ? CERTIFICATE_STATUSES.ISSUED
      : CERTIFICATE_STATUSES.GENERATED;

  const snapshot = {
    student_name: payload.student_name || "Student",
    student_id: String(studentId),
    institution_name: tpl?.institution_name || "The Spot Campus",
    program_name: program.title,
    batch_name: batch.batch_name || batch.batch_code,
    duration: program.duration_label || "",
    completion_date: now.toISOString().slice(0, 10),
    assessment_score:
      eligibility.metrics.assessment_percentage !== null
        ? `${eligibility.metrics.assessment_percentage}%`
        : "Completed",
    issue_date: initialStatus === CERTIFICATE_STATUSES.ISSUED ? now.toISOString().slice(0, 10) : "Pending",
    certificate_id: certificateId,
    signatory_name: tpl?.signatory_name || "Training & Placement Officer",
    signatory_designation: tpl?.signatory_designation || "Authorized Signatory",
    certificate_title: tpl?.title || "Certificate of Completion",
  };
  const renderedHtml = renderCertificateHtml(tpl?.html_template || DEFAULT_CERTIFICATE_HTML, snapshot);

  const cert = await tbl_training_certificate.create({
    certificate_id: certificateId,
    verification_token: verificationToken,
    institute_id: instituteId || program.institute_id,
    student_id: studentId,
    training_program_id: programId,
    training_batch_id: batchId,
    certificate_template_id: tpl?._id || null,
    certificate_type: certType,
    eligibility_status: "ELIGIBLE",
    eligibility_snapshot: eligibility.metrics,
    certificate_status: initialStatus,
    completion_date: now,
    issue_date: initialStatus === CERTIFICATE_STATUSES.ISSUED ? now : null,
    issued_by: initialStatus === CERTIFICATE_STATUSES.ISSUED && actor.userId ? toObjectId(actor.userId, "userId") : null,
    issued_at: initialStatus === CERTIFICATE_STATUSES.ISSUED ? now : null,
    rendered_html: renderedHtml,
    generated_file_reference: `/api/certificates/${certificateId}/download`,
    metadata_snapshot: snapshot,
    history: [
      {
        action: "GENERATED",
        status: initialStatus,
        actor_id: actor.userId ? toObjectId(actor.userId, "userId") : null,
        remarks: requireApproval ? "Pending manual approval" : "Generated",
        at: now,
      },
    ],
  });

  await writeAuditSafe({ actor, action: "CERTIFICATE_GENERATED", targetId: cert._id, details: { certificate_id: certificateId } });
  await sendNotificationSafe({
    userId: studentId,
    title: initialStatus === CERTIFICATE_STATUSES.ISSUED ? "Training Certificate Issued" : "Certificate Eligibility Achieved",
    message:
      initialStatus === CERTIFICATE_STATUSES.ISSUED
        ? `Your certificate (${certificateId}) for "${program.title}" is issued and ready to download.`
        : `You are eligible for a certificate in "${program.title}" (${initialStatus.replace("_", " ")}).`,
    meta: { certificate_id: certificateId, program_id: String(programId) },
  });

  return cert;
}

export async function bulkGenerateCertificates(payload = {}, actor = {}) {
  const studentIds = Array.isArray(payload.student_ids) ? payload.student_ids : [];
  if (studentIds.length === 0) throw httpError(400, "student_ids array is required");

  const generated = [];
  const skipped_duplicate = [];
  const failed = [];

  for (const sid of studentIds) {
    try {
      const cert = await generateCertificate({ ...payload, student_id: sid }, actor);
      generated.push(cert);
    } catch (err) {
      if (err.code === "DUPLICATE_CERTIFICATE") {
        skipped_duplicate.push({ student_id: String(sid), reason: err.message });
      } else {
        failed.push({ student_id: String(sid), reason: err.message });
      }
    }
  }
  return { generated, skipped_duplicate, failed };
}

export async function approveCertificate(id, actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const cert = await tbl_training_certificate.findById(toObjectId(id, "certificateId"));
  if (!cert) throw httpError(404, "Certificate not found");
  if (actor.role !== "Admin" && instituteId && cert.institute_id && String(cert.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute certificate access denied");
  }
  if (cert.certificate_status === CERTIFICATE_STATUSES.REVOKED) {
    throw httpError(400, "Revoked certificate cannot be approved");
  }

  const now = new Date();
  cert.certificate_status = CERTIFICATE_STATUSES.GENERATED;
  cert.approved_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  cert.approved_at = now;
  cert.history.push({ action: "APPROVED", status: CERTIFICATE_STATUSES.GENERATED, actor_id: cert.approved_by, at: now });
  if (typeof cert.save === "function") await cert.save();
  await writeAuditSafe({ actor, action: "CERTIFICATE_APPROVED", targetId: cert._id });
  return cert;
}

export async function issueCertificate(id, actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const cert = await tbl_training_certificate.findById(toObjectId(id, "certificateId"));
  if (!cert) throw httpError(404, "Certificate not found");
  if (actor.role !== "Admin" && instituteId && cert.institute_id && String(cert.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute certificate access denied");
  }
  if (cert.certificate_status === CERTIFICATE_STATUSES.REVOKED) {
    throw httpError(400, "Revoked certificate cannot be issued");
  }

  const now = new Date();
  cert.certificate_status = CERTIFICATE_STATUSES.ISSUED;
  cert.issue_date = cert.issue_date || now;
  cert.issued_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  cert.issued_at = now;
  cert.history.push({ action: "ISSUED", status: CERTIFICATE_STATUSES.ISSUED, actor_id: cert.issued_by, at: now });
  if (typeof cert.save === "function") await cert.save();

  await writeAuditSafe({ actor, action: "CERTIFICATE_ISSUED", targetId: cert._id });
  await sendNotificationSafe({
    userId: cert.student_id,
    title: "Training Certificate Issued",
    message: `Your certificate (${cert.certificate_id}) has been issued and is available for download.`,
    meta: { certificate_id: cert.certificate_id },
  });
  return cert;
}

export async function reissueCertificate(id, reason = "", actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  const prev = await tbl_training_certificate.findById(toObjectId(id, "certificateId"));
  if (!prev) throw httpError(404, "Certificate not found");
  if (actor.role !== "Admin" && instituteId && prev.institute_id && String(prev.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute certificate access denied");
  }

  const now = new Date();
  prev.certificate_status = CERTIFICATE_STATUSES.ARCHIVED;
  prev.history.push({
    action: "ARCHIVED_FOR_REISSUE",
    status: CERTIFICATE_STATUSES.ARCHIVED,
    actor_id: actor.userId ? toObjectId(actor.userId, "userId") : null,
    remarks: reason || "Reissued",
    at: now,
  });
  if (typeof prev.save === "function") await prev.save();

  const newCertId = generateUniqueCertificateId();
  const newCert = await tbl_training_certificate.create({
    certificate_id: newCertId,
    verification_token: crypto.randomBytes(12).toString("hex"),
    institute_id: prev.institute_id,
    student_id: prev.student_id,
    training_program_id: prev.training_program_id,
    training_batch_id: prev.training_batch_id,
    certificate_template_id: prev.certificate_template_id,
    certificate_type: prev.certificate_type,
    eligibility_status: prev.eligibility_status,
    eligibility_snapshot: prev.eligibility_snapshot,
    certificate_status: CERTIFICATE_STATUSES.ISSUED,
    completion_date: prev.completion_date,
    issue_date: now,
    issued_by: actor.userId ? toObjectId(actor.userId, "userId") : null,
    issued_at: now,
    reissued_from_id: prev._id,
    metadata_snapshot: { ...(prev.metadata_snapshot || {}), certificate_id: newCertId, issue_date: now.toISOString().slice(0, 10) },
    rendered_html: prev.rendered_html ? prev.rendered_html.replace(prev.certificate_id, newCertId) : "",
    history: [
      {
        action: "REISSUED",
        status: CERTIFICATE_STATUSES.ISSUED,
        actor_id: actor.userId ? toObjectId(actor.userId, "userId") : null,
        remarks: reason || "Authorized reissue",
        at: now,
      },
    ],
  });

  await writeAuditSafe({ actor, action: "CERTIFICATE_REISSUED", targetId: newCert._id, details: { previous_id: prev.certificate_id, new_id: newCertId } });
  await sendNotificationSafe({
    userId: prev.student_id,
    title: "Training Certificate Reissued",
    message: `A reissued certificate (${newCertId}) has been generated for you.`,
    meta: { certificate_id: newCertId },
  });
  return newCert;
}

export async function revokeCertificate(id, reason = "", actor = {}) {
  const instituteId = resolveInstituteId(actor, {});
  if (!reason || !String(reason).trim()) {
    throw httpError(400, "A revocation reason is mandatory");
  }
  const cert = await tbl_training_certificate.findById(toObjectId(id, "certificateId"));
  if (!cert) throw httpError(404, "Certificate not found");
  if (actor.role !== "Admin" && instituteId && cert.institute_id && String(cert.institute_id) !== String(instituteId)) {
    throw httpError(403, "Cross-institute certificate access denied");
  }

  const now = new Date();
  cert.certificate_status = CERTIFICATE_STATUSES.REVOKED;
  cert.revoked_by = actor.userId ? toObjectId(actor.userId, "userId") : null;
  cert.revoked_at = now;
  cert.revocation_reason = String(reason).trim();
  cert.history.push({
    action: "REVOKED",
    status: CERTIFICATE_STATUSES.REVOKED,
    actor_id: cert.revoked_by,
    remarks: cert.revocation_reason,
    at: now,
  });
  if (typeof cert.save === "function") await cert.save();

  await writeAuditSafe({ actor, action: "CERTIFICATE_REVOKED", targetId: cert._id, details: { reason: cert.revocation_reason } });
  await sendNotificationSafe({
    userId: cert.student_id,
    title: "Training Certificate Revoked",
    message: `Your certificate (${cert.certificate_id}) was revoked. Reason: ${cert.revocation_reason}`,
    meta: { certificate_id: cert.certificate_id },
  });
  return cert;
}

export async function getMyCertificates(actor = {}) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const studentId = toObjectId(actor.userId, "student_id");
  const certificates = isModelActive(tbl_training_certificate, "find")
    ? await resolveQuery(
        tbl_training_certificate
          .find({ student_id: studentId, certificate_status: { $ne: CERTIFICATE_STATUSES.ARCHIVED } })
          .populate("training_program_id", "title duration_label")
          .populate("training_batch_id", "batch_name batch_code")
          .sort({ createdAt: -1 }),
      )
    : [];
  return { certificates };
}

export async function downloadCertificatePdf(id, actor = {}, pdfRenderer = generatePdfFromHtml) {
  if (!actor || !actor.userId) throw httpError(401, "Authentication required");
  const cert = await resolveQuery(tbl_training_certificate.findById(toObjectId(id, "certificateId")));
  if (!cert) throw httpError(404, "Certificate not found");

  if (actor.role === "Student") {
    if (String(cert.student_id) !== String(actor.userId)) {
      throw httpError(403, "Students can only download their own certificates");
    }
    if (cert.certificate_status !== CERTIFICATE_STATUSES.ISSUED) {
      throw httpError(403, "Only issued certificates can be downloaded by students");
    }
  } else {
    const instituteId = resolveInstituteId(actor, {});
    if (actor.role !== "Admin" && instituteId && cert.institute_id && String(cert.institute_id) !== String(instituteId)) {
      throw httpError(403, "Cross-institute certificate download denied");
    }
  }

  const html = cert.rendered_html || renderCertificateHtml(DEFAULT_CERTIFICATE_HTML, cert.metadata_snapshot || {});
  const pdfBuffer = await pdfRenderer(html);
  return { certificate_id: cert.certificate_id, pdfBuffer };
}

export async function verifyCertificatePublic(certificateIdOrToken) {
  const key = String(certificateIdOrToken || "").trim();
  if (!key) throw httpError(400, "Certificate ID is required");

  const cert = isModelActive(tbl_training_certificate, "findOne")
    ? await resolveQuery(
        tbl_training_certificate
          .findOne({ $or: [{ certificate_id: key }, { verification_token: key }] })
          .populate("training_program_id", "title"),
      )
    : null;

  if (!cert) {
    return {
      valid: false,
      status: "INVALID",
      certificate_id: key,
      message: "Certificate not found or invalid",
    };
  }

  if (cert.certificate_status === CERTIFICATE_STATUSES.REVOKED) {
    return {
      valid: false,
      status: "REVOKED",
      certificate_id: cert.certificate_id,
      student_name: cert.metadata_snapshot?.student_name || "Student",
      program_name: cert.training_program_id?.title || cert.metadata_snapshot?.program_name || "",
      institution_name: cert.metadata_snapshot?.institution_name || "The Spot Campus",
      certificate_type: cert.certificate_type,
      issue_date: cert.issue_date,
      revoked_at: cert.revoked_at,
      revocation_reason: cert.revocation_reason || "Revoked by institution",
    };
  }

  if (cert.certificate_status !== CERTIFICATE_STATUSES.ISSUED) {
    return {
      valid: false,
      status: cert.certificate_status,
      certificate_id: cert.certificate_id,
      message: "Certificate has not been issued",
    };
  }

  return {
    valid: true,
    status: "VALID",
    certificate_id: cert.certificate_id,
    student_name: cert.metadata_snapshot?.student_name || "Student",
    program_name: cert.training_program_id?.title || cert.metadata_snapshot?.program_name || "",
    institution_name: cert.metadata_snapshot?.institution_name || "The Spot Campus",
    certificate_type: cert.certificate_type,
    issue_date: cert.issue_date,
  };
}

export async function getCertificateReports(query = {}, actor = {}) {
  const instituteId = resolveInstituteId(actor, query);
  const filter = {};
  if (instituteId) filter.institute_id = instituteId;
  if (query.training_program_id) filter.training_program_id = toObjectId(query.training_program_id, "training_program_id");
  if (query.training_batch_id) filter.training_batch_id = toObjectId(query.training_batch_id, "training_batch_id");
  if (query.certificate_status) filter.certificate_status = query.certificate_status;

  const certificates = isModelActive(tbl_training_certificate, "find")
    ? await resolveQuery(
        tbl_training_certificate
          .find(filter)
          .populate("student_id", "student_name email")
          .populate("training_program_id", "title")
          .populate("training_batch_id", "batch_name batch_code")
          .sort({ createdAt: -1 }),
      )
    : [];

  return {
    summary: {
      total: certificates.length,
      pending_approval: certificates.filter((c) => c.certificate_status === CERTIFICATE_STATUSES.PENDING_APPROVAL).length,
      generated: certificates.filter((c) => c.certificate_status === CERTIFICATE_STATUSES.GENERATED).length,
      issued: certificates.filter((c) => c.certificate_status === CERTIFICATE_STATUSES.ISSUED).length,
      revoked: certificates.filter((c) => c.certificate_status === CERTIFICATE_STATUSES.REVOKED).length,
    },
    certificates,
  };
}
