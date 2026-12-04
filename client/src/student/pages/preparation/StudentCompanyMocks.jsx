import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../../utils/customFetch";

const TABS = [
  { key: "templates", label: "All Company Mocks" },
  { key: "recommended", label: "Recommended" },
  { key: "in_progress", label: "In Progress" },
  { key: "completed", label: "Completed" },
  { key: "recently_attempted", label: "Recent" },
  { key: "upcoming_scheduled", label: "Scheduled" },
];

export default function StudentCompanyMocks() {
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(null);
  const [analytics, setAnalytics] = useState(null);
  const [activeTab, setActiveTab] = useState("templates");
  const [search, setSearch] = useState("");
  const [companyFilter, setCompanyFilter] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("");
  const [loading, setLoading] = useState(true);

  async function loadData() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (companyFilter) params.set("company_id", companyFilter);
      if (difficultyFilter) params.set("difficulty_level", difficultyFilter);

      const [dashRes, anaRes] = await Promise.all([
        customFetch.get(`/company-mock-templates/student/dashboard?${params.toString()}`),
        customFetch.get("/company-mock-templates/student/analytics"),
      ]);
      setDashboard(dashRes.data);
      setAnalytics(anaRes.data?.analytics || null);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load company mock tests");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyFilter, difficultyFilter]);

  async function handleStartMock(templateId) {
    try {
      const { data } = await customFetch.post(`/company-mock-templates/student/${templateId}/start`);
      const attempt = data.attempt;
      navigate(`/dashboard/student/preparation/take-test/${attempt._id}`, {
        state: {
          attempt,
          questions: data.questions,
          remainingSeconds: data.remaining_seconds,
        },
      });
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Unable to start company mock test");
    }
  }

  const items = (dashboard && dashboard[activeTab]) || [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Company-Specific Mock Practice</h1>
          <p className="text-sm text-slate-500">
            Practice company-aligned recruitment mock tests and track your readiness
          </p>
        </div>
        {analytics && (
          <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs text-slate-700">
            Total Company Mock Attempts: <span className="font-semibold">{analytics.total_attempts}</span>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search company, template, or role..."
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <select
          value={companyFilter}
          onChange={(e) => setCompanyFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">All Companies</option>
          {(dashboard?.companies || []).map((c) => (
            <option key={c.company_id} value={c.company_id}>
              {c.company_name} ({c.template_count})
            </option>
          ))}
        </select>
        <select
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">All Difficulties</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
          <option value="mixed">Mixed</option>
        </select>
        <button
          type="button"
          onClick={loadData}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Apply
        </button>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map((t) => {
          const count = dashboard?.[t.key]?.length ?? 0;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === t.key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading company mock tests...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No company mock tests in this section.
        </div>
      ) : activeTab === "upcoming_scheduled" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((sch) => (
            <div key={sch._id} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <h3 className="text-base font-semibold text-slate-900">{sch.title}</h3>
              <p className="mt-1 text-xs text-slate-500">
                Window: {new Date(sch.start_at).toLocaleString()} –{" "}
                {new Date(sch.end_at).toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((tpl) => (
            <div
              key={tpl._id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                      {tpl.company_name}
                    </div>
                    <h3 className="text-base font-semibold text-slate-900">{tpl.template_name}</h3>
                  </div>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {tpl.difficulty_level}
                  </span>
                </div>
                {tpl.job_role && (
                  <p className="mt-1 text-xs text-slate-600">Role: {tpl.job_role}</p>
                )}
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-600">
                  <div>Questions: {tpl.total_questions}</div>
                  <div>Marks: {tpl.total_marks}</div>
                  <div>Duration: {tpl.total_duration_minutes}m</div>
                </div>
                <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-500">
                  <span>
                    Attempts: {tpl.attempts_used}/{tpl.max_attempts}
                  </span>
                  {tpl.best_score !== null && <span>Best Score: {tpl.best_score}</span>}
                </div>
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={!tpl.has_in_progress && tpl.attempts_used >= tpl.max_attempts}
                  onClick={() => handleStartMock(tpl._id)}
                  className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {tpl.has_in_progress
                    ? "Resume Mock"
                    : tpl.attempts_used > 0
                      ? "Retake Mock"
                      : "Start Mock"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
