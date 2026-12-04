import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function CompanyMockTemplateManager() {
  const [templates, setTemplates] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [selectedDetail, setSelectedDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Create form
  const [templateName, setTemplateName] = useState("");
  const [templateCode, setTemplateCode] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [jobRole, setJobRole] = useState("");
  const [difficultyLevel, setDifficultyLevel] = useState("mixed");
  const [totalQuestions, setTotalQuestions] = useState(30);
  const [totalMarks, setTotalMarks] = useState(30);
  const [totalDuration, setTotalDuration] = useState(45);
  const [negativeMarking, setNegativeMarking] = useState(false);

  // Schedule modal / inline form
  const [scheduleStart, setScheduleStart] = useState("");
  const [scheduleEnd, setScheduleEnd] = useState("");

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());

      const [tplRes, anaRes, compRes] = await Promise.allSettled([
        customFetch.get(`/company-mock-templates?${params.toString()}`),
        customFetch.get("/company-mock-templates/analytics"),
        customFetch.get("/companies?limit=100"),
      ]);
      if (tplRes.status === "fulfilled") {
        setTemplates(tplRes.value.data?.templates || []);
      }
      if (anaRes.status === "fulfilled") {
        setAnalytics(anaRes.value.data?.analytics || null);
      }
      if (compRes.status === "fulfilled") {
        setCompanies(compRes.value.data?.companies || compRes.value.data?.data || []);
      }
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load company mock templates");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function handleCreateTemplate(e) {
    e.preventDefault();
    setError("");
    try {
      await customFetch.post("/company-mock-templates", {
        template_name: templateName,
        template_code: templateCode,
        company_id: companyId,
        job_role: jobRole,
        difficulty_level: difficultyLevel,
        total_questions: Number(totalQuestions),
        total_marks: Number(totalMarks),
        total_duration_minutes: Number(totalDuration),
        negative_marking: negativeMarking,
      });
      setTemplateName("");
      setTemplateCode("");
      setJobRole("");
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to create company mock template");
    }
  }

  async function handleAction(templateId, action) {
    setError("");
    try {
      await customFetch.post(`/company-mock-templates/${templateId}/${action}`);
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.msg || `Failed to ${action} template`);
    }
  }

  async function handleViewDetails(templateId) {
    try {
      const { data } = await customFetch.get(`/company-mock-templates/${templateId}`);
      setSelectedDetail(data);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load template details");
    }
  }

  async function handleScheduleMock(e) {
    e.preventDefault();
    if (!selectedDetail?.template?._id || !scheduleStart || !scheduleEnd) return;
    try {
      await customFetch.post(
        `/company-mock-templates/${selectedDetail.template._id}/schedule`,
        { start_at: scheduleStart, end_at: scheduleEnd },
      );
      setScheduleStart("");
      setScheduleEnd("");
      await loadAll();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to schedule company mock");
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Company-Specific Mock Templates</h2>
          <p className="text-xs text-slate-500">
            Configure company recruitment mock patterns, sections, versions, and scheduled mocks
          </p>
        </div>
        {analytics && (
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span>Templates: {analytics.total_templates}</span>
            <span>Total Attempts: {analytics.total_attempts}</span>
          </div>
        )}
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Create Form */}
      <form
        onSubmit={handleCreateTemplate}
        className="mb-6 grid grid-cols-1 gap-3 rounded-lg border border-slate-100 bg-slate-50 p-4 md:grid-cols-4"
      >
        <input
          type="text"
          required
          placeholder="Template Name (e.g. TCS NQT Mock)"
          value={templateName}
          onChange={(e) => setTemplateName(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          required
          placeholder="Code (e.g. TCS_NQT_01)"
          value={templateCode}
          onChange={(e) => setTemplateCode(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        {companies.length > 0 ? (
          <select
            required
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
          >
            <option value="">Select Company</option>
            {companies.map((c) => (
              <option key={c._id} value={c._id}>
                {c.display_name || c.company_name}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            required
            placeholder="Company ID"
            value={companyId}
            onChange={(e) => setCompanyId(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
          />
        )}
        <input
          type="text"
          placeholder="Job Role (e.g. Ninja / Digital)"
          value={jobRole}
          onChange={(e) => setJobRole(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <select
          value={difficultyLevel}
          onChange={(e) => setDifficultyLevel(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        >
          <option value="mixed">Mixed Difficulty</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <input
          type="number"
          min={1}
          value={totalQuestions}
          onChange={(e) => setTotalQuestions(e.target.value)}
          placeholder="Questions"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="number"
          min={1}
          value={totalMarks}
          onChange={(e) => setTotalMarks(e.target.value)}
          placeholder="Total Marks"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="number"
          min={1}
          value={totalDuration}
          onChange={(e) => setTotalDuration(e.target.value)}
          placeholder="Duration (min)"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={negativeMarking}
            onChange={(e) => setNegativeMarking(e.target.checked)}
          />
          Negative Marking
        </label>
        <div className="md:col-span-3 flex items-center gap-2">
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            Create Template
          </button>
        </div>
      </form>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          type="text"
          placeholder="Search company or template..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="PUBLISHED">Published</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <button
          type="button"
          onClick={loadAll}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500">Loading company mock templates...</p>
      ) : templates.length === 0 ? (
        <p className="text-xs text-slate-500">No company mock templates created yet.</p>
      ) : (
        <div className="space-y-3">
          {templates.map((tpl) => (
            <div
              key={tpl._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">
                    {tpl.company_name} — {tpl.template_name}
                  </span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {tpl.status} (v{tpl.current_version || 1})
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Code: {tpl.template_code} | Role: {tpl.job_role || "General"} |{" "}
                  {tpl.total_questions} Qs · {tpl.total_marks} Marks · {tpl.total_duration_minutes}m
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAction(tpl._id, "generate")}
                  className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs text-indigo-700 hover:bg-indigo-100"
                >
                  Generate Mock
                </button>
                {tpl.status === "DRAFT" && (
                  <button
                    type="button"
                    onClick={() => handleAction(tpl._id, "publish")}
                    className="rounded bg-emerald-600 px-2.5 py-1 text-xs text-white hover:bg-emerald-700"
                  >
                    Publish
                  </button>
                )}
                {tpl.status !== "ARCHIVED" && (
                  <button
                    type="button"
                    onClick={() => handleAction(tpl._id, "archive")}
                    className="rounded bg-amber-600 px-2.5 py-1 text-xs text-white hover:bg-amber-700"
                  >
                    Archive
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleAction(tpl._id, "duplicate")}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => handleViewDetails(tpl._id)}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Versions / Schedule
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedDetail?.template && (
        <div className="mt-5 rounded-lg border border-indigo-100 bg-indigo-50/40 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              {selectedDetail.template.template_name} — Versions ({selectedDetail.versions?.length || 1})
            </h3>
            <button
              type="button"
              onClick={() => setSelectedDetail(null)}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          <form onSubmit={handleScheduleMock} className="mt-3 flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              required
              value={scheduleStart}
              onChange={(e) => setScheduleStart(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <input
              type="datetime-local"
              required
              value={scheduleEnd}
              onChange={(e) => setScheduleEnd(e.target.value)}
              className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Schedule Company Mock
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
