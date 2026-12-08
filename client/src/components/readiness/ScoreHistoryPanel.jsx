import React, { useEffect, useState } from "react";
import { FiClock, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const ScoreHistoryPanel = ({ userRole = "College", studentId = null }) => {
  const isStudent = userRole === "Student";
  const [timeline, setTimeline] = useState([]);
  const [analytics, setAnalytics] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        if (isStudent) {
          const { data } = await customFetch.get("/readiness/history/timeline");
          setTimeline(data?.timeline || []);
        } else {
          const anRes = await customFetch.get("/readiness/history/analytics").catch(() => ({ data: null }));
          setAnalytics(anRes.data?.analytics || null);
          if (studentId) {
            const { data } = await customFetch.get(`/readiness/history/students/${studentId}/timeline`);
            setTimeline(data?.timeline || []);
          }
        }
      } catch {
        // Non-blocking
      }
    };
    load();
  }, [isStudent, studentId]);

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <FiClock className="text-indigo-600" /> Score History & Tracking
        </h4>
      </div>

      {!isStudent && analytics && (
        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap gap-4">
          <span>Students Tracked: <b>{analytics.students_tracked}</b></span>
          <span>Avg Score: <b>{analytics.average_readiness_score}</b></span>
          <span className="text-emerald-700">Improved: <b>{analytics.improved_students}</b></span>
          <span className="text-rose-700">Declined: <b>{analytics.declined_students}</b></span>
        </div>
      )}

      {timeline.length === 0 ? (
        <p className="text-slate-500">
          Historical readiness snapshots and score-change trends appear here after calculations complete.
        </p>
      ) : (
        <div className="space-y-2">
          {timeline.slice(0, 8).map((snap, i) => (
            <div key={snap._id || i} className="p-2.5 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <FiTrendingUp className="text-indigo-600" />
                  {snap.overall_score !== null ? `${snap.overall_score} / 100` : "Insufficient Data"} ({snap.readiness_level})
                </div>
                <div className="text-slate-500">
                  {new Date(snap.calculated_at).toLocaleString()} · {snap.trigger_source} · Config v{snap.config_version || 1}
                  {snap.config_changed ? " (Config Changed)" : ""}
                </div>
              </div>
              <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${snap.change_status === "IMPROVED" ? "bg-emerald-100 text-emerald-700" : snap.change_status === "DECLINED" ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"}`}>
                {snap.change_status || "INITIAL"} {snap.score_delta ? `(${snap.score_delta > 0 ? "+" : ""}${snap.score_delta})` : ""}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ScoreHistoryPanel;
