import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import { FiClock, FiDownload, FiRefreshCw } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const StudentAiHistory = () => {
  const [items, setItems] = useState([]);
  const [featureFilter, setFeatureFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("newest");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, total_pages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadHistory = async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams({ page: String(page), limit: "15", sort: sortOrder });
      if (featureFilter) qs.set("feature_key", featureFilter);
      const { data } = await customFetch.get(`/ai-history/me?${qs.toString()}`);
      setItems(data?.items || []);
      setPagination(data?.pagination || { page: 1, total_pages: 1, total: 0 });
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load AI History");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [featureFilter, sortOrder, page]);

  const handleExport = async () => {
    try {
      const res = await customFetch.post("/ai-history/export", {}, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = "my-ai-history.csv";
      a.click();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to export AI usage history");
    }
  };

  if (loading) {
    return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading AI Response & Usage History...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadHistory} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiClock className="text-indigo-600" /> AI Response & Usage History
          </h1>
          <p className="text-slate-500">Unified history across Career Assistant, Resume Analysis, Mock Interviews, and AI Usage.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={featureFilter} onChange={(e) => { setPage(1); setFeatureFilter(e.target.value); }} className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
            <option value="">All AI Features</option>
            <option value="S14_01_CAREER_ASSISTANT">AI Career Assistant</option>
            <option value="S14_02_RESUME_ANALYSIS">Resume Analysis</option>
            <option value="S14_03_RESUME_FEEDBACK">Resume Feedback</option>
            <option value="S14_06_MOCK_INTERVIEW">AI Mock Interview</option>
            <option value="S14_07_INTERVIEW_FEEDBACK">Interview Feedback</option>
          </select>
          <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
          </select>
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold">
            <FiDownload /> Export CSV
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-slate-500">
          No AI interaction history found.
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
          {items.map((it) => (
            <div key={`${it.feature_key}_${it.record_id}`} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900">{it.title}</div>
                <div className="text-slate-500">
                  {it.feature_key} · {it.status} · {new Date(it.created_at).toLocaleString()}
                </div>
              </div>
              <Link to={it.target_url} className="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold">
                Open
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-slate-500">Total records: {pagination.total}</span>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-50">Prev</button>
          <span>Page {pagination.page} of {pagination.total_pages}</span>
          <button type="button" disabled={page >= pagination.total_pages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-50">Next</button>
        </div>
      </div>
    </div>
  );
};

export default StudentAiHistory;
