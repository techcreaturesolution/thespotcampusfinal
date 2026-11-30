import React, { useEffect, useState } from "react";
import { FiClock, FiX } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { getJobStatusBadgeMeta } from "../../utils/jobLifecycle";

const JobLifecycleModal = ({ isOpen, onClose, jobId, jobTitle }) => {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [readiness, setReadiness] = useState(null);
  const [reviewDetail, setReviewDetail] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen || !jobId) return;
    let active = true;
    setLoading(true);
    setError("");
    setReadiness(null);
    setReviewDetail(null);
    customFetch
      .get(`/jobs/${jobId}/lifecycle`)
      .then(async (res) => {
        if (!active) return;
        setData(res.data);
        const [rRes, revRes] = await Promise.all([
          res.data?.lifecycle_status === "DRAFT"
            ? customFetch.get(`/jobs/${jobId}/readiness`).catch(() => null)
            : Promise.resolve(null),
          customFetch.get(`/jobs/${jobId}/review`).catch(() => null),
        ]);
        if (active && rRes?.data) setReadiness(rRes.data);
        if (active && revRes?.data?.review) setReviewDetail(revRes.data.review);
      })
      .catch((err) => {
        if (active) setError(err?.response?.data?.error || "Failed to load lifecycle history");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, jobId]);

  if (!isOpen) return null;

  const badge = getJobStatusBadgeMeta(data?.lifecycle_status);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <FiClock className="w-4 h-4 text-indigo-600" />
              Job Lifecycle & Audit History
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">{jobTitle || "Job Opening"}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <FiX className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4">
          {loading && <p className="text-sm text-slate-500">Loading lifecycle history...</p>}
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {data && !loading && (
            <>
              <div className="flex flex-wrap items-center gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 text-xs">
                <span className="font-bold text-slate-600">Current Status:</span>
                <span className={`px-2.5 py-0.5 rounded-full font-bold border ${badge.className}`}>
                  {badge.label}
                </span>
                <span className="text-slate-500 font-semibold">
                  Version: v{data.lifecycle_version || 1}
                </span>
                {data.closure_reason && (
                  <span className="text-slate-600 font-semibold">
                    Reason: {data.closure_reason}
                  </span>
                )}
              </div>

              {readiness && (
                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-1">
                  <div className="font-bold text-amber-900">
                    Draft Readiness: {readiness.completenessPercent}%{" "}
                    {readiness.ready ? "(Ready for approval submission)" : "(Incomplete)"}
                  </div>
                  {(readiness.missingFields || []).length > 0 && (
                    <div className="text-amber-800">
                      Missing required fields: {readiness.missingFields.join(", ")}
                    </div>
                  )}
                </div>
              )}

              {reviewDetail && (reviewDetail.review_decision || (reviewDetail.review_history || []).length > 0) && (
                <div className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 text-xs space-y-1.5">
                  <div className="font-bold text-sky-900 flex flex-wrap items-center gap-2">
                    <span>Latest Review Decision: {reviewDetail.review_decision || "Pending"}</span>
                    {reviewDetail.reviewed_at && (
                      <span className="text-[11px] font-medium text-sky-700">
                        ({new Date(reviewDetail.reviewed_at).toLocaleString()})
                      </span>
                    )}
                  </div>
                  {reviewDetail.review_comment && (
                    <div className="text-sky-800">Reviewer Comment: {reviewDetail.review_comment}</div>
                  )}
                  {reviewDetail.change_request_reason && (
                    <div className="text-amber-800 font-semibold">
                      Change Request / Rejection Reason: {reviewDetail.change_request_reason}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
                  Transition Timeline
                </h4>
                {(data.history || []).length === 0 ? (
                  <p className="text-xs text-slate-400 italic">No recorded transitions yet.</p>
                ) : (
                  data.history.map((entry, idx) => (
                    <div
                      key={entry._id || idx}
                      className="p-3 rounded-xl border border-slate-100 bg-white shadow-sm flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">
                          {entry.action} ({entry.from_status || "NEW"} → {entry.to_status})
                        </span>
                        <span className="text-slate-400 font-medium">
                          {entry.changed_at ? new Date(entry.changed_at).toLocaleString() : ""}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap gap-3">
                        <span>Actor Role: {entry.actor_role || "System"}</span>
                        {entry.reason && <span>Reason: {entry.reason}</span>}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default JobLifecycleModal;
