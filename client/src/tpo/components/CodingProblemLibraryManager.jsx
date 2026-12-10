import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  FiArchive,
  FiClock,
  FiCode,
  FiEdit2,
  FiEye,
  FiFolderPlus,
  FiPlus,
  FiSearch,
  FiUploadCloud,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { CODING_LANGUAGE_OPTIONS } from "../../utils/codingRound";
import {
  PROBLEM_DIFFICULTIES,
  buildProblemSlug,
  getDifficultyBadgeClass,
  getStatusBadgeClass,
  validateProblemForm,
} from "../../utils/codingProblemLibrary";

const EMPTY_FORM = {
  title: "",
  slug: "",
  description: "",
  statement: "",
  input_format: "",
  output_format: "",
  constraints: "",
  sample_input: "",
  sample_output: "",
  sample_explanation: "",
  difficulty: "Medium",
  category_id: "",
  category_name: "",
  topic_id: "",
  topic_name: "",
  subtopic: "",
  supported_languages: ["python", "javascript", "cpp", "java", "c"],
  expected_time_complexity: "",
  expected_space_complexity: "",
  tagsText: "",
  hintsText: "",
  editorialSummary: "",
  editorialApproach: "",
  editorialVisible: false,
  scope: "INSTITUTE",
};

const CodingProblemLibraryManager = ({ userRole = "TPO" }) => {
  const [stats, setStats] = useState(null);
  const [problems, setProblems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [execHealth, setExecHealth] = useState(null);
  const [execMetrics, setExecMetrics] = useState(null);
  const [hiddenSecStatus, setHiddenSecStatus] = useState(null);
  const [subStats, setSubStats] = useState(null);
  const [resultAnalytics, setResultAnalytics] = useState(null);
  const [roleOverview, setRoleOverview] = useState(null);
  const [submissionsList, setSubmissionsList] = useState([]);
  const [subFilters, setSubFilters] = useState({
    verdict: "",
    language: "",
    submission_type: "",
    search: "",
  });
  const [subLoading, setSubLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pagination, setPagination] = useState({ page: 1, total_pages: 1, total: 0 });

  // Filters
  const [search, setSearch] = useState("");
  const [difficultyFilter, setDifficultyFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [page, setPage] = useState(1);

  // Modals / Drawers
  const [activeTab, setActiveTab] = useState("problems"); // problems | categories | languages
  const [showEditor, setShowEditor] = useState(false);
  const [editingProblem, setEditingProblem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // Test cases & starter code & history modal
  const [detailModal, setDetailModal] = useState(null); // { mode: 'testcases'|'starter'|'history'|'preview', problem }
  const [testCases, setTestCases] = useState([]);
  const [tcForm, setTcForm] = useState({
    type: "SAMPLE",
    input: "",
    expected_output: "",
    explanation: "",
    weight: 1,
    order: 1,
  });
  const [starterLang, setStarterLang] = useState("python");
  const [starterForm, setStarterForm] = useState({
    starter_code: "",
    function_signature: "",
    class_or_method_name: "",
    import_statements: "",
  });
  const [historyItems, setHistoryItems] = useState([]);

  // Category & Difficulty configuration
  const [difficulties, setDifficulties] = useState([]);
  const [catForm, setCatForm] = useState({
    name: "",
    type: "CATEGORY",
    parent_category_id: "",
    icon: "code",
    description: "",
  });

  const loadAll = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: "10" });
      if (search.trim()) params.set("search", search.trim());
      if (difficultyFilter) params.set("difficulty", difficultyFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (categoryFilter) params.set("category_id", categoryFilter);

      const [statsRes, probRes, catRes, langRes, diffRes, healthRes, metricsRes, hiddenRes] = await Promise.all([
        customFetch.get("/coding-problems/stats"),
        customFetch.get(`/coding-problems?${params.toString()}`),
        customFetch.get("/coding-problems/categories?include_counts=true"),
        customFetch.get("/coding-problems/languages"),
        customFetch.get("/coding-problems/difficulties"),
        customFetch.get("/coding-problems/execution/health").catch(() => null),
        customFetch.get("/coding-problems/execution/metrics").catch(() => null),
        customFetch.get("/coding-problems/security/hidden-status").catch(() => null),
      ]);
      setStats(statsRes.data);
      setProblems(probRes.data?.problems || []);
      setPagination(probRes.data?.pagination || { page: 1, total_pages: 1, total: 0 });
      setCategories(catRes.data?.categories || []);
      setLanguages(langRes.data?.languages || []);
      setDifficulties(diffRes.data?.difficulties || []);
      if (healthRes?.data) setExecHealth(healthRes.data);
      if (metricsRes?.data) setExecMetrics(metricsRes.data);
      if (hiddenRes?.data) setHiddenSecStatus(hiddenRes.data);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to load coding library");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, difficultyFilter, statusFilter, categoryFilter]);

  const loadSubmissions = async (filters = subFilters) => {
    setSubLoading(true);
    try {
      const params = new URLSearchParams();
      if (filters.verdict) params.set("verdict", filters.verdict);
      if (filters.language) params.set("language", filters.language);
      if (filters.submission_type) params.set("submission_type", filters.submission_type);
      if (filters.search) params.set("search", filters.search);
      params.set("limit", "50");

      const overviewEndpoint =
        userRole === "Admin"
          ? "/coding-problems/analytics/admin/overview"
          : userRole === "Faculty" || userRole === "Evaluator"
            ? "/coding-problems/analytics/faculty/overview"
            : "/coding-problems/analytics/tpo/overview";
      const [listRes, statsRes, analyticsRes, ovRes] = await Promise.all([
        customFetch.get(`/coding-problems/submissions/list?${params.toString()}`),
        customFetch.get("/coding-problems/submissions/stats"),
        customFetch.get("/coding-problems/results/analytics").catch(() => null),
        customFetch.get(overviewEndpoint).catch(() => null),
      ]);
      setSubmissionsList(listRes.data?.submissions || []);
      setSubStats(statsRes.data || null);
      if (analyticsRes?.data) setResultAnalytics(analyticsRes.data);
      if (ovRes?.data) setRoleOverview(ovRes.data);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to load submissions");
    } finally {
      setSubLoading(false);
    }
  };

  const handleExportSubmissions = async () => {
    try {
      const { data } = await customFetch.get("/coding-problems/results/export?format=csv");
      const content = data?.csv || JSON.stringify(data, null, 2);
      const mime = data?.csv ? "text/csv" : "application/json";
      const ext = data?.csv ? "csv" : "json";
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `coding-results-report-${new Date().toISOString().slice(0, 10)}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${data?.total_rows || 0} coding results`);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to export result report");
    }
  };

  const handleReEvaluateSubmission = async (subId) => {
    try {
      await customFetch.post(`/coding-problems/submissions/${subId}/re-evaluate`, {
        reason: "Admin/TPO manual re-evaluation",
      });
      toast.success("Submission re-evaluated");
      loadSubmissions();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to re-evaluate submission");
    }
  };

  const openCreateModal = () => {
    setEditingProblem(null);
    setForm({
      ...EMPTY_FORM,
      scope: userRole === "Admin" ? "GLOBAL" : "INSTITUTE",
    });
    setShowEditor(true);
  };

  const openEditModal = async (prob) => {
    try {
      const { data } = await customFetch.get(`/coding-problems/${prob._id}`);
      const p = data.problem;
      setEditingProblem(p);
      setForm({
        title: p.title || "",
        slug: p.slug || "",
        description: p.description || "",
        statement: p.statement || "",
        input_format: p.input_format || "",
        output_format: p.output_format || "",
        constraints: p.constraints || "",
        sample_input: p.sample_input || "",
        sample_output: p.sample_output || "",
        sample_explanation: p.sample_explanation || "",
        difficulty: p.difficulty || "Medium",
        category_id: p.category_id || "",
        category_name: p.category_name || "",
        topic_id: p.topic_id || "",
        topic_name: p.topic_name || "",
        subtopic: p.subtopic || "",
        supported_languages: p.supported_languages || ["python"],
        expected_time_complexity: p.expected_time_complexity || "",
        expected_space_complexity: p.expected_space_complexity || "",
        tagsText: (p.tags || []).join(", "),
        hintsText: (p.hints || []).map((h) => h.text).join("\n"),
        editorialSummary: p.editorial?.summary || "",
        editorialApproach: p.editorial?.approach || "",
        editorialVisible: Boolean(p.editorial?.is_visible_to_students),
        scope: p.scope || "INSTITUTE",
      });
      setShowEditor(true);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Unable to load problem details");
    }
  };

  const handleSaveProblem = async (e) => {
    e.preventDefault();
    const check = validateProblemForm(form);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    setSaving(true);
    try {
      const selectedCat = categories.find((c) => c._id === form.category_id);
      const selectedTopic = categories.find((c) => c._id === form.topic_id);

      const payload = {
        title: form.title.trim(),
        slug: check.slug,
        description: form.description.trim(),
        statement: form.statement.trim(),
        input_format: form.input_format.trim(),
        output_format: form.output_format.trim(),
        constraints: form.constraints.trim(),
        sample_input: form.sample_input,
        sample_output: form.sample_output,
        sample_explanation: form.sample_explanation.trim(),
        difficulty: form.difficulty,
        category_id: form.category_id || null,
        category_name: selectedCat?.name || form.category_name || "",
        topic_id: form.topic_id || null,
        topic_name: selectedTopic?.name || form.topic_name || "",
        subtopic: form.subtopic.trim(),
        supported_languages: form.supported_languages,
        expected_time_complexity: form.expected_time_complexity.trim(),
        expected_space_complexity: form.expected_space_complexity.trim(),
        tags: form.tagsText
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
        hints: form.hintsText
          .split("\n")
          .map((h, i) => ({ text: h.trim(), order: i + 1, is_visible_to_students: true }))
          .filter((h) => h.text),
        editorial: {
          summary: form.editorialSummary.trim(),
          approach: form.editorialApproach.trim(),
          is_visible_to_students: form.editorialVisible,
        },
        scope: form.scope,
      };

      if (editingProblem) {
        await customFetch.patch(`/coding-problems/${editingProblem._id}`, payload);
        toast.success("Coding problem updated");
      } else {
        await customFetch.post("/coding-problems", payload);
        toast.success("Coding problem created");
      }
      setShowEditor(false);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to save problem");
    } finally {
      setSaving(false);
    }
  };

  const handleStatusAction = async (prob, action) => {
    try {
      await customFetch.post(`/coding-problems/${prob._id}/${action}`);
      toast.success(`Problem ${action}ed`);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || `Unable to ${action} problem`);
    }
  };

  const openDetailModal = async (mode, prob) => {
    try {
      const { data } = await customFetch.get(`/coding-problems/${prob._id}`);
      const full = data.problem;
      setDetailModal({ mode, problem: full });

      if (mode === "testcases") {
        setTestCases(full.test_cases || []);
        setTcForm({
          type: "SAMPLE",
          input: "",
          expected_output: "",
          explanation: "",
          weight: 1,
          order: (full.test_cases?.length || 0) + 1,
        });
      } else if (mode === "starter") {
        const firstLang = full.supported_languages?.[0] || "python";
        setStarterLang(firstLang);
        const existing = (full.starter_code || []).find((s) => s.language === firstLang);
        setStarterForm({
          starter_code: existing?.starter_code || "",
          function_signature: existing?.function_signature || "",
          class_or_method_name: existing?.class_or_method_name || "",
          import_statements: existing?.import_statements || "",
        });
      } else if (mode === "history") {
        const histRes = await customFetch.get(`/coding-problems/${prob._id}/history`);
        setHistoryItems(histRes.data?.versions || []);
      } else if (mode === "preview") {
        const prevRes = await customFetch.get(`/coding-problems/${prob._id}/preview`);
        setDetailModal({
          mode: "preview",
          problem: prevRes.data?.preview || full,
          validation: prevRes.data?.validation || null,
        });
      }
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to load details");
    }
  };

  const handleAddTestCase = async (e) => {
    e.preventDefault();
    if (!detailModal?.problem?._id) return;
    try {
      await customFetch.post(`/coding-problems/${detailModal.problem._id}/test-cases`, tcForm);
      toast.success("Test case added");
      openDetailModal("testcases", detailModal.problem);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to add test case");
    }
  };

  const handleToggleTestCase = async (tc) => {
    try {
      await customFetch.patch(
        `/coding-problems/${detailModal.problem._id}/test-cases/${tc._id}`,
        { is_active: !tc.is_active }
      );
      openDetailModal("testcases", detailModal.problem);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to update test case");
    }
  };

  const handleSaveStarterCode = async (e) => {
    e.preventDefault();
    try {
      await customFetch.put(`/coding-problems/${detailModal.problem._id}/starter-code`, {
        language: starterLang,
        ...starterForm,
      });
      toast.success(`Starter code saved for ${starterLang}`);
      openDetailModal("starter", detailModal.problem);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to save starter code");
    }
  };

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    if (!catForm.name.trim()) return;
    try {
      await customFetch.post("/coding-problems/categories", {
        ...catForm,
        parent_category_id: catForm.type === "CATEGORY" ? null : catForm.parent_category_id || null,
        scope: userRole === "Admin" ? "GLOBAL" : "INSTITUTE",
      });
      toast.success(`${catForm.type} created`);
      setCatForm({ name: "", type: "CATEGORY", parent_category_id: "", icon: "code", description: "" });
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to create classification");
    }
  };

  const handleToggleCategory = async (cat) => {
    try {
      if (cat.is_active) {
        const { data } = await customFetch.get(`/coding-problems/categories/${cat._id}`);
        const affected = data?.category?.affected_problem_count || 0;
        if (affected > 0) {
          const ok = window.confirm(
            `Deactivating "${cat.name}" affects ${affected} existing problem(s). Historical problems and attempts will be preserved. Continue?`
          );
          if (!ok) return;
        }
      }
      await customFetch.patch(`/coding-problems/categories/${cat._id}`, {
        is_active: !cat.is_active,
      });
      toast.success(`${cat.name} ${cat.is_active ? "deactivated" : "activated"}`);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Cannot modify category");
    }
  };

  const handleToggleDifficulty = async (diff) => {
    try {
      await customFetch.put(`/coding-problems/difficulties/${diff.slug}`, {
        is_active: !diff.is_active,
      });
      toast.success(`${diff.name} updated`);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to update difficulty");
    }
  };

  const handleToggleLanguage = async (langObj) => {
    try {
      await customFetch.put(`/coding-problems/languages/${langObj.language}`, {
        is_active: !langObj.is_active,
      });
      toast.success(`${langObj.display_name} updated`);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to update language");
    }
  };

  const handleSetDefaultLanguage = async (langObj) => {
    try {
      await customFetch.post(`/coding-problems/languages/${langObj.language}/default`);
      toast.success(`${langObj.display_name} set as global default`);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to set default language");
    }
  };

  const handleDeleteLanguage = async (langObj) => {
    const ok = window.confirm(
      `Attempt safe delete of "${langObj.display_name}"? Referenced languages cannot be deleted.`
    );
    if (!ok) return;
    try {
      await customFetch.delete(`/coding-problems/languages/${langObj.language}`);
      toast.success(`${langObj.display_name} removed`);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Cannot delete referenced language; deactivate instead.");
    }
  };

  const handleSyncProviderLanguages = async () => {
    try {
      const { data } = await customFetch.post("/coding-problems/languages/sync");
      toast.success(`Synced ${data.synced_count} supported languages`);
      loadAll();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to sync provider languages");
    }
  };

  const toggleLanguageInForm = (langVal) => {
    setForm((prev) => {
      const has = prev.supported_languages.includes(langVal);
      return {
        ...prev,
        supported_languages: has
          ? prev.supported_languages.filter((l) => l !== langVal)
          : [...prev.supported_languages, langVal],
      };
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mt-6">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FiCode className="text-indigo-600" />
            Coding Problem Library (S11-01)
          </h2>
          <p className="text-sm text-slate-500">
            Create, categorize, version, and publish coding problems with public/hidden test cases and starter code.
          </p>
          {(execHealth || execMetrics) && (
            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs">
              {execHealth && (
                <span
                  className={`px-2 py-0.5 rounded-full font-semibold ${
                    execHealth.healthy ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                  }`}
                >
                  Sandbox: {execHealth.healthy ? `Healthy (${execHealth.provider})` : "Unconfigured"}
                </span>
              )}
              {execMetrics && (
                <span className="text-slate-500">
                  Exec Jobs: {execMetrics.total_jobs} (Done: {execMetrics.completed_jobs}, Failed: {execMetrics.failed_jobs}, Avg: {execMetrics.avg_provider_response_ms}ms)
                </span>
              )}
              {hiddenSecStatus && (
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium">
                  Missing Hidden Tests: {hiddenSecStatus.problems_missing_hidden_tests}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("problems")}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
              activeTab === "problems" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Problems
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("categories")}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
              activeTab === "categories" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Categories & Topics
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("languages")}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
              activeTab === "languages" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Languages
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("difficulties")}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
              activeTab === "difficulties" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Difficulties
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab("submissions");
              loadSubmissions();
            }}
            className={`px-3 py-1.5 rounded-lg text-sm font-semibold ${
              activeTab === "submissions" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Submissions
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
          >
            <FiPlus /> New Problem
          </button>
        </div>
      </div>

      {/* Stats Summary */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs text-slate-500 font-medium">Total Problems</div>
            <div className="text-2xl font-bold text-slate-900">{stats.total_problems}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-xs text-emerald-700 font-medium">Published</div>
            <div className="text-2xl font-bold text-emerald-800">{stats.published_problems}</div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-xs text-amber-700 font-medium">Draft</div>
            <div className="text-2xl font-bold text-amber-800">{stats.draft_problems}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-100 border border-slate-200">
            <div className="text-xs text-slate-600 font-medium">Archived</div>
            <div className="text-2xl font-bold text-slate-700">{stats.archived_problems}</div>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-xs text-indigo-700 font-medium">Difficulty Split</div>
            <div className="text-xs font-semibold text-indigo-900 mt-1">
              E: {stats.difficulty_distribution?.Easy || 0} | M:{" "}
              {stats.difficulty_distribution?.Medium || 0} | H:{" "}
              {stats.difficulty_distribution?.Hard || 0}
            </div>
            <div className="text-[11px] text-indigo-600 mt-1">
              Cats: {stats.active_categories || 0}/{stats.total_categories || 0} · Topics: {stats.total_topics || 0} · Unclassified: {stats.unclassified_count || 0}
            </div>
          </div>
        </div>
      )}

      {/* TAB: PROBLEMS */}
      {activeTab === "problems" && (
        <>
          <div className="flex flex-wrap gap-3 mb-4">
            <div className="relative flex-1 min-w-[200px]">
              <FiSearch className="absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    setPage(1);
                    loadAll();
                  }
                }}
                placeholder="Search by title or slug..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <select
              value={difficultyFilter}
              onChange={(e) => {
                setDifficultyFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
            >
              <option value="">All Difficulties</option>
              {PROBLEM_DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
            >
              <option value="">All Statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
            >
              <option value="">All Categories</option>
              {categories.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setPage(1);
                loadAll();
              }}
              className="px-4 py-2 rounded-lg bg-slate-800 text-white text-sm font-semibold"
            >
              Search
            </button>
          </div>

          {loading ? (
            <div className="py-8 text-center text-slate-500 text-sm">Loading coding problems...</div>
          ) : problems.length === 0 ? (
            <div className="py-10 text-center border border-dashed border-slate-300 rounded-xl text-slate-500 text-sm">
              No coding problems found. Click "New Problem" to create one.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 text-xs uppercase">
                    <th className="py-2.5 px-3">Title & Slug</th>
                    <th className="py-2.5 px-3">Difficulty</th>
                    <th className="py-2.5 px-3">Category / Topic</th>
                    <th className="py-2.5 px-3">Scope</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Ver</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {problems.map((p) => (
                    <tr key={p._id} className="hover:bg-slate-50">
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">{p.title}</div>
                        <div className="text-xs text-slate-500">{p.slug}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs border font-semibold ${getDifficultyBadgeClass(p.difficulty)}`}>
                          {p.difficulty}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        {p.category_name || "—"} {p.topic_name ? `/ ${p.topic_name}` : ""}
                      </td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-medium">
                          {p.scope}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs border font-semibold ${getStatusBadgeClass(p.status)}`}>
                          {p.status}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-slate-500">v{p.current_version || 1}</td>
                      <td className="py-3 px-3">
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            title="Edit Problem"
                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                          >
                            <FiEdit2 />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDetailModal("testcases", p)}
                            title="Manage Test Cases"
                            className="px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold"
                          >
                            Tests
                          </button>
                          <button
                            type="button"
                            onClick={() => openDetailModal("starter", p)}
                            title="Starter Code"
                            className="px-2 py-1 rounded bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-semibold"
                          >
                            Starter
                          </button>
                          <button
                            type="button"
                            onClick={() => openDetailModal("history", p)}
                            title="Version History"
                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                          >
                            <FiClock />
                          </button>
                          <button
                            type="button"
                            onClick={() => openDetailModal("preview", p)}
                            title="Preview"
                            className="p-1.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700"
                          >
                            <FiEye />
                          </button>
                          {p.status !== "PUBLISHED" ? (
                            <button
                              type="button"
                              onClick={() => handleStatusAction(p, "publish")}
                              title="Publish"
                              className="p-1.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                            >
                              <FiUploadCloud />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleStatusAction(p, "unpublish")}
                              title="Unpublish"
                              className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-700 text-xs font-semibold"
                            >
                              Draft
                            </button>
                          )}
                          {p.status !== "ARCHIVED" && (
                            <button
                              type="button"
                              onClick={() => handleStatusAction(p, "archive")}
                              title="Archive"
                              className="p-1.5 rounded bg-rose-50 hover:bg-rose-100 text-rose-700"
                            >
                              <FiArchive />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {pagination.total_pages > 1 && (
            <div className="flex items-center justify-between mt-4 text-sm text-slate-600">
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
        </>
      )}

      {/* TAB: CATEGORIES & TOPICS */}
      {activeTab === "categories" && (
        <div className="space-y-4">
          <form onSubmit={handleCreateCategory} className="flex flex-wrap gap-2 items-end bg-slate-50 p-4 rounded-xl border border-slate-200">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Name</label>
              <input
                type="text"
                value={catForm.name}
                onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g., Segment Trees"
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
              <select
                value={catForm.type}
                onChange={(e) => setCatForm((f) => ({ ...f, type: e.target.value, parent_category_id: "" }))}
                className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
              >
                <option value="CATEGORY">Category</option>
                <option value="TOPIC">Topic</option>
                <option value="SUBTOPIC">Subtopic</option>
              </select>
            </div>
            {catForm.type !== "CATEGORY" && (
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  {catForm.type === "TOPIC" ? "Parent Category *" : "Parent Topic *"}
                </label>
                <select
                  value={catForm.parent_category_id}
                  onChange={(e) => setCatForm((f) => ({ ...f, parent_category_id: e.target.value }))}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                >
                  <option value="">Select Parent</option>
                  {categories
                    .filter((c) => c.type === (catForm.type === "TOPIC" ? "CATEGORY" : "TOPIC"))
                    .map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-semibold text-slate-600 mb-1">Description</label>
              <input
                type="text"
                value={catForm.description}
                onChange={(e) => setCatForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Optional description"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold"
            >
              <FiFolderPlus /> Add
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {categories.map((cat) => (
              <div
                key={cat._id}
                className="p-3 rounded-xl border border-slate-200 flex items-center justify-between"
              >
                <div>
                  <div className="font-semibold text-slate-900 text-sm">{cat.name}</div>
                  <div className="text-xs text-slate-500">
                    {cat.type} • {cat.scope} • {cat.problem_count ?? 0} problems
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleCategory(cat)}
                  className={`px-2.5 py-1 rounded text-xs font-semibold ${
                    cat.is_active
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {cat.is_active ? "Active" : "Inactive"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: SUBMISSIONS */}
      {activeTab === "submissions" && (
        <div className="space-y-4">
          {subStats && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Total Submissions</div>
                <div className="text-xl font-bold text-slate-900">{subStats.total_submissions}</div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-xs text-emerald-700">Accepted</div>
                <div className="text-xl font-bold text-emerald-800">
                  {subStats.accepted_count} ({subStats.acceptance_rate}%)
                </div>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="text-xs text-indigo-700">Avg Score</div>
                <div className="text-xl font-bold text-indigo-900">{subStats.avg_score}</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-xs text-amber-700">Avg Runtime</div>
                <div className="text-xl font-bold text-amber-900">{subStats.avg_runtime_ms} ms</div>
              </div>
            </div>
          )}

          {resultAnalytics && Array.isArray(resultAnalytics.difficulty_wise) && resultAnalytics.difficulty_wise.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {resultAnalytics.difficulty_wise.map((d) => (
                <span
                  key={d.difficulty}
                  className="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-medium"
                >
                  {d.difficulty}: {d.attempt_count} attempts · {d.success_rate}% accepted · Avg {d.average_score}
                </span>
              ))}
            </div>
          )}

          {roleOverview && (
            <div className="flex flex-wrap gap-2 text-xs text-slate-700">
              <span className="px-3 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-medium">
                Unique Solved: {roleOverview.summary?.unique_problems_solved ?? 0}
              </span>
              {Array.isArray(roleOverview.batch_comparison) &&
                roleOverview.batch_comparison.map((b) => (
                  <span key={b.batch} className="px-3 py-1 rounded-lg bg-slate-100 font-medium">
                    Batch {b.batch}: {b.active_students} students · {b.success_rate}%
                  </span>
                ))}
              {Array.isArray(roleOverview.students_needing_practice) &&
                roleOverview.students_needing_practice.length > 0 && (
                  <span className="px-3 py-1 rounded-lg bg-amber-50 text-amber-800 font-medium">
                    Needs Practice: {roleOverview.students_needing_practice.length} student(s)
                  </span>
                )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Search code / verdict..."
              value={subFilters.search}
              onChange={(e) => setSubFilters((f) => ({ ...f, search: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm"
            />
            <select
              value={subFilters.verdict}
              onChange={(e) => setSubFilters((f) => ({ ...f, verdict: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm"
            >
              <option value="">All Verdicts</option>
              <option value="ACCEPTED">Accepted</option>
              <option value="WRONG_ANSWER">Wrong Answer</option>
              <option value="COMPILATION_ERROR">Compilation Error</option>
              <option value="RUNTIME_ERROR">Runtime Error</option>
              <option value="TIME_LIMIT_EXCEEDED">TLE</option>
            </select>
            <select
              value={subFilters.submission_type}
              onChange={(e) => setSubFilters((f) => ({ ...f, submission_type: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm"
            >
              <option value="">All Contexts</option>
              <option value="PRACTICE">Practice</option>
              <option value="ASSESSMENT">Assessment</option>
              <option value="RECRUITMENT_ROUND">Recruitment Round</option>
            </select>
            <button
              type="button"
              onClick={() => loadSubmissions(subFilters)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold"
            >
              Filter
            </button>
            <button
              type="button"
              onClick={handleExportSubmissions}
              className="ml-auto px-3 py-1.5 rounded-lg bg-slate-800 text-white text-sm font-semibold"
            >
              Export Report
            </button>
          </div>

          {subLoading ? (
            <div className="text-sm text-slate-500 py-6 text-center">Loading submissions...</div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase">
                  <tr>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Lang</th>
                    <th className="px-3 py-2">Verdict</th>
                    <th className="px-3 py-2">Score</th>
                    <th className="px-3 py-2">Tests</th>
                    <th className="px-3 py-2">Runtime</th>
                    <th className="px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {submissionsList.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="px-3 py-6 text-center text-slate-500">
                        No submissions found matching filters.
                      </td>
                    </tr>
                  ) : (
                    submissionsList.map((s) => (
                      <tr key={s._id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                          {s.submission_code || s._id?.slice(-6)}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{s.submission_type}</td>
                        <td className="px-3 py-2 uppercase font-semibold">{s.language}</td>
                        <td className="px-3 py-2 font-bold">{s.verdict}</td>
                        <td className="px-3 py-2">
                          {s.score}/{s.max_score}
                        </td>
                        <td className="px-3 py-2">
                          {s.passed_test_cases}/{s.total_test_cases}
                        </td>
                        <td className="px-3 py-2">{s.runtime_ms} ms</td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => handleReEvaluateSubmission(s._id)}
                            className="px-2 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold hover:bg-indigo-100"
                          >
                            Re-evaluate
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB: DIFFICULTIES */}
      {activeTab === "difficulties" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {difficulties.map((diff) => (
            <div key={diff.slug} className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <div className="font-bold text-slate-900">{diff.name}</div>
                  <div className="text-xs text-slate-500">Order #{diff.display_order}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleDifficulty(diff)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                    diff.is_active ? "bg-emerald-600 text-white" : "bg-slate-300 text-slate-700"
                  }`}
                >
                  {diff.is_active ? "Active" : "Inactive"}
                </button>
              </div>
              <p className="text-xs text-slate-600">{diff.description}</p>
            </div>
          ))}
        </div>
      )}

      {/* TAB: LANGUAGES */}
      {activeTab === "languages" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-xs text-slate-500">
              Configured languages mapped to the isolated execution provider.
            </div>
            <button
              type="button"
              onClick={handleSyncProviderLanguages}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
            >
              Sync Provider Languages
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {languages.map((lang) => (
              <div key={lang.language} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 flex items-center gap-2">
                      {lang.display_name}
                      {lang.is_default && (
                        <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 text-[10px] font-bold uppercase">
                          Default
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      ID: {lang.language} · Ver: {lang.version || "—"} · Ext: {lang.file_extension || ".txt"} · Provider: {lang.provider_language_id || lang.language}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!lang.is_default && lang.is_active && (
                      <button
                        type="button"
                        onClick={() => handleSetDefaultLanguage(lang)}
                        className="px-2 py-1 rounded bg-indigo-50 text-indigo-700 text-xs font-semibold"
                      >
                        Set Default
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleLanguage(lang)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                        lang.is_active
                          ? "bg-emerald-600 text-white"
                          : "bg-slate-300 text-slate-700"
                      }`}
                    >
                      {lang.is_active ? "Active" : "Inactive"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteLanguage(lang)}
                      className="px-2 py-1 rounded bg-rose-50 text-rose-700 text-xs font-semibold"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                <pre className="text-xs bg-white p-2 rounded border border-slate-200 overflow-x-auto text-slate-700">
                  {lang.default_starter_code}
                </pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB: SUBMISSIONS */}
      {activeTab === "submissions" && (
        <div className="space-y-4">
          {subStats && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Total Submissions</div>
                <div className="text-xl font-bold text-slate-900">{subStats.total_submissions}</div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-xs text-emerald-700">Accepted</div>
                <div className="text-xl font-bold text-emerald-800">
                  {subStats.accepted_count} ({subStats.acceptance_rate}%)
                </div>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="text-xs text-indigo-700">Avg Score</div>
                <div className="text-xl font-bold text-indigo-900">{subStats.avg_score}</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-xs text-amber-700">Avg Runtime</div>
                <div className="text-xl font-bold text-amber-900">{subStats.avg_runtime_ms} ms</div>
              </div>
            </div>
          )}

          {resultAnalytics && Array.isArray(resultAnalytics.difficulty_wise) && resultAnalytics.difficulty_wise.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs">
              {resultAnalytics.difficulty_wise.map((d) => (
                <span
                  key={d.difficulty}
                  className="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-800 font-medium"
                >
                  {d.difficulty}: {d.attempt_count} attempts · {d.success_rate}% accepted · Avg {d.average_score}
                </span>
              ))}
            </div>
          )}

          {roleOverview && (
            <div className="flex flex-wrap gap-2 text-xs text-slate-700">
              <span className="px-3 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-medium">
                Unique Solved: {roleOverview.summary?.unique_problems_solved ?? 0}
              </span>
              {Array.isArray(roleOverview.batch_comparison) &&
                roleOverview.batch_comparison.map((b) => (
                  <span key={b.batch} className="px-3 py-1 rounded-lg bg-slate-100 font-medium">
                    Batch {b.batch}: {b.active_students} students · {b.success_rate}%
                  </span>
                ))}
              {Array.isArray(roleOverview.students_needing_practice) &&
                roleOverview.students_needing_practice.length > 0 && (
                  <span className="px-3 py-1 rounded-lg bg-amber-50 text-amber-800 font-medium">
                    Needs Practice: {roleOverview.students_needing_practice.length} student(s)
                  </span>
                )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Search code / verdict..."
              value={subFilters.search}
              onChange={(e) => setSubFilters((f) => ({ ...f, search: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm"
            />
            <select
              value={subFilters.verdict}
              onChange={(e) => setSubFilters((f) => ({ ...f, verdict: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm"
            >
              <option value="">All Verdicts</option>
              <option value="ACCEPTED">Accepted</option>
              <option value="WRONG_ANSWER">Wrong Answer</option>
              <option value="COMPILATION_ERROR">Compilation Error</option>
              <option value="RUNTIME_ERROR">Runtime Error</option>
              <option value="TIME_LIMIT_EXCEEDED">TLE</option>
            </select>
            <select
              value={subFilters.submission_type}
              onChange={(e) => setSubFilters((f) => ({ ...f, submission_type: e.target.value }))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-sm"
            >
              <option value="">All Contexts</option>
              <option value="PRACTICE">Practice</option>
              <option value="ASSESSMENT">Assessment</option>
              <option value="RECRUITMENT_ROUND">Recruitment Round</option>
            </select>
            <button
              type="button"
              onClick={() => loadSubmissions(subFilters)}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-sm font-semibold"
            >
              Filter
            </button>
            <button
              type="button"
              onClick={handleExportSubmissions}
              className="ml-auto px-3 py-1.5 rounded-lg bg-slate-800 text-white text-sm font-semibold"
            >
              Export Report
            </button>
          </div>

          {subLoading ? (
            <div className="text-sm text-slate-500 py-6 text-center">Loading submissions...</div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase">
                  <tr>
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Type</th>
                    <th className="px-3 py-2">Lang</th>
                    <th className="px-3 py-2">Verdict</th>
                    <th className="px-3 py-2">Score</th>
                    <th className="px-3 py-2">Tests</th>
                    <th className="px-3 py-2">Runtime</th>
                    <th className="px-3 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {submissionsList.length === 0 ? (
                    <tr>
                      <td colSpan="8" className="px-3 py-6 text-center text-slate-500">
                        No submissions found matching filters.
                      </td>
                    </tr>
                  ) : (
                    submissionsList.map((s) => (
                      <tr key={s._id} className="hover:bg-slate-50">
                        <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                          {s.submission_code || s._id?.slice(-6)}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{s.submission_type}</td>
                        <td className="px-3 py-2 uppercase font-semibold">{s.language}</td>
                        <td className="px-3 py-2 font-bold">{s.verdict}</td>
                        <td className="px-3 py-2">
                          {s.score}/{s.max_score}
                        </td>
                        <td className="px-3 py-2">
                          {s.passed_test_cases}/{s.total_test_cases}
                        </td>
                        <td className="px-3 py-2">{s.runtime_ms} ms</td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            onClick={() => handleReEvaluateSubmission(s._id)}
                            className="px-2 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold hover:bg-indigo-100"
                          >
                            Re-evaluate
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* CREATE / EDIT PROBLEM MODAL */}
      {showEditor && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-slate-900 mb-4">
              {editingProblem ? "Edit Coding Problem" : "Create Coding Problem"}
            </h3>
            <form onSubmit={handleSaveProblem} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Title *</label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => {
                      const title = e.target.value;
                      setForm((f) => ({
                        ...f,
                        title,
                        slug: editingProblem ? f.slug : buildProblemSlug(title),
                      }));
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Unique Slug *</label>
                  <input
                    type="text"
                    value={form.slug}
                    onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Short Description *</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Problem Statement *</label>
                <textarea
                  rows={4}
                  value={form.statement}
                  onChange={(e) => setForm((f) => ({ ...f, statement: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  required
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Difficulty</label>
                  <select
                    value={form.difficulty}
                    onChange={(e) => setForm((f) => ({ ...f, difficulty: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    {PROBLEM_DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                  <select
                    value={form.category_id}
                    onChange={(e) => setForm((f) => ({ ...f, category_id: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    <option value="">Select Category</option>
                    {categories.filter((c) => c.type === "CATEGORY").map((c) => (
                      <option key={c._id} value={c._id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Subtopic</label>
                  <input
                    type="text"
                    value={form.subtopic}
                    onChange={(e) => setForm((f) => ({ ...f, subtopic: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Input Format</label>
                  <textarea
                    rows={2}
                    value={form.input_format}
                    onChange={(e) => setForm((f) => ({ ...f, input_format: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Output Format</label>
                  <textarea
                    rows={2}
                    value={form.output_format}
                    onChange={(e) => setForm((f) => ({ ...f, output_format: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Constraints</label>
                <input
                  type="text"
                  value={form.constraints}
                  onChange={(e) => setForm((f) => ({ ...f, constraints: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Supported Languages *</label>
                <div className="flex flex-wrap gap-2">
                  {CODING_LANGUAGE_OPTIONS.map((opt) => (
                    <label key={opt.value} className="inline-flex items-center gap-1.5 text-sm bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={form.supported_languages.includes(opt.value)}
                        onChange={() => toggleLanguageInForm(opt.value)}
                      />
                      {opt.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Tags (comma separated)</label>
                  <input
                    type="text"
                    value={form.tagsText}
                    onChange={(e) => setForm((f) => ({ ...f, tagsText: e.target.value }))}
                    placeholder="two-pointers, interview, array"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Expected Time / Space Complexity</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.expected_time_complexity}
                      onChange={(e) => setForm((f) => ({ ...f, expected_time_complexity: e.target.value }))}
                      placeholder="O(n)"
                      className="w-1/2 px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                    <input
                      type="text"
                      value={form.expected_space_complexity}
                      onChange={(e) => setForm((f) => ({ ...f, expected_space_complexity: e.target.value }))}
                      placeholder="O(1)"
                      className="w-1/2 px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? "Saving..." : editingProblem ? "Save Changes" : "Create Problem"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DETAIL MODAL (TEST CASES / STARTER CODE / HISTORY / PREVIEW) */}
      {detailModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-3xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-slate-900">
                {detailModal.problem.title} —{" "}
                {detailModal.mode === "testcases"
                  ? "Test Cases"
                  : detailModal.mode === "starter"
                    ? "Starter Code"
                    : detailModal.mode === "history"
                      ? "Version History"
                      : "Problem Preview"}
              </h3>
              <button
                type="button"
                onClick={() => setDetailModal(null)}
                className="px-3 py-1 rounded bg-slate-100 text-sm font-semibold"
              >
                Close
              </button>
            </div>

            {detailModal.mode === "testcases" && (
              <div className="space-y-4">
                <form onSubmit={handleAddTestCase} className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-200">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Type</label>
                    <select
                      value={tcForm.type}
                      onChange={(e) => setTcForm((f) => ({ ...f, type: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                    >
                      <option value="SAMPLE">SAMPLE (Visible)</option>
                      <option value="PUBLIC">PUBLIC (Visible)</option>
                      <option value="HIDDEN">HIDDEN (Private)</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <div className="w-1/2">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Weight</label>
                      <input
                        type="number"
                        min={0}
                        value={tcForm.weight}
                        onChange={(e) => setTcForm((f) => ({ ...f, weight: Number(e.target.value) }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                    <div className="w-1/2">
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Order</label>
                      <input
                        type="number"
                        min={1}
                        value={tcForm.order}
                        onChange={(e) => setTcForm((f) => ({ ...f, order: Number(e.target.value) }))}
                        className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Input</label>
                    <textarea
                      rows={2}
                      value={tcForm.input}
                      onChange={(e) => setTcForm((f) => ({ ...f, input: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Expected Output *</label>
                    <textarea
                      rows={2}
                      value={tcForm.expected_output}
                      onChange={(e) => setTcForm((f) => ({ ...f, expected_output: e.target.value }))}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                      required
                    />
                  </div>
                  <div className="md:col-span-2 flex justify-end">
                    <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold">
                      Add Test Case
                    </button>
                  </div>
                </form>

                <div className="space-y-2">
                  {testCases.map((tc) => (
                    <div key={tc._id} className="p-3 rounded-lg border border-slate-200 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold mr-2">{tc.type}</span>
                        <span className="text-slate-500">Order #{tc.order} • Weight {tc.weight}</span>
                        <div className="font-mono text-slate-700 mt-1">
                          In: {tc.input || "(empty)"} | Out: {tc.expected_output}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleTestCase(tc)}
                        className={`px-2.5 py-1 rounded font-semibold ${
                          tc.is_active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {tc.is_active ? "Active" : "Inactive"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailModal.mode === "starter" && (
              <form onSubmit={handleSaveStarterCode} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Language</label>
                  <select
                    value={starterLang}
                    onChange={(e) => {
                      const lang = e.target.value;
                      setStarterLang(lang);
                      const existing = (detailModal.problem.starter_code || []).find((s) => s.language === lang);
                      setStarterForm({
                        starter_code: existing?.starter_code || "",
                        function_signature: existing?.function_signature || "",
                        class_or_method_name: existing?.class_or_method_name || "",
                        import_statements: existing?.import_statements || "",
                      });
                    }}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  >
                    {(detailModal.problem.supported_languages || []).map((l) => (
                      <option key={l} value={l}>{l}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={starterForm.function_signature}
                    onChange={(e) => setStarterForm((f) => ({ ...f, function_signature: e.target.value }))}
                    placeholder="Function signature (e.g., def twoSum(nums, target):)"
                    className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                  <input
                    type="text"
                    value={starterForm.class_or_method_name}
                    onChange={(e) => setStarterForm((f) => ({ ...f, class_or_method_name: e.target.value }))}
                    placeholder="Class or method name"
                    className="px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                </div>
                <textarea
                  rows={2}
                  value={starterForm.import_statements}
                  onChange={(e) => setStarterForm((f) => ({ ...f, import_statements: e.target.value }))}
                  placeholder="Import statements"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                />
                <textarea
                  rows={6}
                  value={starterForm.starter_code}
                  onChange={(e) => setStarterForm((f) => ({ ...f, starter_code: e.target.value }))}
                  placeholder="Starter / boilerplate code"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm font-mono"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold">
                  Save Starter Code
                </button>
              </form>
            )}

            {detailModal.mode === "history" && (
              <div className="space-y-2">
                {historyItems.map((h) => (
                  <div key={h._id} className="p-3 rounded-lg border border-slate-200 text-sm">
                    <div className="font-semibold text-slate-900">
                      v{h.version_number} — {h.change_type}
                    </div>
                    <div className="text-xs text-slate-600">{h.change_summary}</div>
                    <div className="text-xs text-slate-400 mt-1">
                      {new Date(h.changed_at || h.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {detailModal.mode === "preview" && (
              <div className="space-y-3 text-sm">
                {detailModal.validation && !detailModal.validation.valid && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    Missing before publish: {(detailModal.validation.missing_fields || []).join(", ")}
                  </div>
                )}
                <div className="flex gap-2">
                  <span className={`px-2 py-0.5 rounded-full text-xs border font-semibold ${getDifficultyBadgeClass(detailModal.problem.difficulty)}`}>
                    {detailModal.problem.difficulty}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-xs border font-semibold ${getStatusBadgeClass(detailModal.problem.status)}`}>
                    {detailModal.problem.status}
                  </span>
                </div>
                <p className="text-slate-700 whitespace-pre-wrap">{detailModal.problem.statement}</p>
                {detailModal.problem.input_format && (
                  <div>
                    <div className="font-semibold text-slate-800">Input Format</div>
                    <p className="text-xs text-slate-600 whitespace-pre-wrap">{detailModal.problem.input_format}</p>
                  </div>
                )}
                {detailModal.problem.output_format && (
                  <div>
                    <div className="font-semibold text-slate-800">Output Format</div>
                    <p className="text-xs text-slate-600 whitespace-pre-wrap">{detailModal.problem.output_format}</p>
                  </div>
                )}
                {detailModal.problem.constraints && (
                  <div>
                    <div className="font-semibold text-slate-800">Constraints</div>
                    <pre className="text-xs bg-slate-50 p-2 rounded border border-slate-200">{detailModal.problem.constraints}</pre>
                  </div>
                )}
                {(detailModal.problem.samples || []).length > 0 && (
                  <div className="space-y-2">
                    <div className="font-semibold text-slate-800">Sample Examples</div>
                    {detailModal.problem.samples.map((ex, i) => (
                      <div key={ex._id || i} className="p-2 rounded bg-slate-50 border border-slate-200 text-xs font-mono">
                        <div className="font-bold font-sans">{ex.title || `Example ${i + 1}`}</div>
                        <div>In: {ex.input || "(empty)"}</div>
                        <div>Out: {ex.output}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default CodingProblemLibraryManager;
