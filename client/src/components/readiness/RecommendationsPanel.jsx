import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheck, FiCompass, FiRefreshCw } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const RecommendationsPanel = ({ userRole = "College", studentId = null }) => {
  const isStudent = userRole === "Student";
  const [recs, setRecs] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");

  const loadData = async () => {
    try {
      const qs = new URLSearchParams();
      if (categoryFilter) qs.set("category", categoryFilter);
      if (priorityFilter) qs.set("priority", priorityFilter);

      if (isStudent) {
        const { data } = await customFetch.get(`/readiness/recommendations/my?${qs.toString()}`);
        setRecs(data?.recommendations || []);
      } else {
        const anRes = await customFetch.get("/readiness/recommendations/analytics").catch(() => ({ data: null }));
        setAnalytics(anRes.data?.analytics || null);
        if (studentId) {
          const { data } = await customFetch.get(`/readiness/recommendations/students/${studentId}?${qs.toString()}`);
          setRecs(data?.recommendations || []);
        }
      }
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStudent, studentId, categoryFilter, priorityFilter]);

  const handleStatusChange = async (recId, status) => {
    try {
      await customFetch.patch(`/readiness/recommendations/${recId}/status`, { status });
      toast.success(`Recommendation marked ${status}`);
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to update status");
    }
  };

  const handleVerify = async (recId) => {
    try {
      await customFetch.post(`/readiness/recommendations/${recId}/verify`, {});
      toast.success("Improvement verification updated");
      await loadData();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Verification failed");
    }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <FiCompass className="text-indigo-600" /> Improvement Recommendations
        </h4>
        <div className="flex items-center gap-2">
          <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="border border-slate-200 rounded-lg px-2 py-1 bg-white">
            <option value="">All Categories</option>
            {["APTITUDE", "CODING", "TECHNICAL", "INTERVIEW", "TRAINING", "ACADEMIC"].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="border border-slate-200 rounded-lg px-2 py-1 bg-white">
            <option value="">All Priorities</option>
            {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>
      </div>

      {!isStudent && analytics && (
        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap gap-4">
          <span>Total Recommendations: <b>{analytics.total_recommendations}</b></span>
          <span>Critical: <b>{analytics.critical_recommendations}</b></span>
          <span>Verified Improved: <b>{analytics.verified_improved}</b></span>
          <span>Effectiveness: <b>{analytics.effectiveness_rate}%</b></span>
        </div>
      )}

      {recs.length === 0 ? (
        <p className="text-slate-500">
          Personalized improvement activities appear here based on readiness weaknesses and skill gaps.
        </p>
      ) : (
        <div className="space-y-2">
          {recs.map((r) => (
            <div key={r._id || r.dedup_key} className="p-3 rounded-xl border border-slate-200 bg-white space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900">{r.title}</span>
                <div className="flex items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${r.priority === "CRITICAL" ? "bg-rose-100 text-rose-700" : r.priority === "HIGH" ? "bg-amber-100 text-amber-700" : "bg-indigo-50 text-indigo-700"}`}>
                    {r.priority}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-semibold">
                    {r.status}
                  </span>
                </div>
              </div>
              <p className="text-slate-600">{r.reason} — <b>{r.recommended_action}</b></p>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>Resource: {r.resource_title || r.resource_type} · Verification: <b>{r.verification_status}</b></span>
                {isStudent && r._id && (
                  <div className="flex items-center gap-2">
                    {r.status === "GENERATED" && (
                      <button type="button" onClick={() => handleStatusChange(r._id, "ACCEPTED")} className="text-emerald-600 font-semibold hover:underline inline-flex items-center gap-0.5">
                        <FiCheck /> Accept
                      </button>
                    )}
                    {["ACCEPTED", "ASSIGNED", "IN_PROGRESS"].includes(r.status) && (
                      <button type="button" onClick={() => handleStatusChange(r._id, "COMPLETED")} className="text-indigo-600 font-semibold hover:underline">
                        Mark Completed
                      </button>
                    )}
                    {r.status === "COMPLETED" && (
                      <button type="button" onClick={() => handleVerify(r._id)} className="text-amber-600 font-semibold hover:underline inline-flex items-center gap-0.5">
                        <FiRefreshCw /> Verify Improvement
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default RecommendationsPanel;
