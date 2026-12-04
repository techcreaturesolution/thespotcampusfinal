import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../../utils/customFetch";

const PERIODS = [
  { value: "7d", label: "Last 7 Days" },
  { value: "30d", label: "Last 30 Days" },
  { value: "3m", label: "Last 3 Months" },
  { value: "6m", label: "Last 6 Months" },
  { value: "12m", label: "Last 12 Months" },
  { value: "custom", label: "Custom Range" },
];

function formatDeltaBadge(delta) {
  if (!delta || delta.direction === "INSUFFICIENT_BASELINE") {
    return "No prior baseline";
  }
  const sign = delta.point_difference > 0 ? "+" : "";
  return `${delta.direction} (${sign}${delta.point_difference} pp)`;
}

export default function StudentImprovementReports() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState("30d");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [difficulty, setDifficulty] = useState("");

  async function loadReport() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      params.set("period", period);
      if (period === "custom" && dateFrom) params.set("date_from", dateFrom);
      if (period === "custom" && dateTo) params.set("date_to", dateTo);
      if (difficulty) params.set("difficulty", difficulty);

      const { data } = await customFetch.get(`/improvement-reports/student?${params.toString()}`);
      setReport(data);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load improvement report");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, difficulty]);

  async function handleExport(format) {
    try {
      const params = new URLSearchParams();
      params.set("period", period);
      params.set("format", format);
      if (period === "custom" && dateFrom) params.set("date_from", dateFrom);
      if (period === "custom" && dateTo) params.set("date_to", dateTo);
      if (difficulty) params.set("difficulty", difficulty);

      const res = await customFetch.get(`/improvement-reports/student/export?${params.toString()}`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `student-improvement-report.${format}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error("Failed to export improvement report");
    }
  }

  const summary = report?.summary || {};
  const trends = report?.trends || [];
  const sections = report?.sections || [];
  const topics = report?.topics || [];
  const diffs = report?.difficulty_breakdown || [];
  const comparisons = report?.attempt_comparisons || [];
  const insights = report?.insights || [];
  const recs = report?.recommendations || [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Student Improvement Reports</h1>
          <p className="text-sm text-slate-500">
            Track score & accuracy trends, topic mastery, difficulty progression, and comparable attempt gains
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport("xlsx")}
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => handleExport("csv")}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Export CSV
          </button>
        </div>
      </div>

      {/* Period & Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        >
          {PERIODS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        {period === "custom" && (
          <>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
            />
          </>
        )}
        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        >
          <option value="">All Difficulties</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <button
          type="button"
          onClick={loadReport}
          className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
        >
          Apply
        </button>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
          <span>{error}</span>
          <button type="button" onClick={loadReport} className="rounded bg-red-600 px-3 py-1 text-white">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Generating improvement report...
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Period Average Score</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {summary.current_period_score ?? 0}%
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                {formatDeltaBadge(summary.score_improvement)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Period Accuracy</div>
              <div className="mt-1 text-xl font-bold text-indigo-600">
                {summary.current_accuracy ?? 0}%
              </div>
              <div className="mt-1 text-[11px] text-slate-600">
                {formatDeltaBadge(summary.accuracy_change)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Tests Attempted</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {summary.total_tests_attempted ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">Completed assessments</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Topics Improved / Need Focus</div>
              <div className="mt-1 text-xl font-bold text-emerald-700">
                {summary.topics_improved ?? 0} / {summary.topics_needing_improvement ?? 0}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">Min 3 attempts rule</div>
            </div>
          </div>

          {/* Score Trends */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 text-base font-semibold text-slate-900">
              Performance Over Time (Normalized %)
            </h2>
            {trends.length === 0 ? (
              <p className="text-xs text-slate-500">No completed attempts in this reporting period.</p>
            ) : (
              <div className="space-y-2">
                {trends.map((t) => (
                  <div key={t.attempt_id} className="text-xs">
                    <div className="flex justify-between text-slate-700">
                      <span>{t.title}</span>
                      <span className="font-semibold">{t.normalized_percentage}%</span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full bg-indigo-600"
                        style={{ width: `${Math.min(100, t.normalized_percentage)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section-wise & Difficulty-wise */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">Section-wise Improvement</h2>
              {sections.length === 0 ? (
                <p className="text-xs text-slate-500">No section data in this period.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {sections.map((s) => (
                    <div key={s.section_name} className="flex items-center justify-between rounded bg-slate-50 p-2">
                      <span className="font-medium text-slate-800">{s.section_name}</span>
                      <span className="text-slate-600">
                        Acc: {s.accuracy_percentage}%{" "}
                        {s.accuracy_change_pp !== null ? `(${s.accuracy_change_pp >= 0 ? "+" : ""}${s.accuracy_change_pp} pp)` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">Difficulty-wise Accuracy</h2>
              <div className="space-y-2 text-xs">
                {diffs.map((d) => (
                  <div key={d.difficulty} className="flex items-center justify-between rounded bg-slate-50 p-2">
                    <span className="font-semibold uppercase text-slate-800">{d.difficulty}</span>
                    <span className="text-slate-600">
                      Attempted: {d.attempted} | Accuracy: {d.accuracy_percentage}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Topic-wise & Comparable Attempt Comparisons */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">Topic-wise Analysis</h2>
              {topics.length === 0 ? (
                <p className="text-xs text-slate-500">No topic data available yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {topics.slice(0, 10).map((t) => (
                    <div key={`${t.section_name}:${t.topic_name}`} className="flex items-center justify-between rounded bg-slate-50 p-2">
                      <span>{t.topic_name}</span>
                      <span className="font-medium text-slate-700">
                        {t.accuracy_percentage}% · {t.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">
                Comparable Attempt Comparisons
              </h2>
              {comparisons.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Attempt the same test multiple times to compare attempt-over-attempt progress.
                </p>
              ) : (
                <div className="space-y-2 text-xs">
                  {comparisons.map((c) => (
                    <div key={c.mock_test_id} className="rounded bg-slate-50 p-2">
                      <div className="font-semibold text-slate-900">{c.title}</div>
                      <div className="text-slate-600">
                        Attempts: {c.attempts.length} | Best: #{c.best_attempt_number} | Change:{" "}
                        {c.accuracy_difference_pp >= 0 ? "+" : ""}
                        {c.accuracy_difference_pp} pp
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Insights & Recommendations */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-5">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Improvement Insights</h2>
              <ul className="space-y-1.5 text-xs text-slate-700">
                {insights.map((ins, i) => (
                  <li key={i} className="flex items-center justify-between gap-2">
                    <span>• {ins.message}</span>
                    <Link to={ins.link} className="font-semibold text-indigo-600 hover:underline">
                      View →
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-5">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">
                Personalized Recommendations
              </h2>
              {recs.length === 0 ? (
                <p className="text-xs text-slate-500">No targeted recommendations at this time.</p>
              ) : (
                <ul className="space-y-1.5 text-xs text-slate-700">
                  {recs.map((r, i) => (
                    <li key={i} className="flex items-center justify-between gap-2">
                      <span>• {r.message}</span>
                      <Link to={r.link} className="font-semibold text-emerald-700 hover:underline">
                        Practice →
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
