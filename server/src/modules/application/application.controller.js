import tbl_application from "./application.model.js";
import tbl_student from "../student/student.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_jobpost from "../job/job.model.js";
import tbl_payment from "../subscription/payment.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_resume from "../student/resume.model.js";
import { StatusCodes } from "http-status-codes";
import { NotFoundError } from "../../errors/customErrors.js";
import { RECRUITER_PERMISSIONS } from "../../utils/constants.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import {
  assertStudentInJobInstituteScope,
  resolveCanonicalStudentInstituteId,
  resolveCanonicalTpoInstituteId,
} from "../../utils/instituteScope.js";
import { checkApplicationEligibility, parseJobDeadline } from "../job/jobLifecycle.service.js";
import { resolveResumeForApplicationSubmission } from "../resumeVersions/jobResumeConfig.service.js";
import { evaluateJobApplicationEligibility } from "../eligibility/eligibilityRule.service.js";
import { sanitizeEligibilityResultForStudent } from "../eligibility/rejectionReason.service.js";

export const getAllApplications = async (req, res) => {
  try {
    const applications = await tbl_application
      .find({ job_id: req.params.id })
      .populate({
        path: "student_id",
        populate: [
          { path: "college_id", select: "college_name" },
          { path: "university_id", select: "university_name" },
          { path: "degree_id", select: "degree_name" },
          { path: "branch_id", select: "branch_name" },
        ]
      })
      .sort("-createdAt");

    let filteredApplications = applications;
    if (req.user && req.user.role === "TPO") {
      const tpo = await tbl_tpo.findById(req.user.userId);
      if (tpo && tpo.tpo_degree_id) {
        filteredApplications = applications.filter((app) => {
          return (
            app.student_id &&
            app.student_id.degree_id &&
            app.student_id.degree_id.toString() === tpo.tpo_degree_id.toString()
          );
        });
      }
    }

    res.status(StatusCodes.OK).json({ applications: filteredApplications });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const createApplication = async (req, res) => {
  try {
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

    // Check if the student has already applied to this job
    const existingApplication = await tbl_application.findOne({
      student_id: req.user.userId,
      job_id: req.params.id,
    });
    if (existingApplication) {
      return res.status(StatusCodes.BAD_REQUEST).json({ error: "You have already applied for this job" });
    }

    // S4-12: Authoritative server-side automatic eligibility check before submission
    const autoEligibility = await evaluateJobApplicationEligibility(job, req.user.userId);
    if (!autoEligibility.eligible) {
      const safeEvaluation = sanitizeEligibilityResultForStudent(autoEligibility);
      return res.status(StatusCodes.FORBIDDEN).json({
        code: "ELIGIBILITY_CRITERIA_NOT_MET",
        error: "You do not meet the eligibility criteria for this opportunity",
        rejection_reasons: safeEvaluation.rejection_reasons || [],
        evaluation: safeEvaluation,
      });
    }

    // Check if the student has an active paid subscription plan
    const now = new Date();
    const activePayment = await tbl_payment.findOne({
      user_id: req.user.userId,
      status: "Paid",
      expires_at: { $gt: now },
    });

    if (!activePayment) {
      return res.status(StatusCodes.FORBIDDEN).json({
        error: "payment_required",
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

    const application = await tbl_application.create({
      student_id: req.user.userId,
      job_id: req.params.id,
      submitted_resume_snapshot: resumeSnapshot,
      deadline_at_submission: parseJobDeadline(job),
    });
    res.status(StatusCodes.CREATED).json({ application });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message, msg: error.message });
  }
};

export const updateApplication = async (req, res) => {
  try {
    const { id } = req.params;
    const application = await tbl_application.findById(id).populate("job_id");
    if (!application) throw new NotFoundError(`No application with id: ${id}`);

    const user = req.user;
    if (!user) {
      return res.status(StatusCodes.UNAUTHORIZED).json({ error: "Authentication required" });
    }

    const updates = {};

    if (user.role === "Student") {
      // Validate application ownership: Student can only update their own application
      if (application.student_id.toString() !== user.userId) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot modify another student's application" });
      }
      // Restrict fields a student can modify (prevent mass assignment)
      if (req.body.student_decision !== undefined) {
        updates.student_decision = req.body.student_decision;
      }
      if (req.body.student_reason !== undefined) {
        updates.student_reason = req.body.student_reason;
      }
    } else if (user.role === "Company" || user.role === "Recruiter") {
      const ctx = await resolveCompanyRecruitmentActor(user, {
        requiredPermission: RECRUITER_PERMISSIONS.MANAGE_APPLICATIONS,
        mode: "write",
      });
      // Validate company ownership: Job must belong to the requesting company
      const companyId = application.job_id?.job_company_id?.toString() || application.job_id?.toString();
      if (companyId !== ctx.effectiveCompanyId) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot modify applications for jobs belonging to another company" });
      }
      // Restrict fields a company can modify
      if (req.body.application_status !== undefined) updates.application_status = req.body.application_status;
      if (req.body.application_current_status !== undefined) updates.application_current_status = req.body.application_current_status;
      if (req.body.company_reason !== undefined) updates.company_reason = req.body.company_reason;
      if (req.body.current_round !== undefined) updates.current_round = req.body.current_round;
      if (req.body.total_rounds !== undefined) updates.total_rounds = req.body.total_rounds;
      if (req.body.round_status !== undefined) updates.round_status = req.body.round_status;
      if (req.body.final_result !== undefined) updates.final_result = req.body.final_result;
    } else if (user.role === "Admin") {
      const allowedAdminFields = [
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
      allowedAdminFields.forEach((f) => {
        if (req.body[f] !== undefined) updates[f] = req.body[f];
      });
    } else if (user.role === "College" || user.role === "TPO") {
      // Validate institutional access
      const student = await tbl_student.findById(application.student_id);
      if (!student) {
        return res.status(StatusCodes.NOT_FOUND).json({ error: "Student associated with application not found" });
      }
      const studentInstituteId = resolveCanonicalStudentInstituteId(student);
      if (user.role === "College" && studentInstituteId !== String(user.userId)) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: student does not belong to your institute" });
      }
      if (user.role === "TPO") {
        const tpo = await tbl_tpo.findById(user.userId);
        const tpoInstituteId = resolveCanonicalTpoInstituteId(tpo);
        if (!tpo || !tpoInstituteId || studentInstituteId !== tpoInstituteId) {
          return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: student does not belong to your institution" });
        }
      }
      if (req.body.application_status !== undefined) updates.application_status = req.body.application_status;
    } else {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
    }

    if (Object.keys(updates).length === 0) {
      return res.status(StatusCodes.BAD_REQUEST).json({ error: "No authorized or valid fields provided to update" });
    }

    const updatedApplication = await tbl_application.findByIdAndUpdate(id, updates, { new: true });
    res.status(StatusCodes.OK).json({ msg: "Application updated", application: updatedApplication });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const deleteApplication = async (req, res) => {
  try {
    const { id } = req.params;
    const application = await tbl_application.findById(id);
    if (!application) throw new NotFoundError(`No application with id: ${id}`);

    const user = req.user;
    if (!user) {
      return res.status(StatusCodes.UNAUTHORIZED).json({ error: "Authentication required" });
    }

    // Only the student applicant or an Admin can delete an application
    if (user.role === "Student") {
      if (application.student_id.toString() !== user.userId) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot delete another student's application" });
      }
    } else if (user.role !== "Admin") {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: only applicant student or administrator can delete this application" });
    }

    const removedApplication = await tbl_application.findByIdAndDelete(id);
    res.status(StatusCodes.OK).json({ msg: "Application deleted", application: removedApplication });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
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
    let studentQuery = {};

    if (req.user.role === "College") {
      studentQuery = {
        $or: [{ institute_id: req.user.userId }, { college_id: req.user.userId }],
      };
    } else if (req.user.role === "TPO") {
      const tpo = await tbl_tpo.findById(req.user.userId);
      if (!tpo) {
        return res.status(StatusCodes.NOT_FOUND).json({ error: "TPO not found" });
      }
      const tpoInstId = resolveCanonicalTpoInstituteId(tpo);
      studentQuery = {
        $or: [{ institute_id: tpoInstId }, { college_id: tpoInstId }],
        degree_id: tpo.tpo_degree_id,
      };
    } else {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
    }

    const students = await tbl_student.find(studentQuery).select("_id");
    const studentIds = students.map((student) => student._id);

    const applications = await tbl_application
      .find({ student_id: { $in: studentIds } })
      .populate({
        path: "student_id",
        populate: [
          { path: "college_id", select: "college_name" },
          { path: "university_id", select: "university_name" },
          { path: "degree_id", select: "degree_name" },
          { path: "branch_id", select: "branch_name" },
        ]
      })
      .populate({
        path: "job_id",
        populate: {
          path: "job_company_id",
          model: "tbl_company",
        },
      })
      .sort("-createdAt");

    res.status(StatusCodes.OK).json({ applications });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getApplicationResume = async (req, res) => {
  try {
    const { id } = req.params; // Application ID
    const application = await tbl_application.findById(id);
    if (!application) {
      return res.status(StatusCodes.NOT_FOUND).json({ error: "Application not found" });
    }

    const student = await tbl_student.findById(application.student_id);
    if (!student) {
      return res.status(StatusCodes.NOT_FOUND).json({ error: "Student not found" });
    }

    const resume = await tbl_resume.findOne({ student_id: application.student_id });
    if (!resume) {
      return res.status(StatusCodes.NOT_FOUND).json({ error: "No CV generated or saved for this student yet." });
    }

    let compiledHtml = resume.ai_compiled_html || "";
    let compiledCss = resume.ai_compiled_css || "";

    if (compiledHtml) {
      // Replace the email and contact details in compiled HTML using escaped RegExp patterns to avoid syntax errors
      if (student.student_email) {
        const escapedEmail = student.student_email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        compiledHtml = compiledHtml.replace(new RegExp(escapedEmail, "g"), "");
      }
      if (student.student_contact) {
        const escapedContact = student.student_contact.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        compiledHtml = compiledHtml.replace(new RegExp(escapedContact, "g"), "");
      }
    }

    res.status(StatusCodes.OK).json({ compiledHtml, compiledCss });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

