import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";

export default function FeedbackDashboardPage() {
  const { examId } = useParams();
  const [feedbacks, setFeedbacks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadFeedbacks = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await customFetch.get(`/interview-feedback/round/${examId}/dashboard`);
      setFeedbacks(res.data?.feedbacks || []);
    } catch (err) {
      setError(err?.response?.data?.error || err?.message || "Failed to load feedback dashboard");
    } finally {
      setLoading(false);
    }
  }, [examId]);

  useEffect(() => {
    loadFeedbacks();
  }, [loadFeedbacks]);

  const handleReview = async (feedbackId, status) => {
    try {
      await customFetch.patch(`/interview-feedback/${feedbackId}/review`, { status });
      toast.success(`Feedback marked ${status}`);
      await loadFeedbacks();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to review feedback");
    }
  };

  const handlePublish = async (feedbackId) => {
    if (!window.confirm("Publish candidate-safe feedback summary to the student?")) return;
    try {
      await customFetch.post(`/interview-feedback/${feedbackId}/publish`, {});
      toast.success("Feedback published to student");
      await loadFeedbacks();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to publish feedback");
    }
  };

  return (
    <div className="mx-auto max-w-5xl p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Interview Feedback Review</h1>
        <p className="text-xs text-slate-500">Round ID: {examId}</p>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadFeedbacks}
            className="rounded border border-rose-300 bg-white px-2.5 py-1 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Loading feedback submissions...</div>
      ) : feedbacks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
          No interview feedback submitted for this round yet.
        </div>
      ) : (
        <div className="space-y-4">
          {feedbacks.map((fb) => (
            <div
              key={fb._id}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800">
                  Session: {String(fb.session_id)} • Status: {fb.status} • Visibility:{" "}
                  {fb.visibility}
                </div>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                  {fb.recommendation || "NO_RECOMMENDATION"}
                </span>
              </div>
              {fb.strengths && (
                <p className="text-xs text-slate-700">
                  <span className="font-semibold">Strengths:</span> {fb.strengths}
                </p>
              )}
              {fb.overall_comments && (
                <p className="text-xs text-slate-600">{fb.overall_comments}</p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                {fb.status === "SUBMITTED" && (
                  <button
                    type="button"
                    onClick={() => handleReview(fb._id, "APPROVED")}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Approve
                  </button>
                )}
                {fb.status !== "PUBLISHED" && (
                  <button
                    type="button"
                    onClick={() => handlePublish(fb._id)}
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    Publish to Student
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
