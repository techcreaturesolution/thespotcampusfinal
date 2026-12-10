import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiRefreshCw, FiSearch, FiShield } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

export default function AuditLogsPage() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const loadLogs = async (targetPage = page) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        limit: "25",
      });
      if (search.trim()) params.set("search", search.trim());
      if (category) params.set("event_category", category);

      const { data } = await customFetch.get(`/audit-logs?${params.toString()}`);
      setLogs(data?.logs || []);
      setTotal(data?.total || 0);
      setTotalPages(data?.totalPages || 1);
      setPage(data?.page || 1);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load audit logs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLogs(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FiShield className="text-indigo-600" /> Audit Logs ({total})
          </h1>
          <p className="text-slate-500">
            Immutable security, RBAC, eligibility, and placement activity trail.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadLogs(page)}
          className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white font-bold inline-flex items-center gap-1.5 hover:bg-slate-50"
        >
          <FiRefreshCw /> Refresh
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <FiSearch className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search action, target model, or actor role..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") loadLogs(1);
            }}
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300"
          />
        </div>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
        >
          <option value="">All Categories</option>
          <option value="SECURITY_AUDIT">SECURITY_AUDIT</option>
          <option value="OTHER">OTHER</option>
        </select>
        <button
          type="button"
          onClick={() => loadLogs(1)}
          className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold"
        >
          Search
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-slate-500">Loading audit logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-slate-500">No audit log entries found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-bold">Timestamp</th>
                  <th className="py-3 px-4 font-bold">Action</th>
                  <th className="py-3 px-4 font-bold">Actor Role</th>
                  <th className="py-3 px-4 font-bold">Target Model</th>
                  <th className="py-3 px-4 font-bold">Category</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((log) => (
                  <tr key={log._id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">
                      {log.createdAt ? new Date(log.createdAt).toLocaleString() : "—"}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-slate-900">{log.action}</td>
                    <td className="py-2.5 px-4 text-slate-700">{log.actor_role}</td>
                    <td className="py-2.5 px-4 text-slate-600">{log.target_model}</td>
                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                        {log.event_category || "OTHER"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => loadLogs(page - 1)}
                className="px-3 py-1 rounded-lg border border-slate-300 font-bold disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => loadLogs(page + 1)}
                className="px-3 py-1 rounded-lg border border-slate-300 font-bold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
