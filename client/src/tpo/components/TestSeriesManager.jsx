import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

const UNLOCK_MODES = [
  { value: "ALL_IMMEDIATE", label: "All Tests Immediate" },
  { value: "SEQUENTIAL", label: "Sequential" },
  { value: "PREVIOUS_COMPLETED", label: "After Previous Completed" },
  { value: "PREVIOUS_PASSED", label: "After Previous Passed" },
  { value: "DATE_BASED", label: "Date-based" },
];

export default function TestSeriesManager() {
  const [seriesList, setSeriesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Create form
  const [title, setTitle] = useState("");
  const [seriesCode, setSeriesCode] = useState("");
  const [category, setCategory] = useState("");
  const [difficulty, setDifficulty] = useState("mixed");
  const [unlockMode, setUnlockMode] = useState("ALL_IMMEDIATE");
  const [passingPct, setPassingPct] = useState(40);
  const [maxAttempts, setMaxAttempts] = useState(1);

  // Selected series detail / test assignment / enrollment / analytics
  const [selectedSeries, setSelectedSeries] = useState(null);
  const [mockTestIdInput, setMockTestIdInput] = useState("");
  const [bulkDeptId, setBulkDeptId] = useState("");
  const [bulkBatch, setBulkBatch] = useState("");
  const [analytics, setAnalytics] = useState(null);

  async function loadSeries() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      const { data } = await customFetch.get(`/test-series?${params.toString()}`);
      setSeriesList(Array.isArray(data?.series) ? data.series : []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load test series");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadSeries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    try {
      await customFetch.post("/test-series", {
        title,
        series_code: seriesCode,
        category,
        difficulty,
        unlock_mode: unlockMode,
        passing_percentage: Number(passingPct),
        max_attempts: Number(maxAttempts),
      });
      setTitle("");
      setSeriesCode("");
      setCategory("");
      loadSeries();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to create test series");
    }
  }

  async function handleStatusAction(id, action) {
    try {
      await customFetch.post(`/test-series/${id}/${action}`);
      loadSeries();
      if (selectedSeries && String(selectedSeries._id) === String(id)) {
        const { data } = await customFetch.get(`/test-series/${id}`);
        setSelectedSeries(data?.series || null);
      }
    } catch (err) {
      setError(err?.response?.data?.msg || `Failed to ${action} test series`);
    }
  }

  async function handleDeleteDraft(id) {
    try {
      await customFetch.delete(`/test-series/${id}`);
      if (selectedSeries && String(selectedSeries._id) === String(id)) {
        setSelectedSeries(null);
      }
      loadSeries();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to delete test series");
    }
  }

  async function openDetails(id) {
    try {
      const [detailRes, analyticsRes] = await Promise.all([
        customFetch.get(`/test-series/${id}`),
        customFetch.get(`/test-series/${id}/analytics`),
      ]);
      setSelectedSeries(detailRes?.data?.series || null);
      setAnalytics(analyticsRes?.data?.analytics || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load series details");
    }
  }

  async function handleAddTest(e) {
    e.preventDefault();
    if (!selectedSeries || !mockTestIdInput.trim()) return;
    try {
      const { data } = await customFetch.post(
        `/test-series/${selectedSeries._id}/tests`,
        { mock_test_id: mockTestIdInput.trim() },
      );
      setSelectedSeries(data?.series || selectedSeries);
      setMockTestIdInput("");
      loadSeries();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to add test to series");
    }
  }

  async function handleRemoveTest(testItemId) {
    if (!selectedSeries) return;
    try {
      const { data } = await customFetch.delete(
        `/test-series/${selectedSeries._id}/tests/${testItemId}`,
      );
      setSelectedSeries(data?.series || selectedSeries);
      loadSeries();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to remove test");
    }
  }

  async function handleBulkEnroll(e) {
    e.preventDefault();
    if (!selectedSeries) return;
    try {
      await customFetch.post(`/test-series/${selectedSeries._id}/enroll/bulk`, {
        department_id: bulkDeptId.trim() || undefined,
        batch: bulkBatch.trim() || undefined,
      });
      openDetails(selectedSeries._id);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to bulk enroll students");
    }
  }

  return (
    <section
      aria-label="Test Series Management"
      className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Test Series Management (S10-02)
          </h2>
          <p className="text-xs text-slate-500">
            Create structured test series, sequence mock tests, configure unlock modes, enroll students &amp; track completion analytics.
          </p>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title or code..."
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
          >
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="PUBLISHED">Published</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <button
            type="button"
            onClick={loadSeries}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Search
          </button>
        </div>
      </div>

      {/* Create Form */}
      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 rounded-xl border border-slate-100 bg-slate-50 p-3"
      >
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Series Title"
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          required
          value={seriesCode}
          onChange={(e) => setSeriesCode(e.target.value)}
          placeholder="Unique Code (e.g. TS-2026)"
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          placeholder="Category"
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
        >
          <option value="mixed">Mixed</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <select
          value={unlockMode}
          onChange={(e) => setUnlockMode(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
        >
          {UNLOCK_MODES.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <div className="flex gap-1.5">
          <input
            type="number"
            min="0"
            max="100"
            value={passingPct}
            onChange={(e) => setPassingPct(e.target.value)}
            placeholder="Pass %"
            className="w-1/2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
          />
          <input
            type="number"
            min="1"
            value={maxAttempts}
            onChange={(e) => setMaxAttempts(e.target.value)}
            placeholder="Max Try"
            className="w-1/2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
        >
          Create Series
        </button>
      </form>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-4 text-center text-xs text-slate-500">Loading test series...</div>
      ) : seriesList.length === 0 ? (
        <div className="py-4 text-center text-xs text-slate-500">
          No test series found. Create one above to get started.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2 text-left">Code</th>
                <th className="px-3 py-2 text-left">Title</th>
                <th className="px-3 py-2 text-right">Tests</th>
                <th className="px-3 py-2 text-left">Unlock Mode</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {seriesList.map((s) => (
                <tr key={s._id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-mono font-semibold">{s.series_code}</td>
                  <td className="px-3 py-2 font-medium text-slate-900">{s.title}</td>
                  <td className="px-3 py-2 text-right">{s.total_tests ?? s.tests?.length ?? 0}</td>
                  <td className="px-3 py-2">{s.unlock_mode}</td>
                  <td className="px-3 py-2 font-semibold">{s.status}</td>
                  <td className="px-3 py-2 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => openDetails(s._id)}
                      className="text-indigo-600 font-semibold hover:underline"
                    >
                      Manage
                    </button>
                    {s.status !== "PUBLISHED" && (
                      <button
                        type="button"
                        onClick={() => handleStatusAction(s._id, "publish")}
                        className="text-emerald-600 font-semibold hover:underline"
                      >
                        Publish
                      </button>
                    )}
                    {s.status === "PUBLISHED" && (
                      <button
                        type="button"
                        onClick={() => handleStatusAction(s._id, "archive")}
                        className="text-amber-600 font-semibold hover:underline"
                      >
                        Archive
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleStatusAction(s._id, "duplicate")}
                      className="text-slate-600 font-semibold hover:underline"
                    >
                      Duplicate
                    </button>
                    {s.status === "DRAFT" && (
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(s._id)}
                        className="text-rose-600 font-semibold hover:underline"
                      >
                        Delete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selectedSeries && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/30 p-4 space-y-4 text-xs">
          <div className="flex justify-between items-center">
            <div className="font-bold text-slate-900">
              {selectedSeries.title} ({selectedSeries.series_code})
            </div>
            <button
              type="button"
              onClick={() => setSelectedSeries(null)}
              className="font-semibold text-slate-600"
            >
              Close
            </button>
          </div>

          {analytics && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="rounded bg-white p-2 border border-slate-200">Enrolled: <strong>{analytics.total_enrolled}</strong></div>
              <div className="rounded bg-white p-2 border border-slate-200">Active: <strong>{analytics.active_students}</strong></div>
              <div className="rounded bg-white p-2 border border-slate-200">Completed: <strong>{analytics.completed_students}</strong></div>
              <div className="rounded bg-white p-2 border border-slate-200">Completion Rate: <strong>{analytics.completion_rate}%</strong></div>
              <div className="rounded bg-white p-2 border border-slate-200">Avg Time: <strong>{analytics.average_completion_time_seconds}s</strong></div>
            </div>
          )}

          <form onSubmit={handleAddTest} className="flex gap-2">
            <input
              type="text"
              value={mockTestIdInput}
              onChange={(e) => setMockTestIdInput(e.target.value)}
              placeholder="Mock Test ID to add"
              className="flex-1 rounded border border-slate-200 bg-white px-3 py-1.5"
            />
            <button
              type="submit"
              className="rounded bg-indigo-600 px-3 py-1.5 font-semibold text-white"
            >
              Add Test
            </button>
          </form>

          <div className="space-y-1">
            {(selectedSeries.tests || []).map((t) => (
              <div
                key={t._id}
                className="flex justify-between items-center rounded bg-white px-3 py-1.5 border border-slate-200"
              >
                <span>
                  #{t.sequence} — MockTest: {String(t.mock_test_id || t.exam_id)} (Max Attempts: {t.max_attempts})
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveTest(t._id)}
                  className="text-rose-600 font-semibold"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleBulkEnroll} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={bulkDeptId}
              onChange={(e) => setBulkDeptId(e.target.value)}
              placeholder="Department ID (optional)"
              className="rounded border border-slate-200 bg-white px-3 py-1.5"
            />
            <input
              type="text"
              value={bulkBatch}
              onChange={(e) => setBulkBatch(e.target.value)}
              placeholder="Batch (optional)"
              className="rounded border border-slate-200 bg-white px-3 py-1.5"
            />
            <button
              type="submit"
              className="rounded bg-slate-900 px-3 py-1.5 font-semibold text-white"
            >
              Bulk Enroll Students
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
