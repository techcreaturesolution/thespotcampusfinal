import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiBriefcase, FiMapPin, FiClock, FiFileText, FiSearch, FiX } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import PageHeader from "../../common/components/PageHeader";
import JobResumeConfigModal from "../components/JobResumeConfigModal";
import {
  JOB_SORT_OPTIONS,
  JOB_TYPE_FILTER_OPTIONS,
  WORK_MODE_FILTER_OPTIONS,
  buildJobSearchQueryParams,
  parseJobSearchParamsFromUrl,
} from "../../utils/jobSearch";

const OpeningList = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFilters = parseJobSearchParamsFromUrl(searchParams);

  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialFilters.search);
  const [jobType, setJobType] = useState(initialFilters.job_type);
  const [workMode, setWorkMode] = useState(initialFilters.work_mode);
  const [locationFilter, setLocationFilter] = useState(initialFilters.location);
  const [skillsFilter, setSkillsFilter] = useState(initialFilters.skills);
  const [sort, setSort] = useState(initialFilters.sort);
  const [page, setPage] = useState(initialFilters.page);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1, hasNext: false, hasPrevious: false });
  const [resumeConfigJob, setResumeConfigJob] = useState(null);
  const abortRef = useRef(null);

  const fetchJobs = async (overridePage = page) => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const params = buildJobSearchQueryParams({
      search,
      job_type: jobType,
      work_mode: workMode,
      location: locationFilter,
      skills: skillsFilter,
      sort,
      page: overridePage,
    });
    setSearchParams(params, { replace: true });

    try {
      const { data } = await customFetch.get(`/jobs/student?${params.toString()}`, {
        signal: controller.signal,
      });
      setJobs(data.jobs || data.items || []);
      setPagination({
        total: data.total ?? data.totalJobs ?? (data.jobs || []).length,
        totalPages: data.totalPages || 1,
        hasNext: Boolean(data.hasNext),
        hasPrevious: Boolean(data.hasPrevious),
      });
    } catch (err) {
      if (err?.name !== "CanceledError" && err?.code !== "ERR_CANCELED") {
        setJobs([]);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchJobs(page);
    }, 300);
    return () => {
      clearTimeout(timer);
      if (abortRef.current) abortRef.current.abort();
    };
  }, [search, jobType, workMode, locationFilter, skillsFilter, sort, page]);

  const handleClearFilters = () => {
    setSearch("");
    setJobType("all");
    setWorkMode("all");
    setLocationFilter("");
    setSkillsFilter("");
    setSort("newest");
    setPage(1);
  };

  const handleApply = async (jobId) => {
    try {
      await customFetch.post(`/application/${jobId}`);
      toast.success("Applied successfully!");
      fetchJobs();
    } catch (error) {
      if (error?.response?.data?.error === "payment_required") {
        toast.warning(error?.response?.data?.msg || "An active subscription plan is required to apply. Redirecting to plans...");
        navigate("/dashboard/student/plans");
      } else if (error?.response?.data?.error === "cv_required") {
        toast.warning(error?.response?.data?.msg || "Please generate and compile your CV first. Redirecting to CV builder...");
        navigate("/dashboard/student/ai-cv-builder");
      } else if (error?.response?.data?.code === "APPLICATION_DEADLINE_PASSED") {
        toast.error(error?.response?.data?.msg || "Applications for this opportunity are now closed.");
        fetchJobs();
      } else if (error?.response?.data?.code === "ELIGIBILITY_CRITERIA_NOT_MET") {
        const reasons = Array.isArray(error?.response?.data?.rejection_reasons)
          ? error.response.data.rejection_reasons.map((r) => r.message).filter(Boolean)
          : [];
        toast.error(
          reasons.length > 0
            ? `Not eligible: ${reasons.join(" • ")}`
            : error?.response?.data?.error || "You do not meet the eligibility criteria for this opportunity",
        );
      } else {
        toast.error(error?.response?.data?.msg || error?.response?.data?.error || "Failed to apply");
      }
    }
  };

  if (loading) return <div className="flex justify-center py-20"><div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600" /></div>;

  return (
    <div className="max-w-7xl mx-auto px-1 sm:px-4 py-3">
      <PageHeader
        icon={FiBriefcase}
        title="Job & Internship Openings"
        subtitle="Explore approved & published opportunities"
        badge={`${pagination.total} openings`}
        action={
          <div className="relative w-full sm:w-72">
            <FiSearch className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search title, company, skills, city..."
              className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl focus:ring-2 focus:ring-[#3730a3]/30 focus:border-[#3730a3] outline-none transition-all duration-200 text-xs font-bold text-slate-700 bg-white placeholder-slate-400 shadow-xs"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200/80 p-3.5 mb-5 shadow-xs flex flex-wrap items-center gap-2.5">
        <select
          value={jobType}
          onChange={(e) => {
            setJobType(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50 focus:outline-none focus:border-[#3730a3]"
        >
          {JOB_TYPE_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>

        <select
          value={workMode}
          onChange={(e) => {
            setWorkMode(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50 focus:outline-none focus:border-[#3730a3]"
        >
          {WORK_MODE_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>

        <input
          type="text"
          placeholder="Location (e.g. Ahmedabad)"
          value={locationFilter}
          onChange={(e) => {
            setLocationFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50 focus:outline-none focus:border-[#3730a3] w-44"
        />

        <input
          type="text"
          placeholder="Skills (e.g. React,Node)"
          value={skillsFilter}
          onChange={(e) => {
            setSkillsFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50 focus:outline-none focus:border-[#3730a3] w-44"
        />

        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 bg-slate-50 focus:outline-none focus:border-[#3730a3] ml-auto"
        >
          {JOB_SORT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>

        {(search || jobType !== "all" || workMode !== "all" || locationFilter || skillsFilter || sort !== "newest") && (
          <button
            type="button"
            onClick={handleClearFilters}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition"
          >
            <FiX className="w-3.5 h-3.5" /> Clear
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {jobs.map((job) => (
          <div key={job._id} className="bg-white rounded-2xl border border-slate-200/80 p-5 hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between border-t-4 border-t-[#3730a3] shadow-xs">
            <div>
              <div className="flex items-start justify-between gap-4 mb-3">
                <div className="text-left">
                  <h3 className="text-sm font-extrabold text-slate-800 leading-snug">{job.job_title}</h3>
                  <p className="text-[11px] font-bold text-slate-400 mt-0.5 uppercase tracking-wide flex items-center gap-1">
                    <FiBriefcase className="w-3.5 h-3.5" />
                    {job.job_company_id?.company_name}
                  </p>
                </div>
                <span className="inline-flex px-2 py-0.5 rounded-md text-[9px] font-extrabold bg-blue-50 text-blue-700 border border-blue-100/50 uppercase tracking-wide shrink-0">{job.job_type}</span>
              </div>

              <p className="text-xs font-bold text-slate-500 mb-2.5 text-left flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span className="text-slate-700 font-extrabold">{job.job_position}</span>
                {job.job_salary && <><span>•</span> <span>Salary: {job.job_salary}</span></>}
                {job.job_noofposition && <><span>•</span> <span>Positions: {job.job_noofposition}</span></>}
              </p>

              {job.job_skills && (
                <div className="flex flex-wrap gap-1 mt-1 mb-3">
                  {job.job_skills.split(",").map((skill, index) => (
                    <span key={index} className="inline-flex px-2 py-0.5 rounded-md text-[9px] font-extrabold bg-slate-100 text-slate-600 border border-slate-200/30 uppercase tracking-wide">
                      {skill.trim()}
                    </span>
                  ))}
                </div>
              )}

              {job.job_desc && (
                <div className="mb-4 bg-slate-50/50 p-3 rounded-xl border border-slate-100 text-[11px] text-slate-550 whitespace-pre-line leading-relaxed text-left max-h-24 overflow-y-auto">
                  <span className="font-extrabold text-slate-700 block mb-1 uppercase text-[9px] tracking-wider">Description:</span>
                  {job.job_desc}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10px] text-slate-450 font-bold mb-4 border-t border-slate-100 pt-3">
                <span className="flex items-center gap-1"><FiMapPin className="text-slate-400" />{job.job_work_mode}</span>
                <span className="flex items-center gap-1"><FiClock className="text-slate-400" />{job.job_exp || "Fresher"}</span>
                {job.job_location?.city && (
                  <span>📍 {job.job_location.city}{job.job_location.state && `, ${job.job_location.state}`}</span>
                )}
                {(job.application_deadline || job.job_reg_end_date) && (
                  <span className="text-amber-700 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-100/40 ml-auto">
                    📅 Apply by:{" "}
                    {job.application_deadline
                      ? new Date(job.application_deadline).toLocaleString()
                      : job.job_reg_end_date}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setResumeConfigJob(job)}
                className="bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 px-3.5 rounded-xl transition-all duration-200 text-xs flex items-center gap-1.5 border border-slate-200 shrink-0"
                title="Configure resume for this opportunity"
              >
                <FiFileText className="w-3.5 h-3.5" />
                Resume
              </button>
              {job.isApplied ? (
                <button 
                  disabled 
                  className="bg-slate-100 text-slate-400 font-bold py-2.5 px-5 rounded-xl cursor-not-allowed w-full text-xs flex items-center justify-center gap-2 border border-slate-250/50 shadow-inner uppercase tracking-wider"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  Applied
                </button>
              ) : (
                <button 
                  onClick={() => handleApply(job._id)} 
                  className="bg-[#3730a3] hover:bg-[#2e288a] text-white font-bold py-2.5 px-5 rounded-xl transition-all duration-200 shadow-sm hover:shadow-md w-full text-xs uppercase tracking-wider active:scale-95"
                >
                  Apply Now
                </button>
              )}
            </div>
          </div>
        ))}
        {jobs.length === 0 && (
          <div className="col-span-2 text-center py-24 bg-white rounded-2xl border border-slate-200 border-dashed">
            <FiBriefcase className="w-12 h-12 text-slate-350 mx-auto mb-3" />
            <p className="text-slate-500 text-sm font-semibold">No openings available at the moment</p>
          </div>
        )}
      </div>

      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between mt-6 bg-white px-4 py-3 rounded-2xl border border-slate-200/80 shadow-xs text-xs font-bold text-slate-600">
          <span>
            Page {page} of {pagination.totalPages} ({pagination.total} total)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!pagination.hasPrevious}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={!pagination.hasNext}
              onClick={() => setPage((p) => p + 1)}
              className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}

      <JobResumeConfigModal
        isOpen={Boolean(resumeConfigJob)}
        onClose={() => setResumeConfigJob(null)}
        job={resumeConfigJob}
      />
    </div>
  );
};

export default OpeningList;
