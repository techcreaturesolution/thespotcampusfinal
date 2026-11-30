/**
 * S3-08 — Job-Specific Resume Configuration Service
 *
 * Manages candidate-to-opportunity resume selection with:
 * - Strict ownership & eligibility verification
 * - Lifecycle & institute isolation checks
 * - Clear precedence: Job-Specific Config -> Candidate Default Resume -> Legacy Resume
 * - Immutable snapshot capture at application submission time
 */

import crypto from "crypto";
import mongoose from "mongoose";
import JobResumeConfig, {
  RESUME_CONFIG_SOURCE_TYPES,
  RESUME_CONFIG_STATUS,
} from "./jobResumeConfig.model.js";
import ResumeVersion from "./resumeVersion.model.js";
import DocumentModel from "../documents/document.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_student from "../student/student.model.js";
import tbl_application from "../application/application.model.js";
import tbl_resume from "../student/resume.model.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from "../../errors/customErrors.js";
import {
  DOCUMENT_STATUS,
  DOCUMENT_TYPES,
  JOB_LIFECYCLE_STATUS,
  RESUME_VERSION_STATUS,
} from "../../utils/constants.js";
import {
  isJobAcceptingApplications,
  resolveEffectiveLifecycleStatus,
} from "../job/jobLifecycle.service.js";
import { recordAuditLog } from "../audit/audit.service.js";

// ---------------------------------------------------------------------------
// Pure Helpers
// ---------------------------------------------------------------------------

/**
 * Checks whether an opportunity lifecycle state allows new job-specific resume configuration.
 */
export function assertJobAllowsResumeConfig(job, now = new Date()) {
  if (!job) throw new NotFoundError("Opportunity not found");
  const status = resolveEffectiveLifecycleStatus(job);
  if (status !== JOB_LIFECYCLE_STATUS.PUBLISHED) {
    throw new ConflictError(
      `Cannot configure resume for an opportunity in ${status} state`,
    );
  }
  if (!isJobAcceptingApplications(job, now)) {
    throw new ConflictError(
      "Cannot configure resume: application deadline has passed",
    );
  }
}

/**
 * Resolves effective resume precedence cleanly:
 * 1) Active Job-Specific Config
 * 2) Candidate Default Resume Version
 * 3) null (caller checks legacy tbl_resume if needed)
 */
export function resolveEffectiveResumeChoice({
  jobConfig = null,
  defaultResumeVersion = null,
} = {}) {
  if (jobConfig && jobConfig.config_status === RESUME_CONFIG_STATUS.ACTIVE) {
    return {
      mode: "JOB_SPECIFIC",
      source_type: jobConfig.source_type,
      resume_version_id: jobConfig.resume_version_id || null,
      document_id: jobConfig.document_id || null,
    };
  }
  if (defaultResumeVersion) {
    return {
      mode: "DEFAULT_RESUME",
      source_type: RESUME_CONFIG_SOURCE_TYPES.RESUME_VERSION,
      resume_version_id: defaultResumeVersion._id || null,
      document_id: null,
    };
  }
  return null;
}

/**
 * Strips protected fields from config payloads to block mass assignment.
 */
export function sanitizeJobResumeConfigPayload(body = {}) {
  if (!body || typeof body !== "object") return {};
  return {
    source_type: body.source_type,
    resume_version_id: body.resume_version_id || null,
    document_id: body.document_id || null,
  };
}

// ---------------------------------------------------------------------------
// Internal Validators
// ---------------------------------------------------------------------------

async function verifyStudentAndJobAccess(studentId, jobId) {
  if (!mongoose.Types.ObjectId.isValid(studentId)) {
    throw new UnauthorizedError("Valid authenticated student is required");
  }
  if (!mongoose.Types.ObjectId.isValid(jobId)) {
    throw new BadRequestError("Invalid job ID");
  }

  const [student, job] = await Promise.all([
    tbl_student.findById(studentId).select("_id college_id is_deleted").lean(),
    tbl_jobpost.findById(jobId).lean(),
  ]);

  if (!student || student.is_deleted) {
    throw new NotFoundError("Student not found");
  }
  if (!job) {
    throw new NotFoundError("Opportunity not found");
  }

  // Institute scope check (bridging student.college_id -> institute_id)
  const studentInstituteId = student.college_id ? String(student.college_id) : null;
  const approvedList = Array.isArray(job.approved_colleges)
    ? job.approved_colleges.map((id) => String(id))
    : [];
  const jobInstituteId = job.institute_id ? String(job.institute_id) : null;

  if (
    studentInstituteId &&
    (approvedList.length > 0 || jobInstituteId) &&
    !approvedList.includes(studentInstituteId) &&
    jobInstituteId !== studentInstituteId
  ) {
    throw new NotFoundError("Opportunity not found");
  }

  return { student, job, instituteId: studentInstituteId };
}

async function verifyOwnedResumeResource(studentId, { source_type, resume_version_id, document_id }) {
  if (source_type === RESUME_CONFIG_SOURCE_TYPES.RESUME_VERSION) {
    if (!resume_version_id || !mongoose.Types.ObjectId.isValid(resume_version_id)) {
      throw new BadRequestError("Valid resume_version_id is required");
    }
    const rv = await ResumeVersion.findById(resume_version_id).lean();
    if (!rv || rv.is_deleted || rv.status !== RESUME_VERSION_STATUS.ACTIVE) {
      throw new NotFoundError("Selected resume version is unavailable or deleted");
    }
    if (String(rv.student_id) !== String(studentId)) {
      throw new UnauthorizedError("Access denied: you do not own this resume version");
    }
    return {
      source_type: RESUME_CONFIG_SOURCE_TYPES.RESUME_VERSION,
      resume_version_id: rv._id,
      document_id: null,
      resource: rv,
    };
  }

  if (source_type === RESUME_CONFIG_SOURCE_TYPES.DOCUMENT) {
    if (!document_id || !mongoose.Types.ObjectId.isValid(document_id)) {
      throw new BadRequestError("Valid document_id is required");
    }
    const doc = await DocumentModel.findById(document_id).lean();
    if (
      !doc ||
      doc.is_deleted ||
      doc.status !== DOCUMENT_STATUS.ACTIVE ||
      doc.document_type !== DOCUMENT_TYPES.RESUME
    ) {
      throw new NotFoundError("Selected resume document is unavailable or deleted");
    }
    if (String(doc.owner_id) !== String(studentId)) {
      throw new UnauthorizedError("Access denied: you do not own this resume document");
    }
    return {
      source_type: RESUME_CONFIG_SOURCE_TYPES.DOCUMENT,
      resume_version_id: null,
      document_id: doc._id,
      resource: doc,
    };
  }

  throw new BadRequestError("source_type must be RESUME_VERSION or DOCUMENT");
}

// ---------------------------------------------------------------------------
// Public Service Operations
// ---------------------------------------------------------------------------

export async function upsertJobResumeConfig(actor, jobId, rawBody) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only students can configure job-specific resumes");
  }

  const studentId = actor.userId;
  const payload = sanitizeJobResumeConfigPayload(rawBody);
  const { job, instituteId } = await verifyStudentAndJobAccess(studentId, jobId);

  assertJobAllowsResumeConfig(job, new Date());

  const alreadyApplied = await tbl_application.exists({
    student_id: studentId,
    job_id: jobId,
  });
  if (alreadyApplied) {
    throw new ConflictError(
      "Cannot change job-specific resume configuration after application has been submitted",
    );
  }

  const verified = await verifyOwnedResumeResource(studentId, payload);

  const existing = await JobResumeConfig.findOne({
    student_id: studentId,
    job_id: jobId,
  }).lean();

  const updated = await JobResumeConfig.findOneAndUpdate(
    { student_id: studentId, job_id: jobId },
    {
      $set: {
        institute_id: instituteId || null,
        source_type: verified.source_type,
        resume_version_id: verified.resume_version_id,
        document_id: verified.document_id,
        config_status: RESUME_CONFIG_STATUS.ACTIVE,
        invalidation_reason: "",
      },
      $inc: { version: 1 },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  await recordAuditLog({
    actorId: studentId,
    actorRole: "Student",
    targetModel: "JobResumeConfig",
    targetId: updated._id,
    instituteId: instituteId || null,
    action: existing ? "JOB_RESUME_CONFIG_UPDATED" : "JOB_RESUME_CONFIGURED",
    relatedEntityType: "Job",
    relatedEntityId: job._id,
    newValues: {
      job_id: String(job._id),
      source_type: verified.source_type,
      resume_version_id: verified.resume_version_id ? String(verified.resume_version_id) : null,
      document_id: verified.document_id ? String(verified.document_id) : null,
    },
  });

  return updated;
}

export async function getJobResumeConfig(actor, jobId) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only students can view their job-specific resume configuration");
  }
  const studentId = actor.userId;
  await verifyStudentAndJobAccess(studentId, jobId);

  const [config, defaultResume, existingApp] = await Promise.all([
    JobResumeConfig.findOne({ student_id: studentId, job_id: jobId }).lean(),
    ResumeVersion.findOne({
      student_id: studentId,
      is_default: true,
      is_deleted: false,
      status: RESUME_VERSION_STATUS.ACTIVE,
    })
      .select("_id name target_role updatedAt")
      .lean(),
    tbl_application
      .findOne({ student_id: studentId, job_id: jobId })
      .select("_id submitted_resume_snapshot createdAt")
      .lean(),
  ]);

  let currentConfig = config;
  // Detect if configured resume became deleted/archived
  if (currentConfig && currentConfig.config_status === RESUME_CONFIG_STATUS.ACTIVE) {
    try {
      await verifyOwnedResumeResource(studentId, currentConfig);
    } catch {
      currentConfig = await JobResumeConfig.findByIdAndUpdate(
        currentConfig._id,
        {
          $set: {
            config_status: RESUME_CONFIG_STATUS.INVALIDATED,
            invalidation_reason: "Configured resume is no longer active or was deleted",
          },
        },
        { new: true },
      ).lean();
    }
  }

  return {
    jobSpecificConfig: currentConfig,
    defaultResume,
    effectiveResume: resolveEffectiveResumeChoice({
      jobConfig: currentConfig,
      defaultResumeVersion: defaultResume,
    }),
    submittedApplicationResume: existingApp?.submitted_resume_snapshot || null,
    hasApplied: Boolean(existingApp),
  };
}

export async function removeJobResumeConfig(actor, jobId) {
  if (!actor || actor.role !== "Student") {
    throw new UnauthorizedError("Only students can remove job-specific resume configurations");
  }
  const studentId = actor.userId;
  const { instituteId } = await verifyStudentAndJobAccess(studentId, jobId);

  const alreadyApplied = await tbl_application.exists({
    student_id: studentId,
    job_id: jobId,
  });
  if (alreadyApplied) {
    throw new ConflictError(
      "Cannot remove job-specific resume configuration after application submission",
    );
  }

  const deleted = await JobResumeConfig.findOneAndDelete({
    student_id: studentId,
    job_id: jobId,
  }).lean();
  if (!deleted) {
    throw new NotFoundError("No job-specific resume configuration found");
  }

  await recordAuditLog({
    actorId: studentId,
    actorRole: "Student",
    targetModel: "JobResumeConfig",
    targetId: deleted._id,
    instituteId: instituteId || null,
    action: "JOB_RESUME_CONFIG_REMOVED",
    relatedEntityType: "Job",
    relatedEntityId: jobId,
  });

  return { deleted: true };
}

/**
 * Resolves and snapshots the authoritative resume for application submission.
 * Ensures later resume edits/deletions NEVER alter historical application evidence.
 */
export async function resolveResumeForApplicationSubmission(studentId, jobId, overrideBody = {}) {
  const now = new Date();

  // Optional direct resume selection passed during apply
  if (overrideBody?.source_type && (overrideBody?.resume_version_id || overrideBody?.document_id)) {
    const verified = await verifyOwnedResumeResource(studentId, overrideBody);
    return buildImmutableSnapshot(verified, "EXPLICIT_SUBMISSION", now);
  }

  const config = await JobResumeConfig.findOne({ student_id: studentId, job_id: jobId }).lean();
  if (config) {
    if (config.config_status === RESUME_CONFIG_STATUS.INVALIDATED) {
      throw new ConflictError(
        "Your configured resume for this opportunity is no longer valid; please select a valid resume before applying",
      );
    }
    try {
      const verified = await verifyOwnedResumeResource(studentId, config);
      return buildImmutableSnapshot(verified, "JOB_SPECIFIC_CONFIG", now);
    } catch {
      await JobResumeConfig.updateOne(
        { _id: config._id },
        {
          $set: {
            config_status: RESUME_CONFIG_STATUS.INVALIDATED,
            invalidation_reason: "Configured resume became unavailable before submission",
          },
        },
      );
      throw new ConflictError(
        "Your configured resume for this opportunity was deleted or archived; please select another resume",
      );
    }
  }

  // Precedence 2: Candidate Default Resume Version
  const defaultVersion = await ResumeVersion.findOne({
    student_id: studentId,
    is_default: true,
    is_deleted: false,
    status: RESUME_VERSION_STATUS.ACTIVE,
  }).lean();

  if (defaultVersion) {
    return buildImmutableSnapshot(
      {
        source_type: RESUME_CONFIG_SOURCE_TYPES.RESUME_VERSION,
        resume_version_id: defaultVersion._id,
        document_id: null,
        resource: defaultVersion,
      },
      "DEFAULT_RESUME_VERSION",
      now,
    );
  }

  // Precedence 3: Legacy compiled CV (tbl_resume)
  const legacyResume = await tbl_resume.findOne({ student_id: studentId }).lean();
  if (legacyResume && legacyResume.ai_compiled_html) {
    return {
      source_type: "LEGACY_CV",
      selection_origin: "LEGACY_FALLBACK",
      resume_version_id: null,
      document_id: null,
      title: "Compiled Profile CV",
      target_role: "",
      content_hash: crypto
        .createHash("sha256")
        .update(String(legacyResume.ai_compiled_html))
        .digest("hex"),
      captured_at: now,
    };
  }

  return null;
}

function buildImmutableSnapshot(verified, selectionOrigin, now) {
  const res = verified.resource || {};
  const hashInput = res.last_compiled_html || res.checksum_sha256 || res.storage_key || String(res._id || "");
  return {
    source_type: verified.source_type,
    selection_origin: selectionOrigin,
    resume_version_id: verified.resume_version_id || null,
    document_id: verified.document_id || null,
    title: res.name || res.title || res.original_filename || "Resume",
    target_role: res.target_role || "",
    content_hash: crypto.createHash("sha256").update(String(hashInput)).digest("hex"),
    captured_at: now,
  };
}
