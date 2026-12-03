import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";
import { getJoiningStatusBadgeClass } from "../../utils/joiningStatus";

function fmtDate(val) {
  if (!val) return "Not scheduled";
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? "Not scheduled" : d.toLocaleDateString();
}

export default function StudentJoiningPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reportingId, setReportingId] = useState("");
  const [error, setError] = useState("");

  async function loadJoining() {
    setLoading(true);
    setError("");
    try {
      const { data } = await customFetch.get("/offers/student/my/joining");
      setItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load joining status");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadJoining();
  }, []);

  async function handleReportJoining(offerId) {
    if (reportingId) return;
    setReportingId(offerId);
    setError("");
    try {
      await customFetch.post(`/offers/${offerId}/joining-status/student-report`, {
        note: "Reported joining via student portal",
      });
      await loadJoining();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to report joining");
    } finally {
      setReportingId("");
    }
  }

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Joining Status</h1>
        <p className="text-sm text-slate-600">
          Track expected joining dates, reporting status, and official TPO verification per offer.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Loading your joining details...</div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-500">
          No offers found yet.
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const j = item.joining_status;
            return (
              <div
                key={item.offer_id}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {item.company_name} — {item.job_title}
                    </div>
                    <div className="text-xs text-slate-500">
                      Offer {item.offer_number} • Offer Status: {item.offer_status}
                    </div>
                  </div>
                  {item.joining_eligible ? (
                    <span
                      className={`text-xs px-2.5 py-1 rounded-full font-medium ${getJoiningStatusBadgeClass(
                        j?.status || "NOT_STARTED",
                      )}`}
                    >
                      {j?.status || "NOT_STARTED"}
                    </span>
                  ) : (
                    <span className="text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
                      No joining lifecycle ({item.offer_status})
                    </span>
                  )}
                </div>

                {item.joining_eligible && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm bg-slate-50 rounded-lg p-3">
                    <div>
                      <div className="text-xs text-slate-500">Expected Joining</div>
                      <div className="font-medium">{fmtDate(j?.expected_joining_date)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Actual Joining</div>
                      <div className="font-medium">{fmtDate(j?.joining_date)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500">Verification</div>
                      <div className="font-medium">
                        {j?.verified
                          ? "Officially Verified"
                          : j?.student_reported_joined
                            ? "Student Reported (Pending TPO Verification)"
                            : "Not Verified Yet"}
                      </div>
                    </div>
                  </div>
                )}

                {item.joining_eligible &&
                  !j?.verified &&
                  !j?.student_reported_joined &&
                  !["NOT_JOINED", "CANCELLED"].includes(j?.status) && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={reportingId === item.offer_id}
                        onClick={() => handleReportJoining(item.offer_id)}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium disabled:opacity-50"
                      >
                        {reportingId === item.offer_id
                          ? "Submitting..."
                          : "Report That I Have Joined"}
                      </button>
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
