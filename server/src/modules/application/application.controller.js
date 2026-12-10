import mongoose from "mongoose";
import tbl_application from "./application.model.js";
import tbl_student from "../student/student.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_payment from "../subscription/payment.model.js";
import { getActiveStudentSubscription } from "../../services/subscription.service.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_resume from "../student/resume.model.js";
import ResumeVersion from "../resumeVersions/resumeVersion.model.js";
import PlacementDrive from "../placementDrive/placementDrive.model.js";
import { StatusCodes } from "http-status-codes";
import { NotFoundError } from "../../errors/customErrors.js";
import { PLACEMENT_DRIVE_STATUS, RECRUITER_PERMISSIONS } from "../../utils/constants.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import { CANONICAL_ROLES, PERMISSIONS, normalizeRole } from "../../rbac/roleRegistry.js";
import { hasAllPermissions } from "../../rbac/rbac.service.js";
import {
  assertStudentInJobInstituteScope,
  resolveCanonicalStudentInstituteId,
  resolveCanonicalTpoInstituteId,
} from "../../utils/instituteScope.js";
import { checkApplicationEligibility, parseJobDeadline } from "../job/jobLifecycle.service.js";
import {
  listStudentSelectableResumes,
  resolveResumeForApplicationSubmission,
} from "../resumeVersions/jobResumeConfig.service.js";
import {
  assertNoDuplicateApplication,
  buildDuplicateApplicationResponse,
  getApplicationStatusHistory,
  getStudentOpportunityApplicationStatus,
  isDuplicateKeyError,
  recordInitialApplicationHistory,
  resolveTargetCanonicalStatusFromInput,
  transitionApplicationStatus,
  withdrawStudentApplication,
  shortlistApplication,
  bulkShortlistApplications,
  bulkUpdateApplicationStatus,
  listInstitutionApplications,
  getInstitutionApplicationDetail,
  getAuthorizedJobApplications,
} from "./application.service.js";
import ApplicationStatusHistory from "./applicationStatusHistory.model.js";
import { evaluateJobApplicationEligibility } from "../eligibility/eligibilityRule.service.js";
import { sanitizeEligibilityResultForStudent } from "../eligibility/rejectionReason.service.js";
import { recordAuditLog } from "../audit/audit.service.js";
import {
  dispatchApplicationNotification,
  dispatchDriveNotification,
} from "../notifications/notification.service.js";

const DRIVE_APPLICABLE_REG_STATUSES = new Set([
  "REGISTERED",
  "JOINED",
  "PARTICIPATED",
  "COMPLETED",
  "SHORTLISTED",
  "SELECTED",
]);

export const getAllApplications = async (req, res) => {
  try {
    const applications = await getAuthorizedJobApplications(req.params.id, req.user);
    res.status(StatusCodes.OK).json({ applications });
  } catch (error) {
    res
      .status(error?.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const createApplication = async (req, res) => {
  try {
    if (!req.user || req.user.role !== "Student") {
      return res.status(StatusCodes.FORBIDDEN).json({
        code: "FORBIDDEN",
        error: "Only authenticated students can submit applications",
      });
    }

    const requestedStudentId = req.body?.student_id || req.body?.studentId;
    if (requestedStudentId && String(requestedStudentId) !== String(req.user.userId)) {
      return res.status(StatusCodes.FORBIDDEN).json({
        code: "FORBIDDEN",
        error: "Students cannot submit applications on behalf of another student",
      });
    }

    const job = await tbl_jobpost.findById(req.params.id);
    if (!job) {
      throw new NotFoundError(`No job with id: ${req.params.id}`);
    }
    const eligibility = checkApplicationEligibility(job, new Date());
    if (!eligibility.eligible) {
      return res.status(StatusCodes.CONFLICT).json({
        code: eligibility.code,
        error: eligibility.message,
        msg: eligibility.message,
      });
    }

    // S3-Remediation: Enforce canonical institute scope on application submission
    const applyingStudent = await tbl_student
      .findById(req.user.userId)
      .select("_id institute_id college_id is_deleted")
      .lean();
    if (!applyingStudent || applyingStudent.is_deleted) {
      throw new NotFoundError("Student not found");
    }
    assertStudentInJobInstituteScope(job, applyingStudent);
    const studentInstituteId = resolveCanonicalStudentInstituteId(applyingStudent);

    // S6-01: Optional Placement Drive validation (registration, drive status, linked job, institute scope)
    const rawDriveId = req.body?.placement_drive_id || req.body?.drive_id || null;
    let linkedDrive = null;
    if (rawDriveId) {
      if (!mongoose.Types.ObjectId.isValid(rawDriveId)) {
        return res.status(StatusCodes.BAD_REQUEST).json({
          code: "INVALID_DRIVE_ID",
          error: "Invalid placement_drive_id",
        });
      }
      linkedDrive = await PlacementDrive.findOne({
        _id: new mongoose.Types.ObjectId(rawDriveId),
        institute_id: new mongoose.Types.ObjectId(studentInstituteId),
        is_deleted: { $ne: true },
      }).lean();

      if (!linkedDrive) {
        return res.status(StatusCodes.NOT_FOUND).json({
          code: "DRIVE_NOT_FOUND",
          error: "Placement drive not found in your institute",
        });
      }
      if (
        ![PLACEMENT_DRIVE_STATUS.PUBLISHED, PLACEMENT_DRIVE_STATUS.IN_PROGRESS].includes(
          linkedDrive.status,
        )
      ) {
        return res.status(StatusCodes.CONFLICT).json({
          code: "DRIVE_CLOSED",
          error: `Placement drive is ${linkedDrive.status} and not accepting applications`,
        });
      }

      const driveJobIds = new Set([
        ...(linkedDrive.job_id ? [String(linkedDrive.job_id)] : []),
        ...(Array.isArray(linkedDrive.job_ids) ? linkedDrive.job_ids.map(String) : []),
      ]);
      if (driveJobIds.size > 0 && !driveJobIds.has(String(job._id))) {
        return res.status(StatusCodes.BAD_REQUEST).json({
          code: "JOB_NOT_LINKED_TO_DRIVE",
          error: "Selected job is not linked to this placement drive",
        });
      }

      const myReg = (linkedDrive.registrations || []).find(
        (r) => String(r.student_id) === String(req.user.userId),
      );
      if (!myReg || !DRIVE_APPLICABLE_REG_STATUSES.has(myReg.status)) {
        return res.status(StatusCodes.FORBIDDEN).json({
          code: "REGISTRATION_REQUIRED",
          error: "Active drive registration is required before applying through this drive",
        });
      }
    }

    // S6-03: Authoritative server-side duplicate check (shared service + DB unique index)
    await assertNoDuplicateApplication(req.user.userId, req.params.id);

    // S4-12: Authoritative server-side automatic eligibility check before submission
    const autoEligibility = await evaluateJobApplicationEligibility(job, req.user.userId);
    if (!autoEligibility.eligible) {
      const safeEvaluation = sanitizeEligibilityResultForStudent(autoEligibility);
      recordAuditLog({
        actorId: req.user.userId,
        actorRole: "Student",
        targetUserId: req.user.userId,
        targetModel: "tbl_application",
        targetId: job._id,
        companyId: job.job_company_id || null,
        instituteId: studentInstituteId,
        action: "APPLICATION_REJECTED_INELIGIBLE",
        relatedEntityType: "tbl_jobpost",
        relatedEntityId: job._id,
        newValues: {
          placement_drive_id: linkedDrive ? String(linkedDrive._id) : null,
          rule_version: autoEligibility.rules_version ?? autoEligibility.ruleSetVersion ?? null,
        },
      }).catch(() => {});

      return res.status(StatusCodes.FORBIDDEN).json({
        code: "ELIGIBILITY_CRITERIA_NOT_MET",
        error: "You do not meet the eligibility criteria for this opportunity",
        rejection_reasons: safeEvaluation.rejection_reasons || [],
        evaluation: safeEvaluation,
      });
    }

    // Check if the student has an active paid subscription plan (centralized)
    const subCheck = await getActiveStudentSubscription(req.user.userId);
    if (!subCheck.active) {
      return res.status(StatusCodes.FORBIDDEN).json({
        error: "payment_required",
        requiresSubscription: true,
        msg: "An active student plan subscription is required to apply for job openings.",
      });
    }

    // S3-08: Resolve job-specific resume config -> default resume version -> legacy CV
    const resumeSnapshot = await resolveResumeForApplicationSubmission(
      req.user.userId,
      req.params.id,
      req.body || {},
    );
    if (!resumeSnapshot) {
      return res.status(StatusCodes.BAD_REQUEST).json({
        error: "cv_required",
        msg: "You must configure or generate a resume before applying.",
      });
    }

    let application;
    const resolvedResumeId =
      resumeSnapshot.resume_version_id ||
      resumeSnapshot.document_id ||
      resumeSnapshot.legacy_resume_id ||
      null;
    try {
      application = await tbl_application.create({
        student_id: req.user.userId,
        job_id: req.params.id,
        institute_id: studentInstituteId || null,
        placement_drive_id: linkedDrive ? linkedDrive._id : null,
        eligibility_status: autoEligibility.overridden ? "OVERRIDDEN" : "ELIGIBLE",
        eligibility_rule_version:
          autoEligibility.rules_version ?? autoEligibility.ruleSetVersion ?? null,
        eligibility_evaluated_at: autoEligibility.evaluatedAt || new Date(),
        eligibility_evaluation_id: autoEligibility.resultId || null,
        resume_id: resolvedResumeId,
        resume_source_type: resumeSnapshot.source_type || null,
        submitted_resume_snapshot: resumeSnapshot,
        canonical_status: "APPLIED",
        status_version: 0,
        deadline_at_submission: parseJobDeadline(job),
      });
    } catch (createErr) {
      if (isDuplicateKeyError(createErr)) {
        return res.status(StatusCodes.CONFLICT).json(buildDuplicateApplicationResponse());
      }
      throw createErr;
    }

    if (
      mongoose.connection.readyState === 1 ||
      ApplicationStatusHistory.create !== mongoose.Model.create
    ) {
      await recordInitialApplicationHistory({
        application,
        studentId: req.user.userId,
        instituteId: studentInstituteId,
        source: "APPLICATION_SUBMISSION",
      });
    }

    recordAuditLog({
      actorId: req.user.userId,
      actorRole: "Student",
      targetUserId: req.user.userId,
      targetModel: "tbl_application",
      targetId: application._id,
      companyId: job.job_company_id || null,
      instituteId: studentInstituteId,
      action: "APPLICATION_CREATED",
      relatedEntityType: "tbl_application",
      relatedEntityId: application._id,
      newValues: {
        job_id: String(job._id),
        placement_drive_id: linkedDrive ? String(linkedDrive._id) : null,
        eligibility_status: application.eligibility_status,
        eligibility_rule_version: application.eligibility_rule_version,
        resume_id: application.resume_id ? String(application.resume_id) : null,
        resume_source_type: application.resume_source_type || null,
        resume_title: resumeSnapshot.title || null,
      },
    }).catch(() => {});

    if (studentInstituteId) {
      const submitRecipients = [
        {
          userId: String(req.user.userId),
          role: "Student",
          email: applyingStudent.student_email || "",
        },
      ];
      dispatchApplicationNotification({
        instituteId: studentInstituteId,
        applicationId: application._id,
        driveId: linkedDrive ? linkedDrive._id : null,
        eventType: "APPLICATION_SUBMITTED",
        recipients: submitRecipients,
        context: {
          opportunityId: job._id,
          jobTitle: job.job_title || "Opportunity",
          driveName: linkedDrive?.name || "",
        },
        idempotencySuffix: `submit-${application._id}`,
      }).catch(() => {});

      if (job.job_company_id) {
        dispatchApplicationNotification({
          instituteId: studentInstituteId,
          applicationId: application._id,
          driveId: linkedDrive ? linkedDrive._id : null,
          eventType: "APPLICATION_NEW_RECEIVED",
          recipients: [{ userId: String(job.job_company_id), role: "Company" }],
          context: {
            opportunityId: job._id,
            jobTitle: job.job_title || "Opportunity",
          },
          idempotencySuffix: `new-${application._id}`,
        }).catch(() => {});
      }
    }

    if (linkedDrive) {
      dispatchDriveNotification({
        instituteId: studentInstituteId,
        driveId: linkedDrive._id,
        eventType: "DRIVE_REGISTRATION_CONFIRMED",
        recipients: [{ userId: String(req.user.userId), role: "Student" }],
        context: { driveName: linkedDrive.name },
        idempotencySuffix: `app-${application._id}`,
      }).catch(() => {});
    }

    res.status(StatusCodes.CREATED).json({
      success: true,
      application,
      resumeId: application.resume_id ? String(application.resume_id) : null,
    });
  } catch (error) {
    if (error?.payload) {
      return res.status(error.statusCode || StatusCodes.CONFLICT).json(error.payload);
    }
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message, msg: error.message });
  }
};

export const getApplicationStatus = async (req, res) => {
  try {
    if (!req.user || req.user.role !== "Student") {
      return res.status(StatusCodes.FORBIDDEN).json({
        code: "FORBIDDEN",
        error: "Only authenticated students can check their application status",
      });
    }
    const status = await getStudentOpportunityApplicationStatus(req.user.userId, req.params.id);
    return res.status(StatusCodes.OK).json(status);
  } catch (error) {
    return res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message, msg: error.message });
  }
};

export const getMySelectableResumes = async (req, res) => {
  try {
    if (!req.user || req.user.role !== "Student") {
      return res.status(StatusCodes.FORBIDDEN).json({
        code: "FORBIDDEN",
        error: "Only authenticated students can list their resumes",
      });
    }
    const resumes = await listStudentSelectableResumes(req.user.userId);
    return res.status(StatusCodes.OK).json({ resumes });
  } catch (error) {
    return res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message, msg: error.message });
  }
};

export const getApplicationEligibilityPreview = async (req, res) => {
  try {
    if (!req.user || req.user.role !== "Student") {
      return res.status(StatusCodes.FORBIDDEN).json({
        code: "FORBIDDEN",
        error: "Only authenticated students can preview eligibility",
      });
    }
    const job = await tbl_jobpost.findById(req.params.id).lean();
    if (!job) {
      throw new NotFoundError(`No job with id: ${req.params.id}`);
    }
    const student = await tbl_student
      .findById(req.user.userId)
      .select("_id institute_id college_id is_deleted")
      .lean();
    if (!student || student.is_deleted) {
      throw new NotFoundError("Student not found");
    }
    assertStudentInJobInstituteScope(job, student);

    const autoEligibility = await evaluateJobApplicationEligibility(job, req.user.userId);
    const safeEvaluation = sanitizeEligibilityResultForStudent(autoEligibility);

    let driveRegistrationStatus = null;
    if (req.query?.placement_drive_id && mongoose.Types.ObjectId.isValid(req.query.placement_drive_id)) {
      const instId = resolveCanonicalStudentInstituteId(student);
      const drive = await PlacementDrive.findOne({
        _id: new mongoose.Types.ObjectId(req.query.placement_drive_id),
        institute_id: new mongoose.Types.ObjectId(instId),
        is_deleted: { $ne: true },
      })
        .select("registrations status")
        .lean();
      if (drive) {
        const reg = (drive.registrations || []).find(
          (r) => String(r.student_id) === String(req.user.userId),
        );
        driveRegistrationStatus = reg?.status || "NOT_REGISTERED";
      }
    }

    return res.status(StatusCodes.OK).json({
      eligible: Boolean(autoEligibility.eligible),
      rejection_reasons: safeEvaluation.rejection_reasons || [],
      rule_version: autoEligibility.rules_version ?? autoEligibility.ruleSetVersion ?? null,
      evaluated_at: autoEligibility.evaluatedAt || new Date(),
      drive_registration_status: driveRegistrationStatus,
    });
  } catch (error) {
    return res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message, msg: error.message });
  }
};

const PROTECTED_APPLICATION_FIELDS = new Set([
  "_id",
  "student_id",
  "studentId",
  "job_id",
  "jobId",
  "company_id",
  "companyId",
  "institute_id",
  "instituteId",
  "college_id",
  "collegeId",
  "university_id",
  "universityId",
  "placement_drive_id",
  "eligibility_status",
  "eligibility_rule_version",
  "eligibility_evaluated_at",
  "eligibility_evaluation_id",
  "application_owner",
  "selection_result",
  "offer_status",
  "withdrawn_at",
  "withdrawn_by",
  "status_version",
  "resume_id",
  "resume_version_id",
  "resume_snapshot",
  "created_by",
  "updated_by",
]);

const TERMINAL_APPLICATION_STATUSES = new Set(["WITHDRAWN", "REJECTED", "SELECTED"]);

export const updateApplication = async (req, res) => {
  try {
    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return res.status(StatusCodes.BAD_REQUEST).json({ error: "Invalid application ID" });
    }

    const user = req.user;
    if (!user || !user.userId) {
      return res.status(StatusCodes.UNAUTHORIZED).json({ error: "Authentication required" });
    }

    const body = req.body && typeof req.body === "object" ? req.body : {};
    const attemptedProtected = Object.keys(body).filter((k) => PROTECTED_APPLICATION_FIELDS.has(k));
    if (attemptedProtected.length > 0) {
      return res.status(StatusCodes.FORBIDDEN).json({
        error: `Modification of protected field(s) is forbidden: ${attemptedProtected.join(", ")}`,
        code: "MASS_ASSIGNMENT_BLOCKED",
      });
    }

    const application = await tbl_application.findById(id).populate("job_id");
    if (!application) throw new NotFoundError(`No application with id: ${id}`);

    const canonicalRole = normalizeRole(user.canonicalRole || user.role);
    const updates = {};

    if (canonicalRole === CANONICAL_ROLES.STUDENT) {
      // Validate application ownership: Student can only update their own application
      if (!application.student_id || String(application.student_id) !== String(user.userId)) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot modify another student's application" });
      }
      const currentCanonical = String(application.canonical_status || "APPLIED").toUpperCase();
      if (TERMINAL_APPLICATION_STATUSES.has(currentCanonical)) {
        return res.status(StatusCodes.CONFLICT).json({
          error: `Application cannot be modified in terminal status '${currentCanonical}'`,
        });
      }

      const studentReqStatus = String(
        body.canonical_status || body.newStatus || body.status || "",
      )
        .trim()
        .toUpperCase();
      if (studentReqStatus === "WITHDRAWN" || body.round_status === "withdrawn") {
        const wResult = await withdrawStudentApplication({
          applicationId: id,
          actor: user,
          reason: body.reason || body.student_reason || null,
          body,
        });
        return res.status(StatusCodes.OK).json(wResult);
      } else if (studentReqStatus) {
        return res.status(StatusCodes.FORBIDDEN).json({
          error: "Students can only withdraw their application",
        });
      }

      if (body.student_decision !== undefined) {
        updates.student_decision = String(body.student_decision).trim().slice(0, 100);
      }
      if (body.student_reason !== undefined) {
        updates.student_reason = String(body.student_reason).trim().slice(0, 1000);
      }
    } else if (canonicalRole === CANONICAL_ROLES.RECRUITER_COMPANY_HR) {
      const ctx = await resolveCompanyRecruitmentActor(user, {
        requiredPermission: RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
        mode: "write",
      });
      const rawJobCompany =
        application.job_id?.job_company_id?._id ||
        application.job_id?.job_company_id ||
        null;
      const companyId = rawJobCompany ? String(rawJobCompany) : null;
      if (!companyId || companyId !== ctx.effectiveCompanyId) {
        return res.status(StatusCodes.FORBIDDEN).json({
          error: "Access denied: cannot modify applications for jobs belonging to another company",
        });
      }
      const allowlist = [
        "canonical_status",
        "newStatus",
        "status",
        "application_status",
        "application_current_status",
        "company_reason",
        "current_round",
        "total_rounds",
        "round_status",
        "final_result",
      ];
      for (const f of allowlist) {
        if (body[f] !== undefined) updates[f] = body[f];
      }
    } else if (canonicalRole === CANONICAL_ROLES.SUPER_ADMIN) {
      const allowlist = [
        "canonical_status",
        "newStatus",
        "status",
        "application_status",
        "application_current_status",
        "company_reason",
        "student_reason",
        "student_decision",
        "current_round",
        "total_rounds",
        "round_status",
        "final_result",
      ];
      for (const f of allowlist) {
        if (body[f] !== undefined) updates[f] = body[f];
      }
    } else if (
      canonicalRole === CANONICAL_ROLES.COLLEGE_ADMIN ||
      canonicalRole === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER ||
      canonicalRole === CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR
    ) {
      const student = await tbl_student
        .findById(application.student_id)
        .select("_id institute_id college_id degree_id branch_id is_deleted")
        .lean();
      if (!student || student.is_deleted) {
        return res.status(StatusCodes.NOT_FOUND).json({ error: "Student associated with application not found" });
      }
      const studentInstituteId = resolveCanonicalStudentInstituteId(student);
      if (canonicalRole === CANONICAL_ROLES.COLLEGE_ADMIN && studentInstituteId !== String(user.userId)) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: student does not belong to your institute" });
      }
      if (canonicalRole === CANONICAL_ROLES.TPO_PLACEMENT_OFFICER) {
        const tpo = await tbl_tpo.findById(user.userId);
        const tpoInstituteId = resolveCanonicalTpoInstituteId(tpo);
        if (!tpo || !tpoInstituteId || studentInstituteId !== tpoInstituteId) {
          return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: student does not belong to your institution" });
        }
        if (tpo.tpo_degree_id && student.degree_id && String(tpo.tpo_degree_id) !== String(student.degree_id)) {
          return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: student does not belong to your assigned degree" });
        }
      }
      if (canonicalRole === CANONICAL_ROLES.DEPARTMENT_PLACEMENT_COORDINATOR) {
        if (!hasAllPermissions(user.permissions || [], [PERMISSIONS.DEPARTMENT_DRIVE_COORDINATE])) {
          return res.status(StatusCodes.FORBIDDEN).json({ error: "Missing DEPARTMENT_DRIVE_COORDINATE permission" });
        }
        const actorCollegeId = user.scope?.collegeId ? String(user.scope.collegeId) : null;
        if (!actorCollegeId || studentInstituteId !== actorCollegeId) {
          return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cross-college access denied" });
        }
        const deptIds = Array.isArray(user.scope?.departmentIds) ? user.scope.departmentIds.map(String) : [];
        const stuBranch = student.branch_id ? String(student.branch_id) : null;
        if (!stuBranch || !deptIds.includes(stuBranch)) {
          return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cross-department access denied" });
        }
      }
      const instAllowlist = ["canonical_status", "newStatus", "status", "application_status"];
      for (const f of instAllowlist) {
        if (body[f] !== undefined) updates[f] = body[f];
      }
    } else {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
    }

    if (Object.keys(updates).length === 0) {
      return res.status(StatusCodes.BAD_REQUEST).json({ error: "No authorized or valid fields provided to update" });
    }

    const targetCanonicalStatus = resolveTargetCanonicalStatusFromInput(updates);
    if (targetCanonicalStatus === "SHORTLISTED") {
      const sResult = await shortlistApplication({
        applicationId: id,
        actor: user,
        reason: body.reason || body.company_reason || null,
        revalidateEligibility: body.revalidateEligibility !== false,
        body,
      });
      return res.status(StatusCodes.OK).json(sResult);
    }
    if (targetCanonicalStatus) {
      const { newStatus: _ns, status: _st, ...extraUpdates } = updates;
      const result = await transitionApplicationStatus({
        application,
        targetStatus: targetCanonicalStatus,
        actor: user,
        reason: body.reason || body.company_reason || body.student_reason || null,
        comment: body.comment || null,
        extraUpdates,
        source: "API",
      });
      return res.status(StatusCodes.OK).json({
        msg: result.changed ? "Application status updated" : "Application status unchanged",
        application: result.application,
        historyEntry: result.historyEntry,
      });
    }

    // Prevent non-transition updates on terminal applications
    const currentStatus = String(application.canonical_status || "APPLIED").toUpperCase();
    if (TERMINAL_APPLICATION_STATUSES.has(currentStatus) && canonicalRole !== CANONICAL_ROLES.SUPER_ADMIN) {
      return res.status(StatusCodes.CONFLICT).json({
        error: `Cannot update fields when application is in terminal status '${currentStatus}'`,
      });
    }

    // Atomic optimistic-concurrency update + audit log
    const updatedApplication = await tbl_application.findOneAndUpdate(
      { _id: id, status_version: application.status_version ?? 0 },
      { $set: updates },
      { new: true },
    );
    if (!updatedApplication) {
      return res.status(StatusCodes.CONFLICT).json({
        error: "Concurrent modification detected. Please refresh and try again.",
      });
    }

    recordAuditLog({
      actorId: user.userId,
      actorRole: canonicalRole || user.role,
      targetUserId: application.student_id || user.userId,
      targetModel: "tbl_application",
      targetId: application._id,
      companyId: application.job_id?.job_company_id || null,
      instituteId: application.institute_id || null,
      action: "APPLICATION_UPDATED",
      relatedEntityType: "tbl_application",
      relatedEntityId: application._id,
      newValues: updates,
    }).catch(() => {});

    res.status(StatusCodes.OK).json({ msg: "Application updated", application: updatedApplication });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getApplicationStatusHistoryHandler = async (req, res) => {
  try {
    const result = await getApplicationStatusHistory(req.params.id, req.user, req.query || {});
    return res.status(StatusCodes.OK).json(result);
  } catch (error) {
    return res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message, msg: error.message });
  }
};

export const withdrawApplicationHandler = async (req, res) => {
  try {
    const result = await withdrawStudentApplication({
      applicationId: req.params.id,
      actor: req.user,
      reason: req.body?.reason ?? req.body?.student_reason ?? null,
      body: req.body || {},
    });
    return res.status(StatusCodes.OK).json(result);
  } catch (error) {
    return res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({
        code: error.code || undefined,
        error: error.message,
        msg: error.message,
      });
  }
};

export const shortlistApplicationHandler = async (req, res) => {
  try {
    const result = await shortlistApplication({
      applicationId: req.params.id,
      actor: req.user,
      reason: req.body?.reason ?? req.body?.company_reason ?? null,
      revalidateEligibility: req.body?.revalidateEligibility !== false,
      body: req.body || {},
    });
    return res.status(StatusCodes.OK).json(result);
  } catch (error) {
    return res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({
        code: error.code || undefined,
        error: error.message,
        msg: error.message,
      });
  }
};

export const bulkShortlistApplicationsHandler = async (req, res) => {
  try {
    const result = await bulkShortlistApplications({
      applicationIds: req.body?.applicationIds,
      actor: req.user,
      reason: req.body?.reason ?? null,
      revalidateEligibility: req.body?.revalidateEligibility !== false,
    });
    return res.status(StatusCodes.OK).json(result);
  } catch (error) {
    return res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({
        code: error.code || undefined,
        error: error.message,
        msg: error.message,
      });
  }
};

export const bulkUpdateApplicationStatusHandler = async (req, res) => {
  try {
    const result = await bulkUpdateApplicationStatus({
      applicationIds: req.body?.applicationIds,
      targetStatus: req.body?.status ?? req.body?.targetStatus,
      actor: req.user,
      reason: req.body?.reason ?? null,
      revalidateEligibility: req.body?.revalidateEligibility !== false,
      body: req.body || {},
    });
    return res.status(StatusCodes.OK).json(result);
  } catch (error) {
    return res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({
        code: error.code || undefined,
        error: error.message,
        msg: error.message,
      });
  }
};

export const deleteApplication = async (req, res) => {
  if (!req.user || !req.user.userId) {
    return res.status(StatusCodes.UNAUTHORIZED).json({ error: "Authentication required" });
  }

  return res.status(StatusCodes.METHOD_NOT_ALLOWED).json({
    error:
      "Physical application deletion is disabled to preserve status history, withdrawal metadata, resume snapshots, and audit trails. Use POST /api/application/:id/withdraw instead.",
    code: "PHYSICAL_DELETE_DISABLED",
  });
};

export const getStudentApplications = async (req, res) => {
  try {
    const applications = await tbl_application
      .find({ student_id: req.user.userId })
      .populate({
        path: "job_id",
        populate: {
          path: "job_company_id",
          model: "tbl_company",
        },
      })
      .sort("-createdAt");

    const jobIds = applications.map((app) => app.job_id?._id).filter(Boolean);
    const exams = await tbl_exam.find({ job_id: { $in: jobIds } });
    const examJobIds = new Set(exams.map((exam) => exam.job_id.toString()));

    const applicationsWithExamInfo = applications.map((app) => {
      const appObj = app.toObject();
      const jobActive = app.job_id && app.job_id.job_status !== "0";
      appObj.hasExam = jobActive ? examJobIds.has(app.job_id._id.toString()) : false;
      return appObj;
    });

    res.status(StatusCodes.OK).json({ applications: applicationsWithExamInfo });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getCompanyApplications = async (req, res) => {
  try {
    const ctx = await resolveCompanyRecruitmentActor(req.user, {
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
      mode: "read",
    });
    const jobs = await tbl_jobpost.find({ job_company_id: ctx.effectiveCompanyId }).select("_id");
    const jobIds = jobs.map((job) => job._id);

    const applications = await tbl_application
      .find({ job_id: { $in: jobIds } })
      .populate({
        path: "student_id",
        populate: [
          { path: "college_id", select: "college_name" },
          { path: "university_id", select: "university_name" },
          { path: "degree_id", select: "degree_name" },
          { path: "branch_id", select: "branch_name" },
        ]
      })
      .populate("job_id", "job_title job_position")
      .sort("-createdAt");

    // Hide/Sanitize student contact details for company privacy
    const sanitizedApplications = applications.map((app) => {
      const appObj = app.toObject();
      if (appObj.student_id) {
        appObj.student_id.student_email = "";
        appObj.student_id.student_contact = "";
      }
      return appObj;
    });

    res.status(StatusCodes.OK).json({ applications: sanitizedApplications });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getInstitutionApplications = async (req, res) => {
  try {
    const result = await listInstitutionApplications(req.user, req.query || {});
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message, msg: error.message });
  }
};

export const getInstitutionApplicationDetailHandler = async (req, res) => {
  try {
    const result = await getInstitutionApplicationDetail(req.params.id, req.user);
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message, msg: error.message });
  }
};

export const getApplicationResume = async (req, res) => {
  try {
    const { id } = req.params; // Application ID
    const user = req.user;
    if (!user) {
      return res.status(StatusCodes.UNAUTHORIZED).json({ error: "Authentication required" });
    }

    const application = await tbl_application.findById(id).populate("job_id");
    if (!application) {
      return res.status(StatusCodes.NOT_FOUND).json({ error: "Application not found" });
    }

    const student = await tbl_student.findById(application.student_id);
    if (!student) {
      return res.status(StatusCodes.NOT_FOUND).json({ error: "Student not found" });
    }

    // S6-02: Enforce strict RBAC on application resume access
    if (user.role === "Student") {
      if (String(application.student_id) !== String(user.userId)) {
        return res.status(StatusCodes.FORBIDDEN).json({
          error: "Access denied: cannot view another student's application resume",
        });
      }
    } else if (user.role === "Company" || user.role === "Recruiter") {
      const ctx = await resolveCompanyRecruitmentActor(user, {
        requiredPermission: RECRUITER_PERMISSIONS.VIEW_CANDIDATES,
        mode: "read",
      });
      const companyId = application.job_id?.job_company_id?.toString();
      if (!companyId || companyId !== ctx.effectiveCompanyId) {
        return res.status(StatusCodes.FORBIDDEN).json({
          error: "Access denied: application does not belong to your company",
        });
      }
    } else if (user.role === "College") {
      const stuInst = resolveCanonicalStudentInstituteId(student);
      if (!stuInst || String(stuInst) !== String(user.userId)) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
      }
    } else if (user.role === "TPO") {
      const tpo = await tbl_tpo.findById(user.userId);
      const tpoInst = resolveCanonicalTpoInstituteId(tpo);
      const stuInst = resolveCanonicalStudentInstituteId(student);
      if (!tpoInst || !stuInst || String(tpoInst) !== String(stuInst)) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
      }
      if (tpo.tpo_degree_id && student.degree_id && String(tpo.tpo_degree_id) !== String(student.degree_id)) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
      }
    } else if (user.role !== "Admin") {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
    }

    let compiledHtml = "";
    let compiledCss = "";

    const snap = application.submitted_resume_snapshot || null;
    if (snap?.source_type === "RESUME_VERSION" && snap.resume_version_id) {
      const rv = await ResumeVersion.findById(snap.resume_version_id).lean();
      compiledHtml = rv?.last_compiled_html || "";
      compiledCss = rv?.last_compiled_css || "";
    } else {
      const resume = await tbl_resume.findOne({ student_id: application.student_id });
      if (resume) {
        compiledHtml = resume.ai_compiled_html || "";
        compiledCss = resume.ai_compiled_css || "";
      }
    }

    if (!compiledHtml && !snap) {
      return res.status(StatusCodes.NOT_FOUND).json({ error: "No resume available for this application." });
    }

    if (compiledHtml) {
      if (student.student_email) {
        const escapedEmail = student.student_email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        compiledHtml = compiledHtml.replace(new RegExp(escapedEmail, "g"), "");
      }
      if (student.student_contact) {
        const escapedContact = student.student_contact.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        compiledHtml = compiledHtml.replace(new RegExp(escapedContact, "g"), "");
      }
    }

    res.status(StatusCodes.OK).json({
      resume_id: application.resume_id || snap?.resume_version_id || snap?.document_id || null,
      resume_source_type: application.resume_source_type || snap?.source_type || null,
      submitted_resume_snapshot: snap,
      compiledHtml,
      compiledCss,
    });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

