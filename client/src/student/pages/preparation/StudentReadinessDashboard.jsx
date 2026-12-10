import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { FiAward, FiBell, FiRefreshCw, FiTarget, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";
import AcademicReadinessPanel from "../../../components/readiness/AcademicReadinessPanel";
import TechnicalReadinessPanel from "../../../components/readiness/TechnicalReadinessPanel";
import AptitudeReadinessPanel from "../../../components/readiness/AptitudeReadinessPanel";
import CodingReadinessPanel from "../../../components/readiness/CodingReadinessPanel";
import InterviewReadinessPanel from "../../../components/readiness/InterviewReadinessPanel";
import SkillGapPanel from "../../../components/readiness/SkillGapPanel";
import RecommendationsPanel from "../../../components/readiness/RecommendationsPanel";
import ScoreHistoryPanel from "../../../components/readiness/ScoreHistoryPanel";

const StudentReadinessDashboard = () => {
  const [readiness, setReadiness] = useState(null);
  const [historySummary, setHistorySummary] = useState(null);
  const [targetReadiness, setTargetReadiness] = useState(null);
  const [targetCode, setTargetCode] = useState("FULL_STACK_DEV");
  const [targets, setTargets] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [activeTab, setActiveTab] = useState("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDashboard = async (selectedTarget = targetCode) => {
    setLoading(true);
    setError("");
    try {
      const [scoreRes, histRes, targetsRes, targetRes, notifRes] = await Promise.all([
        customFetch.get("/readiness/my-score"),
        customFetch.get("/readiness/my-history").catch(() => ({ data: null })),
        customFetch.get("/readiness/skill-gap/targets").catch(() => ({ data: { profiles: [] } })),
        customFetch.get(`/readiness/target?target_profile_code=${encodeURIComponent(selectedTarget)}`).catch(() => ({ data: null })),
        customFetch.get("/training/notifications?limit=5").catch(() => ({ data: { notifications: [] } })),
      ]);
      setReadiness(scoreRes.data?.readiness || null);
      setHistorySummary(histRes.data || null);
      setTargets(targetsRes.data?.profiles || []);
      setTargetReadiness(targetRes.data?.target || null);
      setNotifications(notifRes.data?.notifications || []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load Career Readiness Dashboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTargetChange = async (code) => {
    setTargetCode(code);
    try {
      const { data } = await customFetch.get(`/readiness/target?target_profile_code=${encodeURIComponent(code)}`);
      setTargetReadiness(data?.target || null);
    } catch {
      // Non-blocking
    }
  };

  if (loading) {
    return (
      <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">
        Loading Career Readiness Dashboard...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadDashboard()}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold"
          >
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiAward className="text-indigo-600" /> Student Career Readiness Dashboard
          </h1>
          <p className="text-xs text-slate-500">
            Centralized employability score, component breakdown, skill gaps, improvement recommendations, and historical progress.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/dashboard/student/alumni"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
          >
            Alumni Network
          </Link>
          <Link
            to="/dashboard/student/career-events"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
          >
            Career Events
          </Link>
          <Link
            to="/dashboard/student/performance-insights"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
          >
            AI Insights
          </Link>
          <Link
            to="/dashboard/student/career-recommendations"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
          >
            Career Recommendations
          </Link>
          <Link
            to="/dashboard/student/mock-interview"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
          >
            AI Mock Interview
          </Link>
          <Link
            to="/dashboard/student/missing-skills"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50"
          >
            Missing Skills
          </Link>
          <Link
            to="/dashboard/student/career-assistant"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
          >
            AI Career Assistant
          </Link>
          <button
            type="button"
            onClick={() => loadDashboard()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
          >
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {/* Section 1: Readiness Overview */}
      <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-slate-500 font-semibold">Overall Career Readiness Score</div>
            <div className="text-2xl font-black text-slate-900">
              {readiness?.overall_score !== null && readiness?.overall_score !== undefined
                ? `${readiness.overall_score} / 100`
                : "Insufficient Evidence"}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 font-bold">
              {readiness?.readiness_level || "Insufficient Data"}
            </span>
            {historySummary && historySummary.score_delta !== 0 && (
              <span className={`px-2.5 py-1 rounded-full font-bold inline-flex items-center gap-1 ${historySummary.score_delta > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
                <FiTrendingUp /> {historySummary.score_delta > 0 ? "+" : ""}{historySummary.score_delta} pts
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-4 text-slate-500">
          <span>Evidence Coverage: <b>{readiness?.evidence_coverage_percentage ?? 0}%</b></span>
          {readiness?.included_component_count !== undefined && (
            <span>Included: <b>{readiness.included_component_count}</b> / Excluded: <b>{readiness.excluded_component_count}</b></span>
          )}
          {readiness?.last_calculated_at && (
            <span>Last Calculated: <b>{new Date(readiness.last_calculated_at).toLocaleString()}</b></span>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {(readiness?.category_breakdown || []).map((c) => (
            <div key={c.key} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-semibold text-slate-800">{c.name}</div>
              <div className="text-slate-600">
                {c.score !== null ? `${c.score}%` : "Insufficient Data"} ({c.weight}%)
                {c.weighted_contribution > 0 ? ` · +${c.weighted_contribution} pts` : ""}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 text-xs">
        {[
          { id: "overview", label: "Component Breakdown" },
          { id: "gaps", label: "Skill Gaps & Career Target" },
          { id: "recommendations", label: "Recommendations & Action Plan" },
          { id: "history", label: "Score History & Trends" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-xl font-bold ${activeTab === tab.id ? "bg-indigo-600 text-white" : "bg-white border border-slate-200 text-slate-700"}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Section 2: Component Performance */}
      {activeTab === "overview" && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200"><AcademicReadinessPanel userRole="Student" /></div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200"><TechnicalReadinessPanel userRole="Student" /></div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200"><AptitudeReadinessPanel userRole="Student" /></div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200"><CodingReadinessPanel userRole="Student" /></div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200"><InterviewReadinessPanel userRole="Student" /></div>
        </div>
      )}

      {/* Section 3: Skill Gaps & Career Target */}
      {activeTab === "gaps" && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <FiTarget className="text-indigo-600" /> Career Target Readiness
              </h3>
              {targets.length > 0 && (
                <select
                  value={targetCode}
                  onChange={(e) => handleTargetChange(e.target.value)}
                  className="border border-slate-200 rounded-lg px-2.5 py-1 bg-white"
                >
                  {targets.map((t) => (
                    <option key={t.code} value={t.code}>{t.name}</option>
                  ))}
                </select>
              )}
            </div>
            {targetReadiness && (
              <div className="text-slate-600">
                Target Score for <b>{targetReadiness.target_profile_name}</b>:{" "}
                <b>{targetReadiness.target_readiness_score ?? "Insufficient Data"}</b> ({targetReadiness.readiness_level}) · Match: <b>{targetReadiness.readiness_match_percentage}%</b>
              </div>
            )}
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <SkillGapPanel userRole="Student" />
          </div>
        </div>
      )}

      {/* Section 4: Recommendations & Action Plan */}
      {activeTab === "recommendations" && (
        <div className="space-y-4">
          <div className="bg-white p-4 rounded-2xl border border-slate-200">
            <RecommendationsPanel userRole="Student" />
          </div>
          <div className="bg-white p-4 rounded-2xl border border-slate-200 text-xs space-y-2">
            <h4 className="text-sm font-bold text-slate-900">Quick Action Links</h4>
            <div className="flex flex-wrap gap-2">
              <Link to="/dashboard/student/preparation/coding-library" className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold">Practice Coding</Link>
              <Link to="/dashboard/student/preparation/mock-tests" className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold">Aptitude Mock Tests</Link>
              <Link to="/dashboard/student/preparation/training" className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold">Training Programs</Link>
              <Link to="/dashboard/student/my-interviews" className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold">Interviews</Link>
            </div>
          </div>
        </div>
      )}

      {/* Section 5: Score History */}
      {activeTab === "history" && (
        <div className="bg-white p-4 rounded-2xl border border-slate-200">
          <ScoreHistoryPanel userRole="Student" />
        </div>
      )}

      {/* Recent Readiness Notifications */}
      {notifications.length > 0 && (
        <div className="bg-white p-4 rounded-2xl border border-slate-200 text-xs space-y-2">
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <FiBell className="text-indigo-600" /> Recent Readiness & Training Notifications
          </h4>
          {notifications.slice(0, 4).map((n) => (
            <div key={n._id} className="p-2 rounded-lg bg-slate-50 border border-slate-100 flex justify-between">
              <span><b>{n.title}</b> — {n.message}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default StudentReadinessDashboard;
