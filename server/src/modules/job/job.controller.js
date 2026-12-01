import tbl_jobpost from "./job.model.js";
import tbl_application from "../application/application.model.js";
import tbl_student from "../student/student.model.js";
import tbl_tpo from "../tpo/tpo.model.js";
import tbl_exam from "../exam/exam.model.js";
import tbl_payment from "../subscription/payment.model.js";
import tbl_branch from "../branch/branch.model.js";
import tbl_college from "../college/college.model.js";
import tbl_company from "../company/company.model.js";
import tbl_degree from "../degree/degree.model.js";
import { StatusCodes } from "http-status-codes";
import { NotFoundError } from "../../errors/customErrors.js";
import {
  JOB_LIFECYCLE_ACTIONS,
  JOB_LIFECYCLE_STATUS,
  JOB_TYPE,
  RECRUITER_PERMISSIONS,
  STATUS,
  WORK_MODE,
} from "../../utils/constants.js";
import { resolveCompanyRecruitmentActor } from "../../utils/recruiterUtils.js";
import { resolveCanonicalStudentInstituteId } from "../../utils/instituteScope.js";
import { companyHiringHistoryService } from "../companyHiringHistory/companyHiringHistory.service.js";
import { recordAuditLog } from "../audit/audit.service.js";
import {
  assertCanEditJobInState,
  assertCanViewJob,
  assertJobDeletable,
  assignJobReviewer,
  computeJobDraftReadiness,
  expireDueJobs,
  getJobLifecycleCounts,
  getReviewDetail,
  getReviewQueue,
  hasMaterialApprovalFieldChanges,
  isJobAcceptingApplications,
  isJobPubliclyDiscoverable,
  parseJobDeadline,
  resolveEffectiveLifecycleStatus,
  sanitizeJobUpdatePayload,
  syncLegacyJobStatus,
  transitionJobStatus,
  updateJobDeadline,
  validateInternshipDatesAndDetails,
} from "./jobLifecycle.service.js";
import {
  buildActiveCompanyNameQuery,
  buildStudentJobSearchMongoFilter,
  scoreJobRelevance,
  validateAndParseJobSearchQuery,
} from "./jobSearch.service.js";

export const getAllJobs = async (req, res) => {
  try {
    const ctx = await resolveCompanyRecruitmentActor(req.user, {
      requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
      mode: "read",
    });

    const companyObjectId = ctx.effectiveCompanyId;
    const baseMatch = { job_company_id: companyObjectId };
    const query = { ...baseMatch };

    const { status, search, job_type, work_mode } = req.query || {};
    if (status && status !== "ALL") {
      query.$or = [
        { lifecycle_status: status },
        ...(status === JOB_LIFECYCLE_STATUS.PUBLISHED
          ? [{ lifecycle_status: { $exists: false }, job_status: STATUS.ACTIVE }]
          : []),
        ...(status === JOB_LIFECYCLE_STATUS.CLOSED
          ? [{ lifecycle_status: { $exists: false }, job_status: STATUS.DEACTIVE }]
          : []),
      ];
    }
    if (job_type && job_type !== "all") {
      query.job_type = job_type;
    }
    if (work_mode && work_mode !== "all") {
      query.job_work_mode = work_mode;
    }
    if (search && String(search).trim()) {
      const term = String(search).trim();
      const searchCond = {
        $or: [
          { job_title: { $regex: term, $options: "i" } },
          { job_position: { $regex: term, $options: "i" } },
          { job_skills: { $regex: term, $options: "i" } },
        ],
      };
      query.$and = query.$and ? [...query.$and, searchCond] : [searchCond];
    }

    const [jobs, counts] = await Promise.all([
      tbl_jobpost
        .find(query)
        .populate("job_company_id")
        .populate("job_college.job_university_id")
        .populate("job_college.job_college_id")
        .populate("job_college.job_degree_id")
        .populate("job_college.job_branch_id")
        .sort("-createdAt"),
      getJobLifecycleCounts({
        job_company_id: new tbl_jobpost.base.Types.ObjectId(companyObjectId),
      }),
    ]);

    const job_id = jobs.map((j) => j._id);
    const exam = await tbl_exam.find({ job_id: { $in: job_id } });

    res.status(StatusCodes.OK).json({ jobs, exam, counts });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getAllJobsClg = async (req, res) => {
  try {
    let query = {};
    let collegeId = null;

    if (req.user.role === "TPO") {
      const tpo = await tbl_tpo.findById(req.user.userId);
      if (tpo) {
        collegeId = tpo.tpo_college_id;
        if (tpo.tpo_degree_id) {
          query = {
            $or: [
              { institute_id: collegeId },
              {
                job_college: {
                  $elemMatch: {
                    job_college_id: collegeId,
                    job_degree_id: tpo.tpo_degree_id,
                  },
                },
              },
            ],
          };
        } else {
          query = {
            $or: [
              { institute_id: collegeId },
              { "job_college.job_college_id": collegeId },
            ],
          };
        }
      }
    } else if (req.user.role === "College") {
      // College sees all jobs targeted to their institute/college or approved
      query = {
        $or: [
          { institute_id: req.user.userId },
          { "job_college.job_college_id": req.user.userId },
          { approved_colleges: req.user.userId },
        ],
      };
    } else if (req.user.role === "University") {
      // University sees all jobs targeted to or approved by affiliated colleges
      const colleges = await tbl_college.find({ college_university_id: req.user.userId }).select("_id");
      const collegeIds = colleges.map((c) => c._id);
      query = {
        $or: [
          { institute_id: { $in: collegeIds } },
          { "job_college.job_college_id": { $in: collegeIds } },
          { approved_colleges: { $in: collegeIds } },
        ],
      };
    }

    const jobs = await tbl_jobpost
      .find({
        ...query,
        lifecycle_status: { $ne: JOB_LIFECYCLE_STATUS.DRAFT },
      })
      .populate("job_company_id")
      .sort("-createdAt");

    const job_ids = jobs.map((j) => j._id);
    const exam = await tbl_exam.find({ job_id: { $in: job_ids } });

    res.status(StatusCodes.OK).json({ jobs, exam, collegeId });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getJobs = async (req, res) => {
  try {
    const parsed = validateAndParseJobSearchQuery(req.query);
    const now = new Date();
    const companyQuery = buildActiveCompanyNameQuery(parsed.keyword);

    const [student, applications, matchingCompanies] = await Promise.all([
      tbl_student.findById(req.user.userId).select("college_id institute_id").lean(),
      tbl_application.find({ student_id: req.user.userId }).select("job_id").lean(),
      companyQuery ? tbl_company.find(companyQuery).select("_id").lean() : Promise.resolve([]),
    ]);

    const appliedJobIds = new Set(applications.map((a) => String(a.job_id)));
    const matchingCompanyIds = matchingCompanies.map((c) => c._id);
    const studentInstituteId = resolveCanonicalStudentInstituteId(student);
    const mongoFilter = buildStudentJobSearchMongoFilter(
      parsed,
      {
        studentCollegeId: student?.college_id || null,
        studentInstituteId,
        matchingCompanyIds,
      },
      now,
    );

    const skip = (parsed.page - 1) * parsed.limit;
    const [rawJobs, total] = await Promise.all([
      tbl_jobpost
        .find(mongoFilter)
        .populate("job_company_id")
        .populate("job_level")
        .sort(parsed.sortSpec)
        .skip(skip)
        .limit(parsed.limit),
      tbl_jobpost.countDocuments(mongoFilter),
    ]);

    let jobs = rawJobs.filter((job) => isJobPubliclyDiscoverable(job, now));
    if (parsed.sortKey === "relevance" && parsed.keyword) {
      jobs = [...jobs].sort(
        (a, b) => scoreJobRelevance(b, parsed.keyword) - scoreJobRelevance(a, parsed.keyword),
      );
    }

    const jobsWithAppliedStatus = jobs.map((job) => {
      const jobObj = job.toObject();
      jobObj.effective_lifecycle_status = resolveEffectiveLifecycleStatus(job);
      jobObj.is_accepting_applications = isJobAcceptingApplications(job, now);
      jobObj.isApplied = appliedJobIds.has(String(job._id));
      return jobObj;
    });

    const totalPages = Math.max(1, Math.ceil(total / parsed.limit));
    res.status(StatusCodes.OK).json({
      totalJobs: total,
      jobs: jobsWithAppliedStatus,
      items: jobsWithAppliedStatus,
      page: parsed.page,
      limit: parsed.limit,
      total,
      totalPages,
      hasNext: parsed.page < totalPages,
      hasPrevious: parsed.page > 1,
    });
  } catch (error) {
    res
      .status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR)
      .json({ error: error.message });
  }
};

export const createJob = async (req, res) => {
  try {
    const ctx = await resolveCompanyRecruitmentActor(req.user, {
      requiredPermission: RECRUITER_PERMISSIONS.CREATE_JOBS,
      mode: "write",
    });
    req.body.job_company_id = ctx.effectiveCompanyId || req.user.userId;
    req.body.created_by_user_id = req.user.userId;
    req.body.created_by_role = req.user.role;

    let jobcollegeData = [];
    if (req.body.approved_colleges && req.body.approved_colleges.length > 0 && req.body.target_degree) {
      const colleges = await tbl_college.find({ _id: { $in: req.body.approved_colleges } });
      const collegeMap = new Map(colleges.map((c) => [c._id.toString(), c]));

      const targetDegrees = Array.isArray(req.body.target_degree)
        ? req.body.target_degree
        : [req.body.target_degree];

      const degrees = await tbl_degree.find({
        degree_name: { $in: targetDegrees },
        college_id: { $in: req.body.approved_colleges },
      });

      const collegeDegreesMap = new Map();
      degrees.forEach((d) => {
        const cid = d.college_id.toString();
        if (!collegeDegreesMap.has(cid)) {
          collegeDegreesMap.set(cid, []);
        }
        collegeDegreesMap.get(cid).push(d);
      });

      jobcollegeData = [];
      req.body.approved_colleges.forEach((collegeId) => {
        const college = collegeMap.get(collegeId.toString());
        const matchingDegrees = collegeDegreesMap.get(collegeId.toString()) || [];

        if (matchingDegrees.length > 0) {
          matchingDegrees.forEach((degree) => {
            jobcollegeData.push({
              job_university_id: college?.college_university_id || null,
              job_college_id: collegeId,
              job_degree_id: degree._id,
            });
          });
        } else {
          jobcollegeData.push({
            job_university_id: college?.college_university_id || null,
            job_college_id: collegeId,
            job_degree_id: null,
          });
        }
      });
    } else if (req.body.jobEntries) {
      jobcollegeData = req.body.jobEntries.map((entry) => ({
        job_university_id: entry.job_university_id,
        job_college_id: entry.job_college_id,
        job_degree_id: entry.job_degree_id,
        job_branch_id: entry.job_branch_id,
      }));
    }

    const joblevelData = req.body.joblevel
      ? req.body.joblevel.map((level) => ({
        level_type: level.level_type,
        level_name: level.level_name,
      }))
      : [];

    // S3-06: Non-Admin cannot bypass DRAFT -> REVIEW -> APPROVED -> PUBLISHED on creation
    if (
      req.body?.lifecycle_status === JOB_LIFECYCLE_STATUS.PUBLISHED &&
      req.user.role !== "Admin"
    ) {
      return res.status(StatusCodes.CONFLICT).json({
        error: "Direct publication on creation is not allowed; create as DRAFT and submit for review",
      });
    }

    const requestedStatus =
      req.user.role === "Admin" && req.body?.lifecycle_status === JOB_LIFECYCLE_STATUS.PUBLISHED
        ? JOB_LIFECYCLE_STATUS.PUBLISHED
        : JOB_LIFECYCLE_STATUS.DRAFT;

    const derivedInstituteId =
      req.body.institute_id ||
      (Array.isArray(jobcollegeData) && jobcollegeData.length === 1
        ? jobcollegeData[0]?.job_college_id || null
        : null);

    const parsedDeadline = parseJobDeadline(req.body);
    const now = new Date();

    const safeCreatePayload = sanitizeJobUpdatePayload(req.body);
    if (requestedStatus === JOB_LIFECYCLE_STATUS.DRAFT && !safeCreatePayload.job_work_mode) {
      safeCreatePayload.job_work_mode = WORK_MODE.PHYSICAL;
    }
    if (safeCreatePayload.job_type === JOB_TYPE.INTERNSHIP) {
      validateInternshipDatesAndDetails(
        { ...safeCreatePayload, application_deadline: parsedDeadline },
        { strictPublish: requestedStatus === JOB_LIFECYCLE_STATUS.PUBLISHED },
      );
    }
    const job = await tbl_jobpost.create({
      ...safeCreatePayload,
      job_company_id: req.body.job_company_id,
      created_by_user_id: req.user.userId,
      created_by_role: req.user.role,
      institute_id: derivedInstituteId,
      application_deadline: parsedDeadline,
      lifecycle_status: requestedStatus,
      job_status: syncLegacyJobStatus(requestedStatus),
      lifecycle_version: 1,
      published_at: requestedStatus === JOB_LIFECYCLE_STATUS.PUBLISHED ? now : null,
      published_by: requestedStatus === JOB_LIFECYCLE_STATUS.PUBLISHED ? req.user.userId : null,
      lifecycle_history: [
        {
          from_status: "",
          to_status: requestedStatus,
          action: requestedStatus === JOB_LIFECYCLE_STATUS.DRAFT ? "CREATE_DRAFT" : "CREATE_AND_PUBLISH",
          actor_id: req.user.userId,
          actor_role: req.user.role,
          reason: "",
          changed_at: now,
        },
      ],
      job_college: jobcollegeData,
      job_level: joblevelData,
    });

    await recordAuditLog({
      actorId: req.user.userId,
      actorRole: req.user.role,
      targetModel: "Job",
      targetId: job._id,
      companyId: job.job_company_id || null,
      instituteId: job.institute_id || null,
      action: "JOB_CREATED",
      relatedEntityType: "Job",
      relatedEntityId: job._id,
      eventTimestamp: now,
      newValues: { lifecycle_status: requestedStatus, job_title: job.job_title },
    });

    res.status(StatusCodes.CREATED).json({ job });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getJob = async (req, res) => {
  try {
    const { id } = req.params;
    const job = await tbl_jobpost
      .findById(id)
      .populate("job_company_id")
      .populate("job_college.job_university_id")
      .populate("job_college.job_college_id")
      .populate("job_college.job_degree_id")
      .populate("job_college.job_branch_id");

    if (!job) throw new NotFoundError(`No job with id: ${id}`);

    let viewerActor = req.user;
    if (req.user && req.user.role === "Student") {
      const student = await tbl_student.findById(req.user.userId).select("institute_id college_id").lean();
      viewerActor = {
        ...req.user,
        institute_id: resolveCanonicalStudentInstituteId(student),
      };
    }

    await assertCanViewJob(job, viewerActor);

    const jobObj = job.toObject();
    jobObj.effective_lifecycle_status = resolveEffectiveLifecycleStatus(job);
    jobObj.is_accepting_applications = isJobAcceptingApplications(job, new Date());

    // Check if current student has applied for this job
    if (req.user && req.user.role === "Student") {
      const alreadyApplied = await tbl_application.findOne({
        student_id: req.user.userId,
        job_id: id,
      });
      jobObj.isApplied = !!alreadyApplied;
    } else {
      jobObj.isApplied = false;
    }
    
    res.status(StatusCodes.OK).json({ job: jobObj });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const updateJob = async (req, res) => {
  try {
    const { id } = req.params;
    const existingJob = await tbl_jobpost.findById(id);
    if (!existingJob) throw new NotFoundError(`No job with id: ${id}`);

    // Verify ownership: must be the posting company (with EDIT_JOBS permission) or Admin
    if (req.user.role !== "Admin") {
      const ctx = await resolveCompanyRecruitmentActor(req.user, {
        requiredPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
        mode: "write",
      });
      if (existingJob.job_company_id?.toString() !== ctx.effectiveCompanyId) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot update job posted by another company" });
      }
    }
    
    if (req.body.approved_colleges && req.body.approved_colleges.length > 0 && req.body.target_degree) {
      const colleges = await tbl_college.find({ _id: { $in: req.body.approved_colleges } });
      const collegeMap = new Map(colleges.map((c) => [c._id.toString(), c]));

      const targetDegrees = Array.isArray(req.body.target_degree)
        ? req.body.target_degree
        : [req.body.target_degree];

      const degrees = await tbl_degree.find({
        degree_name: { $in: targetDegrees },
        college_id: { $in: req.body.approved_colleges },
      });

      const collegeDegreesMap = new Map();
      degrees.forEach((d) => {
        const cid = d.college_id.toString();
        if (!collegeDegreesMap.has(cid)) {
          collegeDegreesMap.set(cid, []);
        }
        collegeDegreesMap.get(cid).push(d);
      });

      const jobcollegeData = [];
      req.body.approved_colleges.forEach((collegeId) => {
        const college = collegeMap.get(collegeId.toString());
        const matchingDegrees = collegeDegreesMap.get(collegeId.toString()) || [];

        if (matchingDegrees.length > 0) {
          matchingDegrees.forEach((degree) => {
            jobcollegeData.push({
              job_university_id: college?.college_university_id || null,
              job_college_id: collegeId,
              job_degree_id: degree._id,
            });
          });
        } else {
          jobcollegeData.push({
            job_university_id: college?.college_university_id || null,
            job_college_id: collegeId,
            job_degree_id: null,
          });
        }
      });
      req.body.job_college = jobcollegeData;
    } else if (req.body.jobEntries) {
      req.body.job_college = req.body.jobEntries.map((entry) => ({
        job_university_id: entry.job_university_id,
        job_college_id: entry.job_college_id,
        job_degree_id: entry.job_degree_id,
        job_branch_id: entry.job_branch_id,
      }));
    }

    const requestedLegacyStatus = req.body?.job_status;
    const safeUpdate = sanitizeJobUpdatePayload(req.body);
    delete safeUpdate.job_status;

    const hasFieldChanges = Object.keys(safeUpdate).length > 0;
    if (hasFieldChanges) {
      assertCanEditJobInState(existingJob, req.user, safeUpdate);
    }

    let updatedJob = existingJob;
    if (hasFieldChanges) {
      if (safeUpdate.application_deadline || safeUpdate.job_reg_end_date) {
        const parsed = parseJobDeadline(safeUpdate);
        if (parsed) safeUpdate.application_deadline = parsed;
      }
      const mergedForValidation = { ...existingJob.toObject(), ...safeUpdate };
      if (mergedForValidation.job_type === JOB_TYPE.INTERNSHIP) {
        validateInternshipDatesAndDetails(mergedForValidation, {
          strictPublish:
            resolveEffectiveLifecycleStatus(existingJob) === JOB_LIFECYCLE_STATUS.PUBLISHED,
        });
      }
      safeUpdate.updated_by = req.user.userId;
      updatedJob = await tbl_jobpost.findByIdAndUpdate(
        id,
        { $set: safeUpdate },
        { new: true },
      );
      if (!updatedJob) throw new NotFoundError(`No job with id: ${id}`);

      await recordAuditLog({
        actorId: req.user.userId,
        actorRole: req.user.role,
        targetModel: "Job",
        targetId: updatedJob._id,
        companyId: updatedJob.job_company_id || null,
        instituteId: updatedJob.institute_id || null,
        action: "JOB_UPDATED",
        relatedEntityType: "Job",
        relatedEntityId: updatedJob._id,
        changedFields: Object.keys(safeUpdate),
      });

      // S3-10: Material edit on APPROVED job invalidates active approval (requires re-review)
      if (
        resolveEffectiveLifecycleStatus(existingJob) === JOB_LIFECYCLE_STATUS.APPROVED &&
        hasMaterialApprovalFieldChanges(existingJob, safeUpdate)
      ) {
        const invalidationResult = await transitionJobStatus(
          id,
          JOB_LIFECYCLE_STATUS.DRAFT,
          req.user,
          {
            reason: "Approval invalidated due to material field edit",
            extra: { invalidated_fields: Object.keys(safeUpdate) },
          },
        );
        updatedJob = invalidationResult.job;
      }
    }

    // Route legacy job_status toggle through centralized lifecycle state machine
    if (
      requestedLegacyStatus !== undefined &&
      requestedLegacyStatus !== existingJob.job_status
    ) {
      const currentLifecycle = resolveEffectiveLifecycleStatus(updatedJob);
      const targetAction =
        requestedLegacyStatus === STATUS.ACTIVE
          ? currentLifecycle === JOB_LIFECYCLE_STATUS.PAUSED
            ? JOB_LIFECYCLE_ACTIONS.RESUME
            : JOB_LIFECYCLE_ACTIONS.PUBLISH
          : JOB_LIFECYCLE_ACTIONS.PAUSE;

      const transitionResult = await transitionJobStatus(id, null, req.user, {
        action: targetAction,
        reason: req.body?.reason || "Updated via job status toggle",
      });
      updatedJob = transitionResult.job;
    }

    res.status(StatusCodes.OK).json({ msg: "Job modified", job: updatedJob });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const deleteJob = async (req, res) => {
  try {
    const { id } = req.params;
    const existingJob = await tbl_jobpost.findById(id);
    if (!existingJob) throw new NotFoundError(`No job with id: ${id}`);

    // Verify ownership: must be the posting company (with EDIT_JOBS permission) or Admin
    if (req.user.role !== "Admin") {
      const ctx = await resolveCompanyRecruitmentActor(req.user, {
        requiredPermission: RECRUITER_PERMISSIONS.EDIT_JOBS,
        mode: "write",
      });
      if (existingJob.job_company_id?.toString() !== ctx.effectiveCompanyId) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied: cannot delete job posted by another company" });
      }
    }

    await assertJobDeletable(existingJob);

    const removedJob = await tbl_jobpost.findByIdAndDelete(id);
    if (!removedJob) throw new NotFoundError(`No job with id: ${id}`);

    await tbl_application.deleteMany({ job_id: id });
    await tbl_exam.deleteMany({ job_id: id });

    res.status(StatusCodes.OK).json({ msg: "Job deleted", job: removedJob });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const approveJobForCollege = async (req, res) => {
  try {
    const { id } = req.params;
    const { approved } = req.body;

    const tpo = await tbl_tpo.findById(req.user.userId);
    if (!tpo) {
      return res.status(StatusCodes.UNAUTHORIZED).json({ msg: "Only TPOs can approve jobs" });
    }

    const collegeId = tpo.tpo_college_id;
    const job = await tbl_jobpost.findById(id);
    if (!job) {
      throw new NotFoundError(`No job with id: ${id}`);
    }

    const effectiveStatus = resolveEffectiveLifecycleStatus(job);
    if (effectiveStatus !== JOB_LIFECYCLE_STATUS.PUBLISHED && effectiveStatus !== JOB_LIFECYCLE_STATUS.APPROVED) {
      return res.status(StatusCodes.BAD_REQUEST).json({ error: "Cannot approve a non-active/non-approved job" });
    }

    if (approved) {
      if (!job.approved_colleges.includes(collegeId)) {
        job.approved_colleges.push(collegeId);
      }
    } else {
      job.approved_colleges = job.approved_colleges.filter(
        (cid) => cid.toString() !== collegeId.toString()
      );
    }

    await job.save();
    res.status(StatusCodes.OK).json({ msg: approved ? "Job approved for college" : "Job approval removed", job });
  } catch (error) {
    res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

// ---------------------------------------------------------------------------
// S3-01 Job Lifecycle Endpoints
// ---------------------------------------------------------------------------

export const transitionJobLifecycle = async (req, res) => {
  try {
    const { id } = req.params;
    const { action, target_status, reason, reason_code, comment, internal_notes, expected_version, extra } =
      req.body || {};
    const result = await transitionJobStatus(id, target_status || null, req.user, {
      action,
      reason,
      reason_code,
      comment,
      internal_notes,
      expected_version,
      extra,
    });
    res.status(StatusCodes.OK).json({
      msg: result.idempotent
        ? `Job already in ${result.newStatus} state`
        : `Job transitioned from ${result.previousStatus} to ${result.newStatus}`,
      idempotent: result.idempotent,
      previousStatus: result.previousStatus,
      newStatus: result.newStatus,
      job: result.job,
    });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const createLifecycleActionHandler = (fixedAction) => async (req, res) => {
  try {
    const { id } = req.params;
    const { reason, reason_code, comment, internal_notes, expected_version, extra } = req.body || {};
    const result = await transitionJobStatus(id, null, req.user, {
      action: fixedAction,
      reason,
      reason_code,
      comment,
      internal_notes,
      expected_version,
      extra,
    });
    res.status(StatusCodes.OK).json({
      msg: result.idempotent
        ? `Job already in ${result.newStatus} state`
        : `Job transitioned from ${result.previousStatus} to ${result.newStatus}`,
      idempotent: result.idempotent,
      previousStatus: result.previousStatus,
      newStatus: result.newStatus,
      job: result.job,
    });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getJobLifecycleHistory = async (req, res) => {
  try {
    const { id } = req.params;
    const job = await tbl_jobpost
      .findById(id)
      .select("job_title job_company_id lifecycle_status lifecycle_version status_reason closure_reason application_deadline published_at paused_at closed_at expired_at cancelled_at archived_at lifecycle_history");
    if (!job) throw new NotFoundError(`No job with id: ${id}`);

    if (req.user.role === "Company" || req.user.role === "Recruiter") {
      const ctx = await resolveCompanyRecruitmentActor(req.user, {
        requestedCompanyId: job.job_company_id ? String(job.job_company_id) : null,
        requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
        mode: "read",
      });
      if (String(job.job_company_id) !== String(ctx.effectiveCompanyId)) {
        return res.status(StatusCodes.FORBIDDEN).json({ error: "Access denied" });
      }
    }

    res.status(StatusCodes.OK).json({
      jobId: job._id,
      lifecycle_status: resolveEffectiveLifecycleStatus(job),
      lifecycle_version: job.lifecycle_version || 1,
      status_reason: job.status_reason || "",
      closure_reason: job.closure_reason || "",
      application_deadline: job.application_deadline || null,
      history: [...(job.lifecycle_history || [])].sort(
        (a, b) => new Date(b.changed_at) - new Date(a.changed_at),
      ),
    });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getJobCounts = async (req, res) => {
  try {
    let baseMatch = {};
    if (req.user.role === "Company" || req.user.role === "Recruiter") {
      const ctx = await resolveCompanyRecruitmentActor(req.user, {
        requiredPermission: RECRUITER_PERMISSIONS.VIEW_COMPANY_RECRUITMENT,
        mode: "read",
      });
      baseMatch = { job_company_id: new tbl_jobpost.base.Types.ObjectId(ctx.effectiveCompanyId) };
    }
    const counts = await getJobLifecycleCounts(baseMatch);
    res.status(StatusCodes.OK).json({ counts });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getJobDraftReadiness = async (req, res) => {
  try {
    const { id } = req.params;
    const job = await tbl_jobpost.findById(id).lean();
    if (!job) throw new NotFoundError(`No job with id: ${id}`);
    await assertCanViewJob(job, req.user);
    const readiness = computeJobDraftReadiness(job);
    res.status(StatusCodes.OK).json({
      jobId: job._id,
      lifecycle_status: resolveEffectiveLifecycleStatus(job),
      ...readiness,
    });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const expireDueJobsHandler = async (req, res) => {
  try {
    if (req.user.role !== "Admin") {
      return res.status(StatusCodes.FORBIDDEN).json({ error: "Only Admin can trigger global job expiration" });
    }
    const result = await expireDueJobs({ now: new Date() });
    res.status(StatusCodes.OK).json(result);
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

// S3-04: Review Queue, Detail & Assignment Handlers
export const getReviewQueueHandler = async (req, res) => {
  try {
    const jobs = await getReviewQueue(req.user, req.query || {});
    res.status(StatusCodes.OK).json({ jobs, total: jobs.length });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const getReviewDetailHandler = async (req, res) => {
  try {
    const review = await getReviewDetail(req.params.id, req.user);
    res.status(StatusCodes.OK).json({ review });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const assignReviewerHandler = async (req, res) => {
  try {
    const job = await assignJobReviewer(req.params.id, req.body || {}, req.user);
    res.status(StatusCodes.OK).json({ msg: "Reviewer assigned", job });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};

export const updateJobDeadlineHandler = async (req, res) => {
  try {
    const { application_deadline, expected_version } = req.body || {};
    const job = await updateJobDeadline(req.params.id, application_deadline, req.user, {
      expected_version,
    });
    res.status(StatusCodes.OK).json({ msg: "Application deadline updated", job });
  } catch (error) {
    res.status(error.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({ error: error.message });
  }
};
