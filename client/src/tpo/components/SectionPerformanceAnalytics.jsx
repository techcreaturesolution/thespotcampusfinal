import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

export default function SectionPerformanceAnalytics() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [batchFilter, setBatchFilter] = useState("");

  async function loadAnalytics() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (batchFilter.trim()) params.set("batch", batchFilter.trim());
      const res = await customFetch.get(`/section-performance/admin?${params.toString()}`);
      setData(res.data);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load institutional section performance");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Institutional Section-wise Performance
          </h2>
          <p className="text-xs text-slate-500">
            Aggregate section accuracy, average scores, and weakest areas across students
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            placeholder="Filter by batch..."
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={loadAnalytics}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            Apply
          </button>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-xs text-slate-500">Loading section performance analytics...</p>
      ) : !data || (data.section_analytics || []).length === 0 ? (
        <p className="text-xs text-slate-500">No section performance summaries recorded yet.</p>
      ) : (
        <div className="space-y-4">
          <div className="text-xs text-slate-600">
            Total Students in Scope: <span className="font-semibold">{data.total_students}</span>
          </div>
          <div className="space-y-2">
            {data.section_analytics.map((sec) => (
              <div key={sec.section_name} className="rounded-lg border border-slate-100 p-3 text-xs">
                <div className="flex items-center justify-between font-medium text-slate-800">
                  <span>{sec.section_name}</span>
                  <span>
                    Avg Accuracy: {sec.average_accuracy}% · Avg Score: {sec.average_section_percentage}%
                  </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full bg-indigo-600"
                    style={{ width: `${Math.min(100, sec.average_accuracy)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
