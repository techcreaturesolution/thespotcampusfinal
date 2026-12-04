import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import customFetch from "../../../utils/customFetch";

const TABS = [
  { key: "all", label: "All Assignments" },
  { key: "active", label: "Active" },
  { key: "pending", label: "Pending" },
  { key: "submitted", label: "Submitted" },
  { key: "evaluated", label: "Evaluated" },
  { key: "overdue", label: "Overdue" },
];

export default function StudentAssignments() {
  const [dashboard, setDashboard] = useState(null);
  const [activeTab, setActiveTab] = useState("all");
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [textResponse, setTextResponse] = useState("");

  async function loadDashboard() {
    setLoading(true);
    try {
      const { data } = await customFetch.get("/assignments/student/dashboard");
      setDashboard(data);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load assignments");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  async function handleSubmit(isDraft) {
    if (!selected) return;
    try {
      await customFetch.post(`/assignments/student/${selected._id}/submit`, {
        is_draft: isDraft,
        text_response: textResponse,
      });
      toast.success(isDraft ? "Draft saved" : "Assignment submitted");
      setSelected(null);
      setTextResponse("");
      await loadDashboard();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Submission failed");
    }
  }

  const items = (dashboard && dashboard[activeTab]) || [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Assignments</h1>
        <p className="text-sm text-slate-500">
          View assigned tasks, save drafts, submit solutions before deadlines, and track grades
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map((t) => {
          const count = dashboard?.[t.key]?.length ?? 0;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === t.key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading assignments...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No assignments in this category.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((a) => (
            <div
              key={a._id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900">{a.title}</h3>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {a.submission_status || (a.is_overdue ? "OVERDUE" : "PENDING")}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Type: {a.assignment_type} | Total Marks: {a.total_marks}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Due: {new Date(a.effective_due_at || a.due_at).toLocaleString()}
                </p>
                {a.marks_obtained !== null && a.marks_obtained !== undefined && (
                  <p className="mt-1 text-xs font-semibold text-emerald-700">
                    Score: {a.marks_obtained} / {a.total_marks}
                  </p>
                )}
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  onClick={() => setSelected(a)}
                  className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                >
                  Open & Submit
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selected && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Submit Assignment — {selected.title}
            </h2>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          {selected.instructions && (
            <p className="mb-3 text-xs text-slate-600">{selected.instructions}</p>
          )}
          <textarea
            rows={4}
            value={textResponse}
            onChange={(e) => setTextResponse(e.target.value)}
            placeholder="Enter your answer, project summary, or solution notes..."
            className="w-full rounded-lg border border-slate-200 bg-white p-3 text-xs"
          />
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => handleSubmit(true)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Save Draft
            </button>
            <button
              type="button"
              onClick={() => handleSubmit(false)}
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
            >
              Submit Final
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
