import React, { useEffect, useState } from "react";
import { FiCheckCircle, FiClock } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const STATUS_LABELS = {
  APPLIED: "Applied",
  UNDER_REVIEW: "Under Review",
  SHORTLISTED: "Shortlisted",
  INTERVIEW: "Interview",
  SELECTED: "Selected",
  REJECTED: "Rejected",
  WITHDRAWN: "Withdrawn",
  ON_HOLD: "On Hold",
};

const ApplicationStatusTimeline = ({ applicationId }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);

  useEffect(() => {
    if (!applicationId) return;
    let active = true;
    setLoading(true);
    setError("");

    customFetch
      .get(`/application/${applicationId}/status-history`)
      .then((res) => {
        if (!active) return;
        setHistory(Array.isArray(res.data?.history) ? res.data.history : []);
      })
      .catch(() => {
        if (!active) return;
        setError("Unable to load application history right now.");
        setHistory([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applicationId]);

  if (loading) {
    return <p className="text-xs text-slate-500 py-2">Loading application history...</p>;
  }

  if (error) {
    return <p className="text-xs font-semibold text-rose-600 py-2">{error}</p>;
  }

  if (history.length === 0) {
    return <p className="text-xs text-slate-400 py-2">No status history available.</p>;
  }

  return (
    <div className="mt-3 pt-3 border-t border-slate-100 space-y-2.5">
      <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
        Application Status History
      </p>
      <div className="space-y-2">
        {history.map((entry, idx) => (
          <div
            key={entry.id || `${entry.newStatus}-${idx}`}
            className="flex items-start gap-2.5 text-xs bg-slate-50/70 rounded-xl p-2.5 border border-slate-100"
          >
            {entry.newStatus === "REJECTED" || entry.newStatus === "WITHDRAWN" ? (
              <FiClock className="w-3.5 h-3.5 text-amber-600 mt-0.5 shrink-0" />
            ) : (
              <FiCheckCircle className="w-3.5 h-3.5 text-emerald-600 mt-0.5 shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-slate-800">
                  {STATUS_LABELS[entry.newStatus] || entry.newStatus}
                </span>
                {entry.changedAt && (
                  <span className="text-[10px] text-slate-400">
                    {new Date(entry.changedAt).toLocaleString()}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                By: {entry.changedByRole || "SYSTEM"}
              </p>
              {(entry.reason || entry.comment) && (
                <p className="text-[11px] text-slate-600 mt-0.5">
                  Reason: {entry.reason || entry.comment}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default ApplicationStatusTimeline;
