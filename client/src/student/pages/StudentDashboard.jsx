import React, { useEffect, useState } from "react";
import { useOutletContext, Link } from "react-router-dom";
import { FiBriefcase, FiFileText, FiVideo, FiUser, FiAward, FiInfo, FiCheck, FiPlay, FiAlertCircle, FiCpu, FiCalendar, FiClock, FiCompass, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import DashboardCard from "../../common/components/DashboardCard";
import ProfileCompletenessCard from "../../common/components/ProfileCompletenessCard";

const StudentDashboard = ({ user: propUser }) => {
  const outletContext = useOutletContext() || {};
  const user = propUser || outletContext.user;

  const [applications, setApplications] = useState([]);
  const [stats, setStats] = useState(null);
  const [srsDashboard, setSrsDashboard] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const [appRes, statsRes, dashRes] = await Promise.allSettled([
          customFetch.get("/application/student"),
          customFetch.get("/stats"),
          customFetch.get("/student/me/dashboard"),
        ]);
        if (appRes.status === "fulfilled") {
          setApplications(appRes.value.data?.applications || []);
        }
        if (statsRes.status === "fulfilled") {
          setStats(statsRes.value.data?.stats || null);
        }
        if (dashRes.status === "fulfilled") {
          setSrsDashboard(dashRes.value.data?.dashboard || null);
        }
      } catch (error) {
        console.error("Failed to fetch student stats data", error);
      } finally {
        setLoading(false);
      }
    };
    fetchDashboardData();
  }, []);

  const steps = [
    {
      step: "01",
      label: "Browse Jobs",
      description: "Search open positions, check packages, matching skills, and requirements.",
      path: "/dashboard/student/opening-list",
      color: "text-blue-500 bg-blue-50 border-blue-100/50",
    },
    {
      step: "02",
      label: "Track Apps",
      description: "Monitor evaluation progress, recruiter shortlists, and interview feedback.",
      path: "/dashboard/student/apply-list",
      color: "text-emerald-500 bg-emerald-50 border-emerald-100/50",
    },
    {
      step: "03",
      label: "Take Exams",
      description: "Access secure AI-proctored examinations and MCQ tests.",
      path: "/dashboard/student/apply-list",
      color: "text-purple-500 bg-purple-50 border-purple-100/50",
    },
    {
      step: "04",
      label: "Join Interviews",
      description: "Participate in secure online video conferences and HR rounds.",
      path: "/dashboard/student/my-interviews",
      color: "text-indigo-500 bg-indigo-50 border-indigo-100/50",
    },
  ];

  const getInitials = (name) => {
    if (!name) return "?";
    return name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto py-2">
      {/* Dynamic Profile Snapshot & Welcome Card */}
      <div className="bg-gradient-to-br from-white via-white to-indigo-50/20 rounded-2xl border border-slate-200/80 p-6 shadow-sm hover:shadow-md hover:border-indigo-200/50 transition-all duration-300 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4 text-left">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center font-extrabold text-lg border bg-gradient-to-br from-indigo-50 to-indigo-100 text-[#3730a3] border-indigo-200/60 shadow-inner">
            {getInitials(user?.student_name)}
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-800 tracking-tight leading-tight">
              Welcome back, {user?.student_name || "Student"}
            </h1>
            <p className="text-xs font-bold text-slate-450 mt-1 uppercase tracking-wide">
              {user?.branch_id?.branch_name || "Specialization Details Not Set"} • {user?.degree_id?.degree_code || "Degree"}
            </p>
            <p className="text-[11px] font-semibold text-slate-400 mt-0.5">
              🎓 {user?.college_id?.college_name || "Affiliated Institution"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 self-start md:self-center">
          <div className="text-left md:text-right">
            <span className="text-[9px] font-extrabold text-slate-400 uppercase tracking-wider block">Verification status</span>
            <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold border uppercase tracking-wider mt-1 ${
              user?.isVerifiedByTPO
                ? "bg-emerald-50 text-emerald-700 border-emerald-150"
                : "bg-amber-50 text-amber-700 border-amber-150"
            }`}>
              {user?.isVerifiedByTPO ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  TPO Verified
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                  Verification Pending
                </>
              )}
            </span>
          </div>
        </div>
      </div>

      {/* Unified S1-10 Profile Completeness Overview */}
      <ProfileCompletenessCard compact refreshKey={user?.updatedAt || 0} />

      {/* SRS SCR-STU-01: Readiness, Offers & Career Preferences KPI Row */}
      {srsDashboard && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Link
            to="/dashboard/student/readiness"
            className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm hover:border-indigo-300 hover:shadow-md transition-all flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Career Readiness
              </span>
              <FiTrendingUp className="text-indigo-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">
                {srsDashboard.readiness?.overall_score !== null &&
                srsDashboard.readiness?.overall_score !== undefined
                  ? `${Math.round(srsDashboard.readiness.overall_score)}%`
                  : "—"}
              </span>
              <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md">
                {srsDashboard.readiness?.readiness_level || "Not Calculated"}
              </span>
            </div>
          </Link>

          <Link
            to="/dashboard/student/offers"
            className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm hover:border-emerald-300 hover:shadow-md transition-all flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Offers Received
              </span>
              <FiAward className="text-emerald-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">
                {srsDashboard.offers?.total ?? 0}
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                {srsDashboard.offers?.pending ?? 0} pending •{" "}
                {srsDashboard.offers?.accepted ?? 0} accepted
              </span>
            </div>
          </Link>

          <Link
            to="/dashboard/student/placement-drives"
            className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm hover:border-blue-300 hover:shadow-md transition-all flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Drive Registrations
              </span>
              <FiCalendar className="text-blue-600" />
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-2xl font-black text-slate-900">
                {srsDashboard.drive_registrations?.length ?? 0}
              </span>
              <span className="text-[11px] font-semibold text-slate-500">
                Active campus drives
              </span>
            </div>
          </Link>

          <Link
            to="/dashboard/student/academic-profile?tab=preferences"
            className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm hover:border-amber-300 hover:shadow-md transition-all flex flex-col justify-between"
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                Career Preferences
              </span>
              <FiCompass className="text-amber-600" />
            </div>
            <div className="mt-2">
              <span
                className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-bold ${
                  srsDashboard.preferences_configured
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                {srsDashboard.preferences_configured
                  ? "Preferences Configured"
                  : "Set Preferred Roles & Locations →"}
              </span>
            </div>
          </Link>
        </div>
      )}

      {/* Student Stats Cards Grid */}
      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <DashboardCard
            value={stats.totalInterviews ?? 0}
            label="My Scheduled Interviews"
            icon={FiVideo}
            iconBg="bg-emerald-100 text-emerald-600"
            path="/dashboard/student/my-interviews"
          />
          <DashboardCard
            value={applications.length}
            label="My Active Applications"
            icon={FiFileText}
            iconBg="bg-blue-100 text-blue-600"
            path="/dashboard/student/apply-list"
          />
          <DashboardCard
            value={stats.totalExams ?? 0}
            label="My Completed Exams"
            icon={FiCpu}
            iconBg="bg-purple-100 text-purple-600"
            path="/dashboard/student/apply-list"
          />
        </div>
      )}

      {/* Placement Journey Step Cards */}
      <div>
        <h2 className="text-sm font-extrabold text-slate-400 uppercase tracking-wider mb-4 text-left">Your Placement Journey</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {steps.map((s, idx) => (
            <Link
              key={idx}
              to={s.path}
              className="bg-gradient-to-br from-white to-slate-50/80 p-5 rounded-2xl border border-slate-200/80 hover:border-indigo-300/80 hover:shadow-md hover:shadow-indigo-100/40 transition-all duration-300 group flex flex-col justify-between text-left h-44 active:scale-97 relative overflow-hidden"
            >
              <div className="absolute top-0 right-0 w-20 h-20 bg-indigo-50/10 rounded-full blur-lg pointer-events-none group-hover:bg-indigo-50/20 transition-all" />
              <div>
                <div className="flex items-center justify-between">
                  <span className={`inline-flex items-center justify-center w-8 h-8 rounded-lg font-black text-xs border ${s.color}`}>
                    {s.step}
                  </span>
                  <FiPlay className="w-3 h-3 text-slate-300 group-hover:text-[#3730a3] group-hover:translate-x-0.5 transition-all" />
                </div>
                <h3 className="font-extrabold text-slate-800 text-sm mt-3.5 group-hover:text-[#3730a3] transition-colors">{s.label}</h3>
                <p className="text-slate-450 text-[11px] font-semibold mt-1.5 leading-snug">{s.description}</p>
              </div>
              <span className="text-[10px] font-extrabold text-[#3730a3] mt-3 group-hover:underline uppercase tracking-wider">Explore Stage →</span>
            </Link>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Hardware & Integrity Check Card */}
        <div className="bg-gradient-to-br from-white to-[#fcfdfe] rounded-2xl border border-slate-200/80 p-6 shadow-sm hover:shadow-md transition-all duration-300">
          <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
            <h2 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
              <FiAward className="text-[#3730a3]" /> AI Proctoring Hardware Vitals
            </h2>
            <span className="text-[9px] font-extrabold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-md uppercase tracking-wider">System Test</span>
          </div>

          <div className="space-y-3.5">
            <div className="p-3.5 bg-slate-50/50 border border-slate-150/50 rounded-xl flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100/50 flex items-center justify-center text-emerald-600 shrink-0">
                <FiCheck className="w-4 h-4" />
              </div>
              <div className="text-left">
                <h4 className="font-extrabold text-slate-800 text-xs leading-none">Webcam Permitted</h4>
                <p className="text-slate-500 text-[10px] font-semibold mt-1 leading-normal">System webcam initialized. Proctor snapshot security is fully operational.</p>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50/50 border border-slate-150/50 rounded-xl flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-100/50 flex items-center justify-center text-emerald-600 shrink-0">
                <FiCheck className="w-4 h-4" />
              </div>
              <div className="text-left">
                <h4 className="font-extrabold text-slate-800 text-xs leading-none">Microphone Permitted</h4>
                <p className="text-slate-500 text-[10px] font-semibold mt-1 leading-normal">Microphone audio checks passed. Decibel feeds active for integrity scanning.</p>
              </div>
            </div>

            <div className="p-3.5 bg-amber-50/40 border border-amber-150/50 rounded-xl flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-150 flex items-center justify-center text-amber-700 shrink-0">
                <FiAlertCircle className="w-4 h-4" />
              </div>
              <div className="text-left">
                <h4 className="font-extrabold text-slate-800 text-xs leading-none">Socket Monitoring Warning</h4>
                <p className="text-slate-500 text-[10px] font-semibold mt-1 leading-normal">Losing browser focus or switching tabs during active exams will trigger auto-submission violations.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Recent Applications Card */}
        <div className="bg-gradient-to-br from-white to-[#fcfdfe] rounded-2xl border border-slate-200/80 p-6 shadow-sm hover:shadow-md transition-all duration-300 flex flex-col justify-between h-full min-h-[300px]">
          <div>
            <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
              <h2 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
                <FiBriefcase className="text-[#3730a3]" /> Recent Applications
              </h2>
              <span className="text-[9px] font-extrabold text-[#3730a3] bg-indigo-50 border border-indigo-100/60 px-2.5 py-0.5 rounded-md uppercase tracking-wider">
                Live Status
              </span>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center py-12 space-y-3">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#3730a3]" />
                <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">Loading Applications...</span>
              </div>
            ) : applications.length === 0 ? (
              <div className="text-center py-8">
                <FiFileText className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                <p className="text-slate-500 text-xs font-bold">No active applications</p>
                <p className="text-slate-450 text-[10px] font-semibold mt-1">Explore job openings to begin your placement journey</p>
                <Link
                  to="/dashboard/student/opening-list"
                  className="mt-4 bg-[#3730a3] hover:bg-[#2e288a] text-white font-extrabold py-2 px-4 rounded-xl text-[10px] inline-flex items-center gap-1.5 uppercase tracking-wider active:scale-95 transition-all shadow-sm"
                >
                  Browse Job Openings
                </Link>
              </div>
            ) : (
              <div className="space-y-3">
                {applications.slice(0, 3).map((app) => (
                  <div
                    key={app._id}
                    className="p-3 bg-slate-50/50 border border-slate-150/50 rounded-xl flex items-center justify-between hover:border-indigo-150 transition-colors border-l-4 border-l-[#3730a3]"
                  >
                    <div className="text-left min-w-0 flex-1 pr-3">
                      <h4 className="font-extrabold text-slate-800 text-xs truncate">
                        {app.job_id?.job_title || "Job Opening"}
                      </h4>
                      <p className="text-slate-500 text-[10px] font-semibold truncate mt-0.5">
                        {app.job_id?.job_position} • {app.job_id?.job_company_id?.company_name || "Company"}
                      </p>
                    </div>
                    <span
                      className={`inline-flex px-2.5 py-0.5 rounded-md text-[9px] font-extrabold border uppercase tracking-wider shrink-0 ${
                        app.status === "Selected"
                          ? "bg-emerald-50 border-emerald-150 text-emerald-700"
                          : app.status === "Rejected"
                          ? "bg-rose-50 border-rose-150 text-rose-700"
                          : "bg-amber-50 border-amber-150 text-amber-700"
                      }`}
                    >
                      {app.status || "Applied"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {!loading && applications.length > 0 && (
            <div className="border-t border-slate-100 pt-3 mt-4 flex justify-between items-center">
              <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                Total: {applications.length} {applications.length === 1 ? 'Application' : 'Applications'}
              </span>
              <Link
                to="/dashboard/student/apply-list"
                className="text-[10px] font-black text-[#3730a3] hover:underline uppercase tracking-wider flex items-center gap-1"
              >
                View All Applications →
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* SRS SCR-STU-01: Upcoming Tests, Job Deadlines & AI Recommendations */}
      {srsDashboard && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Upcoming Tests */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                  <FiClock className="text-indigo-600" /> Upcoming Tests
                </h3>
                <Link
                  to="/dashboard/student/preparation/assignments"
                  className="text-[10px] font-bold text-indigo-600 hover:underline"
                >
                  View All →
                </Link>
              </div>
              {srsDashboard.upcoming_tests?.length > 0 ? (
                <ul className="space-y-2.5">
                  {srsDashboard.upcoming_tests.slice(0, 4).map((t) => (
                    <li
                      key={t.id}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">{t.title}</p>
                        <p className="text-[10px] text-slate-500">{t.type}</p>
                      </div>
                      <span className="text-[10px] font-semibold text-indigo-700 shrink-0">
                        {t.deadline ? new Date(t.deadline).toLocaleDateString() : "Open"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No upcoming assigned tests.
                </p>
              )}
            </div>
          </div>

          {/* Job Deadlines */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                  <FiBriefcase className="text-amber-600" /> Closing Job Deadlines
                </h3>
                <Link
                  to="/dashboard/student/opening-list"
                  className="text-[10px] font-bold text-indigo-600 hover:underline"
                >
                  Browse Jobs →
                </Link>
              </div>
              {srsDashboard.job_deadlines?.length > 0 ? (
                <ul className="space-y-2.5">
                  {srsDashboard.job_deadlines.slice(0, 4).map((j) => (
                    <li
                      key={j.id}
                      className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800 truncate">{j.title}</p>
                        <p className="text-[10px] text-slate-500 truncate">{j.company_name}</p>
                      </div>
                      <span className="text-[10px] font-bold text-amber-700 shrink-0">
                        {j.deadline ? new Date(j.deadline).toLocaleDateString() : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No upcoming job deadlines.
                </p>
              )}
            </div>
          </div>

          {/* AI Recommendations */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3">
                <h3 className="text-sm font-extrabold text-slate-800 flex items-center gap-2">
                  <FiCpu className="text-emerald-600" /> AI Recommendations
                </h3>
                <Link
                  to="/dashboard/student/career-recommendations"
                  className="text-[10px] font-bold text-indigo-600 hover:underline"
                >
                  Explore →
                </Link>
              </div>
              {srsDashboard.recommendations?.length > 0 ? (
                <ul className="space-y-2.5">
                  {srsDashboard.recommendations.slice(0, 3).map((rec, idx) => (
                    <li
                      key={rec._id || idx}
                      className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-100 text-xs text-slate-700"
                    >
                      <p className="font-bold text-slate-800 truncate">
                        {rec.title || rec.skill || rec.role || "Career Tip"}
                      </p>
                      <p className="text-[10px] text-slate-500 line-clamp-2 mt-0.5">
                        {rec.reason || rec.description || rec.summary || "Recommended based on your profile."}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="py-6 text-center space-y-2">
                  <p className="text-xs text-slate-400">
                    Complete your skills &amp; practice tests for personalized AI recommendations.
                  </p>
                  <Link
                    to="/dashboard/student/career-assistant"
                    className="inline-block text-[11px] font-bold text-indigo-600 hover:underline"
                  >
                    Open Career Assistant →
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentDashboard;
