import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../../utils/customFetch";

export default function StudentSectionPerformance() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sectionFilter, setSectionFilter] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("");
  const [topicFilter, setTopicFilter] = useState("");

  async function loadPerformance() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (sectionFilter.trim()) params.set("section", sectionFilter.trim());
      if (difficultyFilter) params.set("difficulty", difficultyFilter);
      if (topicFilter.trim()) params.set("topic", topicFilter.trim());
      const { data } = await customFetch.get(`/section-performance/student?${params.toString()}`);
      setReport(data);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load section-wise performance");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPerformance();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficultyFilter]);

  async function handleExportCsv() {
    try {
      const params = new URLSearchParams();
      if (sectionFilter.trim()) params.set("section", sectionFilter.trim());
      if (difficultyFilter) params.set("difficulty", difficultyFilter);
      const res = await customFetch.get(`/section-performance/export?${params.toString()}`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", "section-performance-report.csv");
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch {
      toast.error("Failed to export performance CSV");
    }
  }

  const summary = report?.summary || {};
  const sections = report?.sections || [];
  const topics = report?.topics || [];
  const diffs = report?.difficulty_breakdown || [];
  const recs = report?.recommendations || [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Section-wise Performance Analytics</h1>
          <p className="text-sm text-slate-500">
            Analyze accuracy, time utilization, topic mastery, and difficulty trends across assessments
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
        >
          Export CSV Report
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={sectionFilter}
          onChange={(e) => setSectionFilter(e.target.value)}
          placeholder="Filter by section..."
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <input
          type="text"
          value={topicFilter}
          onChange={(e) => setTopicFilter(e.target.value)}
          placeholder="Filter by topic..."
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        />
        <select
          value={difficultyFilter}
          onChange={(e) => setDifficultyFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">All Difficulties</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <button
          type="button"
          onClick={loadPerformance}
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Apply Filters
        </button>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading section-wise performance...
        </div>
      ) : (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Tests Attempted</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {summary.total_tests_attempted ?? 0}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Overall Accuracy</div>
              <div className="mt-1 text-xl font-bold text-indigo-600">
                {summary.overall_accuracy ?? 0}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Strongest Section</div>
              <div className="mt-1 text-sm font-bold text-emerald-700">
                {summary.strongest_section || "Insufficient Data"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Weakest Section</div>
              <div className="mt-1 text-sm font-bold text-rose-700">
                {summary.weakest_section || "Insufficient Data"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Trend Improvement</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {summary.improvement_percentage ?? 0}%
              </div>
            </div>
          </div>

          {/* Section Breakdown Visual Bars */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 text-base font-semibold text-slate-900">
              Section-wise Accuracy & Score Comparison
            </h2>
            {sections.length === 0 ? (
              <p className="text-xs text-slate-500">
                No completed assessment data found for the selected filters.
              </p>
            ) : (
              <div className="space-y-3">
                {sections.map((sec) => (
                  <div key={sec.section_name} className="rounded-lg border border-slate-100 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900">{sec.section_name}</span>
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {sec.classification}
                        </span>
                      </div>
                      <span className="text-slate-600">
                        {sec.correct_answers}✓ / {sec.incorrect_answers}✗ / {sec.unanswered_questions}– |
                        Marks: {sec.marks_obtained}/{sec.total_marks} | Accuracy:{" "}
                        {sec.accuracy_percentage}% | Avg Time: {sec.avg_time_per_question_seconds}s
                      </span>
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full bg-indigo-600"
                        style={{ width: `${Math.min(100, sec.accuracy_percentage)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Difficulty & Topic Breakdown */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">
                Difficulty-wise Performance
              </h2>
              <div className="space-y-2 text-xs">
                {diffs.map((d) => (
                  <div key={d.difficulty} className="flex items-center justify-between rounded bg-slate-50 p-2">
                    <span className="font-semibold uppercase text-slate-800">{d.difficulty}</span>
                    <span className="text-slate-600">
                      Attempted: {d.attempted} | Accuracy: {d.accuracy_percentage}% | Avg Time:{" "}
                      {d.avg_time_seconds}s
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="mb-3 text-base font-semibold text-slate-900">Topic-wise Mastery</h2>
              {topics.length === 0 ? (
                <p className="text-xs text-slate-500">No topic data available yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {topics.slice(0, 8).map((t) => (
                    <div
                      key={`${t.section_name}:${t.topic_name}`}
                      className="flex items-center justify-between rounded bg-slate-50 p-2"
                    >
                      <span className="font-medium text-slate-800">
                        {t.topic_name} ({t.section_name})
                      </span>
                      <span className="text-slate-600">
                        {t.accuracy_percentage}% · {t.classification}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Practice Recommendations */}
          {recs.length > 0 && (
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-5">
              <h2 className="mb-2 text-base font-semibold text-slate-900">
                Recommended Next Practice
              </h2>
              <ul className="space-y-1.5 text-xs text-slate-700">
                {recs.map((r, idx) => (
                  <li key={idx} className="flex items-center justify-between gap-2">
                    <span>• {r.message}</span>
                    <Link to={r.link} className="font-semibold text-indigo-600 hover:underline">
                      Practice Now →
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
