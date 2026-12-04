import React, { useEffect, useState } from "react";
import customFetch from "../../utils/customFetch";

const ASSIGNMENT_TYPES = [
  "FILE_UPLOAD",
  "MCQ",
  "MULTIPLE_SELECT",
  "SHORT_ANSWER",
  "LONG_ANSWER",
  "CODING",
  "PROGRAMMING",
  "PROJECT",
  "PRACTICAL",
  "SUBJECTIVE",
];

export default function AssignmentManager() {
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedAssignment, setSelectedAssignment] = useState(null);
  const [analytics, setAnalytics] = useState(null);

  // Create form
  const [title, setTitle] = useState("");
  const [assignmentCode, setAssignmentCode] = useState("");
  const [assignmentType, setAssignmentType] = useState("FILE_UPLOAD");
  const [totalMarks, setTotalMarks] = useState(100);
  const [dueAt, setDueAt] = useState("");
  const [allowLate, setAllowLate] = useState(false);

  // Allocation form
  const [allocateStudentIds, setAllocateStudentIds] = useState("");

  async function loadAssignments() {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (search.trim()) params.set("search", search.trim());
      const { data } = await customFetch.get(`/assignments?${params.toString()}`);
      setAssignments(data.assignments || []);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load assignments");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAssignments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    try {
      await customFetch.post("/assignments", {
        title,
        assignment_code: assignmentCode,
        assignment_type: assignmentType,
        total_marks: Number(totalMarks),
        due_at: dueAt,
        allow_late_submission: allowLate,
      });
      setTitle("");
      setAssignmentCode("");
      await loadAssignments();
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to create assignment");
    }
  }

  async function handleAction(assignmentId, action) {
    setError("");
    try {
      await customFetch.post(`/assignments/${assignmentId}/${action}`);
      await loadAssignments();
    } catch (err) {
      setError(err?.response?.data?.msg || `Failed to ${action} assignment`);
    }
  }

  async function handleInspect(assignment) {
    setSelectedAssignment(assignment);
    try {
      const { data } = await customFetch.get(`/assignments/${assignment._id}/analytics`);
      setAnalytics(data.analytics || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load assignment analytics");
    }
  }

  async function handleAllocate(e) {
    e.preventDefault();
    if (!selectedAssignment) return;
    const studentIds = allocateStudentIds
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!studentIds.length) return;
    try {
      await customFetch.post(`/assignments/${selectedAssignment._id}/allocate`, {
        student_ids: studentIds,
      });
      setAllocateStudentIds("");
      await handleInspect(selectedAssignment);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to allocate students");
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Assignment Management</h2>
          <p className="text-xs text-slate-500">
            Create, allocate, schedule, evaluate, and publish marks for student assignments
          </p>
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* Create Form */}
      <form
        onSubmit={handleCreate}
        className="mb-6 grid grid-cols-1 gap-3 rounded-lg border border-slate-100 bg-slate-50 p-4 md:grid-cols-3"
      >
        <input
          type="text"
          required
          placeholder="Assignment Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="text"
          required
          placeholder="Code (e.g. DSA_LAB_01)"
          value={assignmentCode}
          onChange={(e) => setAssignmentCode(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <select
          value={assignmentType}
          onChange={(e) => setAssignmentType(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        >
          {ASSIGNMENT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          value={totalMarks}
          onChange={(e) => setTotalMarks(e.target.value)}
          placeholder="Total Marks"
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <input
          type="datetime-local"
          required
          value={dueAt}
          onChange={(e) => setDueAt(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
        />
        <label className="flex items-center gap-2 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={allowLate}
            onChange={(e) => setAllowLate(e.target.checked)}
          />
          Allow Late Submission
        </label>
        <div className="md:col-span-3">
          <button
            type="submit"
            className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            Create Assignment
          </button>
        </div>
      </form>

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          type="text"
          placeholder="Search assignments..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="PUBLISHED">Published</option>
          <option value="SCHEDULED">Scheduled</option>
          <option value="EVALUATED">Evaluated</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <button
          type="button"
          onClick={loadAssignments}
          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500">Loading assignments...</p>
      ) : assignments.length === 0 ? (
        <p className="text-xs text-slate-500">No assignments created yet.</p>
      ) : (
        <div className="space-y-3">
          {assignments.map((a) => (
            <div
              key={a._id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">{a.title}</span>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                    {a.status}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {a.assignment_code} | {a.assignment_type} | Marks: {a.total_marks} | Due:{" "}
                  {new Date(a.due_at).toLocaleString()}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {a.status === "DRAFT" && (
                  <button
                    type="button"
                    onClick={() => handleAction(a._id, "publish")}
                    className="rounded bg-emerald-600 px-2.5 py-1 text-xs text-white hover:bg-emerald-700"
                  >
                    Publish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleAction(a._id, "publish-results")}
                  className="rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs text-emerald-700 hover:bg-emerald-100"
                >
                  Publish Marks
                </button>
                <button
                  type="button"
                  onClick={() => handleAction(a._id, "duplicate")}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => handleAction(a._id, "archive")}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50"
                >
                  Archive
                </button>
                <button
                  type="button"
                  onClick={() => handleInspect(a)}
                  className="rounded border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs text-indigo-700 hover:bg-indigo-100"
                >
                  Allocate / Analytics
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedAssignment && (
        <div className="mt-5 rounded-lg border border-indigo-100 bg-indigo-50/40 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              {selectedAssignment.title} — Progress & Student Allocation
            </h3>
            <button
              type="button"
              onClick={() => {
                setSelectedAssignment(null);
                setAnalytics(null);
              }}
              className="text-xs text-slate-500 hover:text-slate-700"
            >
              Close
            </button>
          </div>
          {analytics && (
            <div className="mb-3 grid grid-cols-2 gap-2 text-xs md:grid-cols-5">
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Assigned</div>
                <div className="font-semibold">{analytics.total_assigned}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Submitted</div>
                <div className="font-semibold">{analytics.total_submissions}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Late</div>
                <div className="font-semibold">{analytics.late_submissions}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Evaluated</div>
                <div className="font-semibold">{analytics.evaluated_submissions}</div>
              </div>
              <div className="rounded bg-white p-2">
                <div className="text-slate-500">Avg Score</div>
                <div className="font-semibold">{analytics.average_score ?? "—"}</div>
              </div>
            </div>
          )}
          <form onSubmit={handleAllocate} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={allocateStudentIds}
              onChange={(e) => setAllocateStudentIds(e.target.value)}
              placeholder="Comma-separated Student IDs to allocate"
              className="flex-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              Allocate Students
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
