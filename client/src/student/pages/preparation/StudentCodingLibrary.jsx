import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import { FiCode, FiSearch, FiCheckCircle, FiArrowRight } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";
import { CODING_LANGUAGE_OPTIONS } from "../../../utils/codingRound";
import {
  PROBLEM_DIFFICULTIES,
  getDifficultyBadgeClass,
} from "../../../utils/codingProblemLibrary";

const StudentCodingLibrary = () => {
  const navigate = useNavigate();
  const [problems, setProblems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState({ page: 1, total_pages: 1, total: 0 });

  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [topicId, setTopicId] = useState("");
  const [subtopicId, setSubtopicId] = useState("");
  const [tag, setTag] = useState("");
  const [language, setLanguage] = useState("");
  const [completionStatus, setCompletionStatus] = useState("");
  const [sortBy, setSortBy] = useState("updatedAt");
  const [page, setPage] = useState(1);
  const [showDashboard, setShowDashboard] = useState(false);
  const [resultDashboard, setResultDashboard] = useState(null);
  const [analyticsOverview, setAnalyticsOverview] = useState(null);
  const [analyticsDifficulty, setAnalyticsDifficulty] = useState(null);
  const [analyticsCategories, setAnalyticsCategories] = useState(null);
  const [analyticsLanguages, setAnalyticsLanguages] = useState(null);
  const [analyticsTrends, setAnalyticsTrends] = useState(null);
  const [analyticsEfficiency, setAnalyticsEfficiency] = useState(null);
  const [analyticsRecs, setAnalyticsRecs] = useState(null);
  const [analyticsPeriod, setAnalyticsPeriod] = useState("30d");
  const [customDateFrom, setCustomDateFrom] = useState("");
  const [customDateTo, setCustomDateTo] = useState("");
  const [analyticsContext, setAnalyticsContext] = useState("");
  const [dashLoading, setDashLoading] = useState(false);

  const loadAnalyticsPanel = async (
    periodVal = analyticsPeriod,
    contextVal = analyticsContext,
    fromVal = customDateFrom,
    toVal = customDateTo
  ) => {
    setDashLoading(true);
    try {
      const qs = new URLSearchParams();
      if (periodVal === "custom") {
        if (fromVal) qs.set("date_from", fromVal);
        if (toVal) qs.set("date_to", toVal);
      } else if (periodVal && periodVal !== "all") {
        qs.set("period", periodVal);
      }
      if (contextVal) qs.set("submission_type", contextVal);
      const q = qs.toString() ? `?${qs.toString()}` : "";

      const [dashRes, ovRes, diffRes, catRes, langRes, trendRes, effRes, recRes] = await Promise.all([
        customFetch.get(`/coding-problems/results/dashboard${q}`),
        customFetch.get(`/coding-problems/analytics/student/overview${q}`).catch(() => null),
        customFetch.get(`/coding-problems/analytics/student/difficulty${q}`).catch(() => null),
        customFetch.get(`/coding-problems/analytics/student/categories${q}`).catch(() => null),
        customFetch.get(`/coding-problems/analytics/student/languages${q}`).catch(() => null),
        customFetch.get(`/coding-problems/analytics/student/trends${q}`).catch(() => null),
        customFetch.get(`/coding-problems/analytics/student/efficiency${q}`).catch(() => null),
        customFetch.get(`/coding-problems/analytics/student/recommendations`).catch(() => null),
      ]);
      setResultDashboard(dashRes.data);
      if (ovRes?.data) setAnalyticsOverview(ovRes.data);
      if (diffRes?.data) setAnalyticsDifficulty(diffRes.data);
      if (catRes?.data) setAnalyticsCategories(catRes.data);
      if (langRes?.data) setAnalyticsLanguages(langRes.data);
      if (trendRes?.data) setAnalyticsTrends(trendRes.data);
      if (effRes?.data) setAnalyticsEfficiency(effRes.data);
      if (recRes?.data) setAnalyticsRecs(recRes.data);
    } catch {
      toast.error("Failed to load coding result analytics");
    } finally {
      setDashLoading(false);
    }
  };

  const toggleResultDashboard = async () => {
    const next = !showDashboard;
    setShowDashboard(next);
    if (next && !resultDashboard) {
      loadAnalyticsPanel();
    }
  };

  const loadLibrary = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "12", sort_by: sortBy });
      if (search.trim()) params.set("search", search.trim());
      if (difficulty) params.set("difficulty", difficulty);
      if (categoryId) params.set("category_id", categoryId);
      if (topicId) params.set("topic_id", topicId);
      if (subtopicId) params.set("subtopic_id", subtopicId);
      if (tag.trim()) params.set("tag", tag.trim());
      if (language) params.set("language", language);
      if (completionStatus) params.set("completion_status", completionStatus);

      const [probRes, catRes] = await Promise.all([
        customFetch.get(`/coding-problems?${params.toString()}`),
        customFetch.get("/coding-problems/categories?active_only=true"),
      ]);
      setProblems(probRes.data?.problems || []);
      setPagination(probRes.data?.pagination || { page: 1, total_pages: 1, total: 0 });
      setCategories(catRes.data?.categories || []);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to load coding problem library");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLibrary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, difficulty, categoryId, topicId, subtopicId, language, completionStatus, sortBy]);

  const clearFilters = () => {
    setSearch("");
    setDifficulty("");
    setCategoryId("");
    setTopicId("");
    setSubtopicId("");
    setTag("");
    setLanguage("");
    setCompletionStatus("");
    setSortBy("updatedAt");
    setPage(1);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <FiCode className="text-indigo-600" />
            Coding Problem Library
          </h1>
          <p className="text-sm text-slate-500">
            Browse curated coding problems, explore sample test cases, and practice with starter templates.
          </p>
        </div>
        <button
          type="button"
          onClick={toggleResultDashboard}
          className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
        >
          {showDashboard ? "Hide My Results" : "My Results & Analytics"}
        </button>
      </div>

      {showDashboard && (
        <div className="bg-white p-5 rounded-2xl border border-indigo-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Coding Performance Analytics</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={analyticsPeriod}
                onChange={(e) => {
                  const val = e.target.value;
                  setAnalyticsPeriod(val);
                  if (val !== "custom") loadAnalyticsPanel(val, analyticsContext);
                }}
                className="px-2.5 py-1 rounded-lg border border-slate-200"
              >
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="90d">Last 90 Days</option>
                <option value="all">All Time</option>
                <option value="custom">Custom Range</option>
              </select>
              {analyticsPeriod === "custom" && (
                <>
                  <input
                    type="date"
                    value={customDateFrom}
                    onChange={(e) => setCustomDateFrom(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200"
                  />
                  <input
                    type="date"
                    value={customDateTo}
                    onChange={(e) => setCustomDateTo(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200"
                  />
                  <button
                    type="button"
                    onClick={() => loadAnalyticsPanel("custom", analyticsContext, customDateFrom, customDateTo)}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-semibold"
                  >
                    Apply
                  </button>
                </>
              )}
              <select
                value={analyticsContext}
                onChange={(e) => {
                  const val = e.target.value;
                  setAnalyticsContext(val);
                  loadAnalyticsPanel(analyticsPeriod, val);
                }}
                className="px-2.5 py-1 rounded-lg border border-slate-200"
              >
                <option value="">All Contexts</option>
                <option value="PRACTICE">Practice Only</option>
                <option value="ASSESSMENT">Assessments Only</option>
                <option value="RECRUITMENT_ROUND">Recruitment Rounds</option>
              </select>
            </div>
          </div>

          {dashLoading ? (
            <div className="text-sm text-slate-500 py-4 text-center">Loading coding analytics...</div>
          ) : resultDashboard ? (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-xs text-slate-500">Problems Attempted</div>
                  <div className="text-xl font-bold text-slate-900">
                    {analyticsOverview?.summary?.total_problems_attempted ?? resultDashboard.summary?.total_problems_attempted ?? 0}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-xs text-emerald-700">Unique Solved</div>
                  <div className="text-xl font-bold text-emerald-800">
                    {analyticsOverview?.summary?.unique_problems_solved ?? resultDashboard.summary?.total_problems_solved ?? 0}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                  <div className="text-xs text-indigo-700">Success Rate</div>
                  <div className="text-xl font-bold text-indigo-900">
                    {analyticsOverview?.summary?.overall_success_rate ?? resultDashboard.summary?.overall_success_rate ?? 0}%
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                  <div className="text-xs text-amber-700">Streak / 1st-Attempt</div>
                  <div className="text-xl font-bold text-amber-900">
                    {analyticsOverview?.summary?.current_streak_days ?? 0}d · {analyticsEfficiency?.first_attempt_success_rate ?? 0}%
                  </div>
                </div>
              </div>

              {(analyticsDifficulty?.difficulties || resultDashboard.difficulty_wise || []).length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {(analyticsDifficulty?.difficulties || resultDashboard.difficulty_wise).map((d) => (
                    <span
                      key={d.difficulty}
                      className="px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium"
                    >
                      {d.difficulty}: {d.unique_problems_solved ?? d.problems_solved}/{d.problems_attempted} solved ({d.success_rate}%)
                    </span>
                  ))}
                </div>
              )}

              {Array.isArray(analyticsCategories?.categories) && analyticsCategories.categories.length > 0 && (
                <div className="space-y-1.5 text-xs">
                  <div className="font-semibold text-slate-700">Category Performance</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {analyticsCategories.categories.slice(0, 6).map((c) => (
                      <div key={c.category_name} className="p-2 rounded-lg bg-slate-50 border border-slate-100">
                        <div className="flex justify-between font-medium text-slate-800 mb-1">
                          <span>{c.category_name}</span>
                          <span>{c.unique_problems_solved}/{c.problems_attempted} · {c.success_rate}%</span>
                        </div>
                        <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                          <div className="h-full bg-indigo-600" style={{ width: `${Math.min(100, c.success_rate || 0)}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {analyticsOverview?.strengths_and_weaknesses && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="font-semibold text-slate-800">Strengths & Weaknesses</div>
                  {analyticsOverview.strengths_and_weaknesses.insufficient_data ? (
                    <p className="text-slate-500">
                      Insufficient submission history yet. Attempt at least 3 problems for reliable insights.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {analyticsOverview.strengths_and_weaknesses.strongest_categories?.map((c) => (
                        <span key={c.category_name} className="px-2.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-medium">
                          Strong: {c.category_name} ({c.success_rate}%)
                        </span>
                      ))}
                      {analyticsOverview.strengths_and_weaknesses.weakest_categories?.map((c) => (
                        <span key={c.category_name} className="px-2.5 py-0.5 rounded bg-rose-100 text-rose-800 font-medium">
                          Needs Focus: {c.category_name} ({c.success_rate}%)
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {Array.isArray(analyticsTrends?.timeline) && analyticsTrends.timeline.length > 0 && (
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-slate-700">Activity Timeline ({analyticsTrends.timeline.length} active days)</div>
                  <div className="flex flex-wrap gap-1.5">
                    {analyticsTrends.timeline.slice(-10).map((t) => (
                      <span key={t.date} className="px-2 py-1 rounded bg-sky-50 text-sky-800 border border-sky-100">
                        {t.date}: {t.submissions} sub ({t.success_rate}%)
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {Array.isArray(analyticsLanguages?.languages) && analyticsLanguages.languages.length > 0 && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {analyticsLanguages.languages.map((l) => (
                    <span
                      key={l.language}
                      className="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-medium"
                    >
                      {l.display_name}: {l.total_submissions} runs · {l.success_rate}%
                    </span>
                  ))}
                </div>
              )}

              {Array.isArray(analyticsRecs?.recommendations) && analyticsRecs.recommendations.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs font-semibold text-slate-700 mb-2">
                    Recommended Practice ({analyticsRecs.target_difficulty})
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {analyticsRecs.recommendations.slice(0, 4).map((rec) => (
                      <button
                        key={rec.problem_id}
                        type="button"
                        onClick={() => navigate(`/dashboard/student/preparation/coding-library/${rec.problem_id}`)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs text-emerald-900 text-left"
                      >
                        <span className="font-semibold">{rec.title}</span>{" "}
                        <span className="text-emerald-700">({rec.difficulty})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <FiSearch className="absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                setPage(1);
                loadLibrary();
              }
            }}
            placeholder="Search by title or problem ID..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
          />
        </div>
        <select
          value={difficulty}
          onChange={(e) => {
            setDifficulty(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        >
          <option value="">All Difficulties</option>
          {PROBLEM_DIFFICULTIES.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <select
          value={categoryId}
          onChange={(e) => {
            setCategoryId(e.target.value);
            setTopicId("");
            setSubtopicId("");
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        >
          <option value="">All Categories</option>
          {categories.filter((c) => c.type === "CATEGORY").map((c) => (
            <option key={c._id} value={c._id}>{c.name}</option>
          ))}
        </select>
        <select
          value={topicId}
          onChange={(e) => {
            setTopicId(e.target.value);
            setSubtopicId("");
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        >
          <option value="">All Topics</option>
          {categories
            .filter((c) => c.type === "TOPIC" && (!categoryId || String(c.parent_category_id) === String(categoryId)))
            .map((t) => (
              <option key={t._id} value={t._id}>{t.name}</option>
            ))}
        </select>
        <select
          value={subtopicId}
          onChange={(e) => {
            setSubtopicId(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        >
          <option value="">All Subtopics</option>
          {categories
            .filter((c) => c.type === "SUBTOPIC" && (!topicId || String(c.parent_category_id) === String(topicId)))
            .map((s) => (
              <option key={s._id} value={s._id}>{s.name}</option>
            ))}
        </select>
        <input
          type="text"
          value={tag}
          onChange={(e) => setTag(e.target.value)}
          placeholder="Tag..."
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm w-28"
        />
        <select
          value={language}
          onChange={(e) => {
            setLanguage(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        >
          <option value="">All Languages</option>
          {CODING_LANGUAGE_OPTIONS.map((l) => (
            <option key={l.value} value={l.value}>{l.label}</option>
          ))}
        </select>
        <select
          value={completionStatus}
          onChange={(e) => {
            setCompletionStatus(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        >
          <option value="">All Status</option>
          <option value="SOLVED">Solved</option>
          <option value="ATTEMPTED">Attempted</option>
          <option value="UNSOLVED">Unsolved</option>
        </select>
        <select
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
        >
          <option value="updatedAt">Recently Updated</option>
          <option value="createdAt">Newest</option>
          <option value="title">Title (A-Z)</option>
          <option value="difficulty">Difficulty</option>
        </select>
        <button
          type="button"
          onClick={() => {
            setPage(1);
            loadLibrary();
          }}
          className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold"
        >
          Filter
        </button>
        <button
          type="button"
          onClick={clearFilters}
          className="px-3 py-2 rounded-lg border border-slate-300 text-slate-600 text-sm font-semibold"
        >
          Clear
        </button>
      </div>

      {/* Problem List */}
      {loading ? (
        <div className="py-12 text-center text-slate-500">Loading coding problems...</div>
      ) : problems.length === 0 ? (
        <div className="py-12 text-center bg-white rounded-2xl border border-dashed border-slate-300 text-slate-500">
          No published coding problems match your filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {problems.map((p) => (
            <div
              key={p._id}
              onClick={() => navigate(`/dashboard/student/preparation/coding-library/${p._id}`)}
              className="bg-white rounded-2xl border border-slate-200 p-5 hover:border-indigo-300 hover:shadow-md transition cursor-pointer flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className={`px-2.5 py-0.5 rounded-full text-xs border font-semibold ${getDifficultyBadgeClass(p.difficulty)}`}>
                    {p.difficulty}
                  </span>
                  {p.completion_status === "SOLVED" && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600">
                      <FiCheckCircle /> Solved
                    </span>
                  )}
                </div>
                <h3 className="font-bold text-slate-900 text-base mb-1">{p.title}</h3>
                <p className="text-xs text-slate-500 line-clamp-2 mb-3">{p.description}</p>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {p.category_name && (
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-xs font-medium">
                      {p.category_name}
                    </span>
                  )}
                  {p.topic_name && (
                    <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 text-xs font-medium">
                      {p.topic_name}
                    </span>
                  )}
                  {p.subtopic && (
                    <span className="px-2 py-0.5 rounded bg-violet-50 text-violet-700 text-xs font-medium">
                      {p.subtopic}
                    </span>
                  )}
                  {(p.tags || []).slice(0, 3).map((tag) => (
                    <span key={tag} className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-xs">
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>{(p.supported_languages || []).join(", ")}</span>
                <span className="inline-flex items-center gap-1 text-indigo-600 font-semibold">
                  Solve <FiArrowRight />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {pagination.total_pages > 1 && (
        <div className="flex items-center justify-between text-sm text-slate-600">
          <span>
            Page {pagination.page} of {pagination.total_pages} ({pagination.total} problems)
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded border border-slate-300 disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= pagination.total_pages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded border border-slate-300 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentCodingLibrary;
