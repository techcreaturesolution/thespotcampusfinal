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
import { assertStudentInJobInstituteScope } from "../../utils/instituteScope.js";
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
    tbl_student.findById(studentId).select("_id institute_id college_id is_deleted").lean(),
    tbl_jobpost.findById(jobId).lean(),
  ]);

  if (!student || student.is_deleted) {
    throw new NotFoundError("Student not found");
  }
  if (!job) {
    throw new NotFoundError("Opportunity not found");
  }

  // Canonical institute scope check (via isolated instituteScope helper)
  const studentInstituteId = assertStudentInJobInstituteScope(job, student);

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
 * Resolves a resume by explicit ID (ResumeVersion or RESUME Document) with strict ownership
 * and active lifecycle checks. Never leaks another student's resume metadata.
 */
async function verifyOwnedResumeByAnyId(studentId, rawResumeId) {
  if (!rawResumeId || !mongoose.Types.ObjectId.isValid(rawResumeId)) {
    throw new BadRequestError("Valid resumeId is required");
  }

  const rv = await ResumeVersion.findById(rawResumeId).lean();
  if (rv) {
    if (String(rv.student_id) !== String(studentId)) {
      throw new UnauthorizedError("You are not authorized to use this resume");
    }
    if (rv.is_deleted || rv.status !== RESUME_VERSION_STATUS.ACTIVE) {
      throw new NotFoundError("This resume is no longer available");
    }
    return {
      source_type: RESUME_CONFIG_SOURCE_TYPES.RESUME_VERSION,
      resume_version_id: rv._id,
      document_id: null,
      resource: rv,
    };
  }

  const doc = await DocumentModel.findById(rawResumeId).lean();
  if (doc) {
    if (String(doc.owner_id) !== String(studentId)) {
      throw new UnauthorizedError("You are not authorized to use this resume");
    }
    if (
      doc.is_deleted ||
      doc.status !== DOCUMENT_STATUS.ACTIVE ||
      doc.document_type !== DOCUMENT_TYPES.RESUME
    ) {
      throw new NotFoundError("This resume is no longer available");
    }
    return {
      source_type: RESUME_CONFIG_SOURCE_TYPES.DOCUMENT,
      resume_version_id: null,
      document_id: doc._id,
      resource: doc,
    };
  }

  const legacy = await tbl_resume.findById(rawResumeId).lean();
  if (legacy) {
    if (String(legacy.student_id) !== String(studentId)) {
      throw new UnauthorizedError("You are not authorized to use this resume");
    }
    if (!legacy.ai_compiled_html) {
      throw new NotFoundError("This resume is no longer available");
    }
    return {
      source_type: "LEGACY_CV",
      resume_version_id: null,
      document_id: null,
      legacy_resume_id: legacy._id,
      resource: { ...legacy, title: "Compiled Profile CV" },
    };
  }

  throw new NotFoundError("Selected resume was not found");
}

/**
 * S6-02: Lists all active selectable resumes for the authenticated student
 * (ResumeVersions + active RESUME documents + compiled legacy CV if present).
 * Returns minimal selection fields without private storage keys.
 */
export async function listStudentSelectableResumes(studentId) {
  if (!studentId || !mongoose.Types.ObjectId.isValid(studentId)) {
    throw new UnauthorizedError("Valid authenticated student is required");
  }

  const [versions, documents, legacy] = await Promise.all([
    ResumeVersion.find({
      student_id: studentId,
      is_deleted: false,
      status: RESUME_VERSION_STATUS.ACTIVE,
    })
      .select("_id name target_role version_number is_default updatedAt createdAt")
      .sort({ is_default: -1, updatedAt: -1 })
      .lean(),
    DocumentModel.find({
      owner_id: studentId,
      document_type: DOCUMENT_TYPES.RESUME,
      is_deleted: false,
      status: DOCUMENT_STATUS.ACTIVE,
    })
      .select("_id title original_filename version_number updatedAt createdAt")
      .sort({ updatedAt: -1 })
      .lean(),
    tbl_resume.findOne({ student_id: studentId }).select("_id ai_compiled_html updatedAt").lean(),
  ]);

  const items = [];
  for (const rv of versions || []) {
    items.push({
      id: String(rv._id),
      source_type: RESUME_CONFIG_SOURCE_TYPES.RESUME_VERSION,
      name: rv.name || "Untitled Resume",
      fileName: null,
      targetRole: rv.target_role || "",
      version: rv.version_number ? `v${rv.version_number}` : "v1",
      isDefault: Boolean(rv.is_default),
      updatedAt: rv.updatedAt || rv.createdAt || null,
    });
  }

  for (const doc of documents || []) {
    items.push({
      id: String(doc._id),
      source_type: RESUME_CONFIG_SOURCE_TYPES.DOCUMENT,
      name: doc.title || doc.original_filename || "Uploaded Resume",
      fileName: doc.original_filename || null,
      targetRole: "",
      version: doc.version_number ? `v${doc.version_number}` : "v1",
      isDefault: false,
      updatedAt: doc.updatedAt || doc.createdAt || null,
    });
  }

  if (legacy && legacy.ai_compiled_html) {
    items.push({
      id: String(legacy._id),
      source_type: "LEGACY_CV",
      name: "Compiled Profile CV",
      fileName: null,
      targetRole: "",
      version: "legacy",
      isDefault: items.length === 0,
      updatedAt: legacy.updatedAt || null,
    });
  }

  return items;
}

/**
 * Resolves and snapshots the authoritative resume for application submission.
 * Ensures later resume edits/deletions NEVER alter historical application evidence.
 */
export async function resolveResumeForApplicationSubmission(studentId, jobId, overrideBody = {}) {
  const now = new Date();

  const explicitResumeId =
    overrideBody?.resumeId ||
    overrideBody?.resume_id ||
    overrideBody?.resume_version_id ||
    overrideBody?.document_id ||
    null;

  // S6-02: Explicit resume selection passed during apply (never silently fall back on invalid/unauthorized ID)
  if (explicitResumeId !== null && explicitResumeId !== undefined && explicitResumeId !== "") {
    if (overrideBody?.source_type && overrideBody.source_type !== "LEGACY_CV") {
      const verified = await verifyOwnedResumeResource(studentId, {
        source_type: overrideBody.source_type,
        resume_version_id:
          overrideBody.source_type === RESUME_CONFIG_SOURCE_TYPES.RESUME_VERSION
            ? explicitResumeId
            : overrideBody.resume_version_id,
        document_id:
          overrideBody.source_type === RESUME_CONFIG_SOURCE_TYPES.DOCUMENT
            ? explicitResumeId
            : overrideBody.document_id,
      });
      return buildImmutableSnapshot(verified, "EXPLICIT_SUBMISSION", now);
    }
    const verified = await verifyOwnedResumeByAnyId(studentId, explicitResumeId);
    return buildImmutableSnapshot(verified, "EXPLICIT_SUBMISSION", now);
  }

  // Reject partial/invalid source_type without an ID
  if (overrideBody?.source_type && overrideBody.source_type !== "LEGACY_CV") {
    throw new BadRequestError("Valid resumeId is required for explicit resume selection");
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
      legacy_resume_id: legacyResume._id || null,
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
    legacy_resume_id: verified.legacy_resume_id || null,
    title: res.name || res.title || res.original_filename || "Resume",
    target_role: res.target_role || "",
    content_hash: crypto.createHash("sha256").update(String(hashInput)).digest("hex"),
    captured_at: now,
  };
}
