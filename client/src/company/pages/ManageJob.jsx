import React, { useEffect, useState } from "react";
import { Link, useOutletContext, useLocation, useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FiPlus, FiTrash2, FiCpu, FiFileText, FiEye, FiBriefcase,
  FiLayers, FiVideo, FiUsers, FiChevronRight, FiPlay, FiEdit,
  FiMapPin, FiCalendar, FiDollarSign, FiAward, FiClock
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "../../common/components/Loading";
import PageHeader from "../../common/components/PageHeader";
import CreateJobModal from "../components/CreateJobModal";
import CreateExamFromJDModal from "../components/CreateExamFromJDModal";
import JobLifecycleModal from "../components/JobLifecycleModal";
import {
  JOB_LIFECYCLE_STATUS,
  getAvailableJobActions,
  getEffectiveJobStatus,
  getJobStatusBadgeMeta,
} from "../../utils/jobLifecycle";

const ROUND_TYPE_LABELS = {
  mcq: "MCQ Exam", technical_interview: "Technical Interview",
  hr_interview: "HR Interview", coding_test: "Coding Test",
  group_discussion: "Group Discussion", aptitude_test: "Aptitude Test",
  video_interview: "Video Interview", assignment: "Assignment", custom: "Custom",
};

const ManageJob = () => {
  const { role } = useOutletContext();
  const location = useLocation();
  const _navigate = useNavigate();
  const [jobs, setJobs] = useState([]);
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingJobId, setEditingJobId] = useState(null);
  const [isExamFromJDModalOpen, setIsExamFromJDModalOpen] = useState(false);
  const [examJobId, setExamJobId] = useState(null);
  const [, setHasSubscription] = useState(false);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [jobTypeFilter, setJobTypeFilter] = useState("all");
  const [lifecycleCounts, setLifecycleCounts] = useState(null);
  const [lifecycleModalJob, setLifecycleModalJob] = useState(null);

  useEffect(() => {
    if (location.state?.openCreateModal) {
      setEditingJobId(null);
      setIsModalOpen(true);
      window.history.replaceState({}, document.title);
    }
  }, [location]);

  const fetchJobs = async (activeStatus = statusFilter, activeType = jobTypeFilter) => {
    try {
      let endpoint = "/jobs";
      if (["College", "University", "TPO", "Admin"].includes(role)) {
        endpoint = "/jobs/college";
      } else {
        const qs = new URLSearchParams();
        if (activeStatus && activeStatus !== "ALL") qs.set("status", activeStatus);
        if (activeType && activeType !== "all") qs.set("job_type", activeType);
        const qStr = qs.toString();
        if (qStr) endpoint = `/jobs?${qStr}`;
      }
      const { data } = await customFetch.get(endpoint);
      setJobs(data.jobs || []);
      setExams(data.exam || []);
      if (data.counts) {
        setLifecycleCounts(data.counts);
      }

      if (role === "Company") {
        const { data: subData } = await customFetch.get("/recruitment-subscription/check");
        setHasSubscription(subData.hasSubscription);
      }
    } catch {
      toast.error("Failed to load jobs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchJobs(statusFilter, jobTypeFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, statusFilter, jobTypeFilter]);

  const hasExam = (jobId) => exams.some((e) => e.job_id?.toString() === jobId?.toString());

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this job and all associated data?")) return;
    try {
      await customFetch.delete(`/jobs/${id}`);
      toast.success("Job deleted");
      fetchJobs();
    } catch {
      toast.error("Failed to delete job");
    }
  };

  const handleLifecycleAction = async (job, actionItem) => {
    if (actionItem.confirmMessage && !window.confirm(actionItem.confirmMessage)) {
      return;
    }
    let reason = "";
    if (actionItem.requiresReason) {
      const promptInput = window.prompt(`Enter reason to ${actionItem.label.toLowerCase()} this job:`);
      if (promptInput === null) return;
      reason = promptInput.trim();
      if (reason.length < 3) {
        toast.error("Please provide a valid reason (at least 3 characters)");
        return;
      }
    }
    try {
      const { data } = await customFetch.patch(`/jobs/${job._id}/lifecycle`, {
        action: actionItem.action,
        reason,
        expected_version: job.lifecycle_version,
      });
      toast.success(data.msg || `Job ${actionItem.label.toLowerCase()}d`);
      fetchJobs(statusFilter);
    } catch (error) {
      toast.error(error?.response?.data?.error || `Failed to ${actionItem.label.toLowerCase()} job`);
    }
  };

  const panelTitles = {
    Company: { title: "Jobs & Recruitment", subtitle: "Post openings, manage rounds, and run AI proctored exams." },
    College: { title: "Placement Openings", subtitle: "Review corporate vacancies and package details for your campus." },
    University: { title: "Campus Placements", subtitle: "View recruitment drives across affiliated colleges." },
    TPO: { title: "Active Openings", subtitle: "Track vacancies and guide students through applications." },
    Admin: { title: "All Jobs", subtitle: "System-wide job listings." },
  };
  const header = panelTitles[role] || { title: "Jobs", subtitle: `${jobs.length} jobs found` };

  if (loading) return <Loading />;

  return (
    <div>
      <PageHeader
        icon={FiBriefcase}
        title={header.title}
        subtitle={header.subtitle}
        badge={`${jobs.length} jobs`}
        action={
          role === "Company" ? (
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setEditingJobId(null);
                  setIsModalOpen(true);
                }}
                className="vibrant-btn text-white font-bold py-2.5 px-5 rounded-xl transition-all duration-200 hover:opacity-95 active:scale-95 flex items-center gap-2 text-sm shadow-md shadow-indigo-500/10 hover:shadow-lg hover:shadow-indigo-500/20"
              >
                <FiPlus className="w-4 h-4" /> Create Job
              </button>
            </div>
          ) : null
        }
      />

      {["Company", "Recruiter"].includes(role) && (
        <div className="space-y-2.5 mb-5">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { value: "all", label: "All Opportunities" },
              { value: "Full-Time", label: "Full-Time Jobs" },
              { value: "Internship", label: "Internships" },
              { value: "Part-Time", label: "Part-Time" },
              { value: "Contract", label: "Contract" },
            ].map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setJobTypeFilter(t.value)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  jobTypeFilter === t.value
                    ? "bg-indigo-50 text-[#3730a3] border-indigo-200"
                    : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[
              "ALL",
              JOB_LIFECYCLE_STATUS.DRAFT,
              JOB_LIFECYCLE_STATUS.REVIEW,
              JOB_LIFECYCLE_STATUS.APPROVED,
              JOB_LIFECYCLE_STATUS.PUBLISHED,
              JOB_LIFECYCLE_STATUS.PAUSED,
              JOB_LIFECYCLE_STATUS.HIRING_COMPLETED,
              JOB_LIFECYCLE_STATUS.CLOSED,
              JOB_LIFECYCLE_STATUS.EXPIRED,
              JOB_LIFECYCLE_STATUS.ARCHIVED,
            ].map((st) => {
              const active = statusFilter === st;
              const count = lifecycleCounts ? lifecycleCounts[st] : null;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                    active
                      ? "bg-[#3730a3] text-white border-[#3730a3] shadow-sm"
                      : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                  }`}
                >
                  {st === "ALL" ? "All Statuses" : getJobStatusBadgeMeta(st).label}
                  {count !== null && count !== undefined ? ` (${count})` : ""}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-5">
        {jobs.map((job) => {
          const effectiveStatus = getEffectiveJobStatus(job);
          const badgeMeta = getJobStatusBadgeMeta(effectiveStatus);
          const lifecycleActions = getAvailableJobActions(job, role);
          return (
          <div
            key={job._id}
            className="bg-white rounded-2xl border-l-4 border-l-[#3730a3] border-y border-r border-slate-200/80 p-6 hover:shadow-md transition-all duration-200 hover:-translate-y-0.5 shadow-sm"
          >
            <div className="flex flex-col gap-5">
              <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div className="flex-1 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-extrabold text-slate-800 tracking-tight">{job.job_title}</h3>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-[#3730a3] border border-indigo-100/50">
                      {job.job_type}
                    </span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-100/50">
                      {job.job_work_mode}
                    </span>
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeMeta.className}`}>
                      {badgeMeta.label}
                    </span>
                    {job.has_multiple_rounds && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-100/50">
                        <FiLayers className="w-3 h-3" /> {job.rounds?.length || 0} Rounds
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-y-1.5 gap-x-4 text-xs font-bold text-slate-500">
                    <span className="text-slate-700 font-extrabold text-sm flex items-center gap-1">
                      <FiBriefcase className="w-3.5 h-3.5 text-slate-400" /> {job.job_position}
                    </span>
                    {job.job_salary && (
                      <span className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100">
                        <FiDollarSign className="w-3.5 h-3.5 text-slate-400" /> Salary: <span className="text-slate-800">{job.job_salary}</span>
                      </span>
                    )}
                    {job.job_exp && (
                      <span className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100">
                        <FiAward className="w-3.5 h-3.5 text-slate-400" /> Exp: <span className="text-slate-800">{job.job_exp}</span>
                      </span>
                    )}
                    {job.job_noofposition && (
                      <span className="flex items-center gap-1 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100">
                        <FiUsers className="w-3.5 h-3.5 text-[#3730a3]" /> Openings: <span className="text-[#3730a3]">{job.job_noofposition}</span>
                      </span>
                    )}
                    {job.job_type === "Internship" && job.internship_duration && (
                      <span className="flex items-center gap-1 bg-indigo-50/70 px-2 py-1 rounded-lg border border-indigo-100 text-indigo-700">
                        Duration: {job.internship_duration}
                      </span>
                    )}
                    {job.job_type === "Internship" && job.stipend_amount !== null && job.stipend_amount !== undefined && (
                      <span className="flex items-center gap-1 bg-emerald-50/70 px-2 py-1 rounded-lg border border-emerald-100 text-emerald-700">
                        Stipend: {job.stipend_amount} {job.stipend_frequency || ""}
                      </span>
                    )}
                    {job.job_type === "Internship" && job.ppo_available && (
                      <span className="flex items-center gap-1 bg-amber-50 px-2 py-1 rounded-lg border border-amber-200 text-amber-800">
                        PPO Available
                      </span>
                    )}
                  </div>

                  {(job.job_location?.city || job.job_reg_end_date) && (
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1.5 font-semibold">
                      {job.job_location?.city && (
                        <span className="flex items-center gap-1 text-slate-600 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100">
                          <FiMapPin className="w-3.5 h-3.5 text-rose-500" /> {job.job_location.city}{job.job_location.state && `, ${job.job_location.state}`}
                        </span>
                      )}
                      {job.job_reg_end_date && (
                        <span className="flex items-center gap-1 text-slate-600 bg-slate-50 px-2 py-1 rounded-lg border border-slate-100">
                          <FiCalendar className="w-3.5 h-3.5 text-[#2563eb]" /> Apply by: {job.job_reg_end_date}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 w-full xl:w-auto xl:justify-end mt-3 xl:mt-0">
                  {role === "Company" && (
                    <>
                      {!hasExam(job._id) ? (
                        <button
                          onClick={() => {
                            setExamJobId(job._id);
                            setIsExamFromJDModalOpen(true);
                          }}
                          className="vibrant-btn text-white font-bold py-2 px-4 rounded-xl transition-all duration-200 hover:opacity-95 active:scale-95 text-sm flex items-center gap-1.5 shadow-sm shadow-indigo-500/10"
                        >
                          <FiCpu className="w-3.5 h-3.5" /> Generate Exam from JD
                        </button>
                      ) : (
                        <Link
                          to={`/dashboard/company/exam-result/${job._id}`}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-4 rounded-xl transition-all duration-200 text-sm flex items-center gap-1.5 shadow-sm shadow-emerald-500/10"
                        >
                          <FiEye className="w-3.5 h-3.5" /> View Results
                        </Link>
                      )}
                      {job.has_multiple_rounds && (
                        <Link
                          to={`/dashboard/company/round-management/${job._id}`}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-bold bg-purple-600 text-white hover:bg-purple-700 transition-all duration-200 shadow-sm shadow-purple-500/10"
                        >
                          <FiLayers className="w-3.5 h-3.5" /> Manage Rounds
                        </Link>
                      )}
                      {effectiveStatus !== JOB_LIFECYCLE_STATUS.ARCHIVED &&
                        effectiveStatus !== JOB_LIFECYCLE_STATUS.REVIEW && (
                        <button
                          onClick={() => {
                            setEditingJobId(job._id);
                            setIsModalOpen(true);
                          }}
                          className="bg-[#f0f2fa] hover:bg-[#e2e6f5] text-[#3730a3] border border-indigo-150/50 font-bold py-2 px-4 rounded-xl transition-all duration-200 text-sm flex items-center gap-1.5 shadow-sm"
                        >
                          <FiEdit className="w-3.5 h-3.5 text-[#3730a3]" /> Edit
                        </button>
                      )}
                      {lifecycleActions.map((act) => (
                        <button
                          key={act.action}
                          onClick={() => handleLifecycleAction(job, act)}
                          className={`font-bold py-2 px-3.5 rounded-xl transition-all duration-200 text-xs flex items-center gap-1.5 border shadow-sm ${
                            act.tone === "success"
                              ? "bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200"
                              : act.tone === "warning"
                              ? "bg-amber-50 hover:bg-amber-100 text-amber-700 border-amber-200"
                              : act.tone === "danger"
                              ? "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200"
                              : "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300"
                          }`}
                        >
                          <FiPlay className="w-3 h-3" /> {act.label}
                        </button>
                      ))}
                      <button
                        onClick={() => setLifecycleModalJob(job)}
                        className="bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 font-bold py-2 px-3 rounded-xl transition-all duration-200 text-xs flex items-center gap-1.5 shadow-sm"
                        title="Lifecycle & Audit History"
                      >
                        <FiClock className="w-3.5 h-3.5" /> History
                      </button>
                      {effectiveStatus === JOB_LIFECYCLE_STATUS.DRAFT && (
                        <button
                          onClick={() => handleDelete(job._id)}
                          className="bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 font-bold py-2 px-4 rounded-xl transition-all duration-200 text-sm flex items-center gap-1.5 shadow-sm"
                        >
                          <FiTrash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {/* Skills section & Description */}
              <div className="space-y-3.5">
                {effectiveStatus === JOB_LIFECYCLE_STATUS.DRAFT && job.change_request_reason && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
                    Review Feedback: {job.change_request_reason}
                  </div>
                )}
                {job.job_skills && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] tracking-wider font-extrabold text-slate-400 mr-1.5 uppercase">Required Skills:</span>
                    {job.job_skills.split(",").map((s) => s.trim()).filter(Boolean).map((skill, sIdx) => (
                      <span key={sIdx} className="bg-slate-50 text-slate-600 px-2.5 py-0.5 rounded-lg text-xs font-semibold border border-slate-200/60">
                        {skill}
                      </span>
                    ))}
                  </div>
                )}
                {job.job_desc && (
                  <div className="bg-[#f8f9ff]/60 p-4 rounded-xl border border-indigo-100/50 text-sm text-slate-600 whitespace-pre-line leading-relaxed">
                    <span className="font-bold text-slate-800 block mb-1">Job Description</span>
                    {job.job_desc}
                  </div>
                )}
                {job.job_company_id && (
                  <p className="text-xs font-semibold text-slate-400">Posted by: {job.job_company_id.company_name}</p>
                )}
              </div>

              {/* Round Pipeline Preview */}
              {job.has_multiple_rounds && job.rounds?.length > 0 && (
                <div className="border-t border-slate-100 pt-3.5">
                  <p className="text-[10px] tracking-wider font-extrabold text-slate-400 mb-2.5 uppercase">Recruitment Pipeline</p>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {job.rounds.map((round, idx) => (
                      <React.Fragment key={round._id || idx}>
                        <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border whitespace-nowrap ${
                          round.status === "completed"
                            ? "bg-emerald-50 text-emerald-700 border-emerald-150"
                            : round.status === "active"
                            ? "bg-blue-50 text-blue-700 border-blue-150"
                            : "bg-slate-50 text-slate-500 border-slate-150"
                        }`}>
                          {round.interview_mode === "video_conference" && <FiVideo className="w-3 h-3" />}
                          {round.round_name || ROUND_TYPE_LABELS[round.round_type]}
                        </div>
                        {idx < job.rounds.length - 1 && (
                          <FiChevronRight className="w-3 h-3 text-slate-300 flex-shrink-0" />
                        )}
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          );
        })}

        {jobs.length === 0 && (
          <div className="text-center py-20 text-gray-400">
            <FiBriefcase className="w-12 h-12 mx-auto mb-4" />
            <p className="text-lg">No jobs found</p>
          </div>
        )}
      </div>
      <CreateJobModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        jobId={editingJobId}
        onSuccess={fetchJobs}
      />
      <CreateExamFromJDModal
        isOpen={isExamFromJDModalOpen}
        onClose={() => setIsExamFromJDModalOpen(false)}
        jobId={examJobId}
        onSuccess={() => fetchJobs(statusFilter)}
      />
      <JobLifecycleModal
        isOpen={Boolean(lifecycleModalJob)}
        onClose={() => setLifecycleModalJob(null)}
        jobId={lifecycleModalJob?._id}
        jobTitle={lifecycleModalJob?.job_title}
      />
    </div>
  );
};

export default ManageJob;
