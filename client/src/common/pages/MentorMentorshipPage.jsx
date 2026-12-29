import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import customFetch from "../../utils/customFetch";

export default function MentorMentorshipPage() {
  const [workspace, setWorkspace] = useState({
    mentorProfile: null,
    requests: [],
    assignments: [],
    sessions: [],
    goals: [],
  });
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("requests");
  const [sessionForm, setSessionForm] = useState({
    assignment_id: "",
    scheduled_at: "",
    duration_minutes: 45,
    mode: "ONLINE",
    meeting_link_or_location: "",
    agenda: "",
  });
  const [goalForm, setGoalForm] = useState({
    assignment_id: "",
    title: "",
    description: "",
    category: "CAREER_PLANNING",
    priority: "MEDIUM",
  });
  const [feedbackForm, setFeedbackForm] = useState({
    assignment_id: "",
    session_id: "",
    comments: "",
  });

  const loadWorkspace = async () => {
    setLoading(true);
    try {
      const { data } = await customFetch.get("/mentorship/mentor/workspace");
      const next = data?.data || { mentorProfile: null, requests: [], assignments: [], sessions: [], goals: [] };
      setWorkspace(next);
      if (next.assignments?.length > 0) {
        const firstId = next.assignments[0]._id;
        setSessionForm((prev) => ({ ...prev, assignment_id: prev.assignment_id || firstId }));
        setGoalForm((prev) => ({ ...prev, assignment_id: prev.assignment_id || firstId }));
        setFeedbackForm((prev) => ({ ...prev, assignment_id: prev.assignment_id || firstId }));
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to load mentor workspace");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWorkspace();
  }, []);

  const handleRequestStatus = async (requestId, status) => {
    try {
      await customFetch.patch(`/mentorship/requests/${requestId}/status`, { status });
      toast.success(`Request ${status.toLowerCase()}`);
      loadWorkspace();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to update request");
    }
  };

  const handleScheduleSession = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/mentorship/sessions", sessionForm);
      toast.success("Mentorship session scheduled");
      setSessionForm((prev) => ({ ...prev, scheduled_at: "", meeting_link_or_location: "", agenda: "" }));
      loadWorkspace();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to schedule session");
    }
  };

  const handleCreateGoal = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/mentorship/goals", { ...goalForm, owner_role: "MENTOR" });
      toast.success("Mentorship goal created");
      setGoalForm((prev) => ({ ...prev, title: "", description: "" }));
      loadWorkspace();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to create goal");
    }
  };

  const handleSubmitFeedback = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/mentorship/feedback", feedbackForm);
      toast.success("Feedback submitted");
      setFeedbackForm((prev) => ({ ...prev, session_id: "", comments: "" }));
      loadWorkspace();
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to submit feedback");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <div className="rounded-2xl border border-emerald-100 bg-white p-6 shadow-sm">
        <span className="inline-block rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">
          Evaluator &amp; Mentor — Mentorship Workspace
        </span>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">Mentorship Management</h1>
        <p className="mt-1 text-sm text-slate-500">
          Review incoming mentorship requests, manage active mentees, schedule sessions, set improvement goals, and record guidance feedback.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Incoming Requests</div>
            <div className="text-xl font-bold text-slate-900">{workspace.requests.length}</div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Active Mentees</div>
            <div className="text-xl font-bold text-slate-900">{workspace.assignments.length}</div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Sessions</div>
            <div className="text-xl font-bold text-slate-900">{workspace.sessions.length}</div>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-500">Goals</div>
            <div className="text-xl font-bold text-slate-900">{workspace.goals.length}</div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { id: "requests", label: "Requests" },
          { id: "assignments", label: "Active Mentees" },
          { id: "sessions", label: "Schedule Session" },
          { id: "goals", label: "Goals & Plans" },
          { id: "feedback", label: "Session Feedback" },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              tab === item.id
                ? "bg-emerald-600 text-white"
                : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading mentor workspace...
        </div>
      ) : (
        <>
          {tab === "requests" && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">Incoming Mentorship Requests</h2>
              {workspace.requests.length === 0 ? (
                <p className="text-sm text-slate-500">No mentorship requests found.</p>
              ) : (
                workspace.requests.map((req) => (
                  <div key={req._id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 p-4">
                    <div>
                      <div className="font-medium text-slate-900">{req.topic || "Career Guidance"}</div>
                      <div className="text-xs text-slate-500">
                        Student ID: {String(req.mentee_student_id)} • Status: {req.status}
                      </div>
                    </div>
                    {(req.status === "REQUESTED" || req.status === "PENDING_REVIEW") && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleRequestStatus(req._id, "APPROVED")}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRequestStatus(req._id, "DECLINED")}
                          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                        >
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "assignments" && (
            <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">Assigned Mentees</h2>
              {workspace.assignments.length === 0 ? (
                <p className="text-sm text-slate-500">No active mentorship assignments yet.</p>
              ) : (
                workspace.assignments.map((a) => (
                  <div key={a._id} className="rounded-lg border border-slate-100 p-4">
                    <div className="font-medium text-slate-900">Assignment #{String(a._id).slice(-6)}</div>
                    <div className="text-xs text-slate-500">
                      Student ID: {String(a.student_id)} • Duration: {a.duration_weeks} weeks • Status: {a.status}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "sessions" && (
            <form onSubmit={handleScheduleSession} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">Schedule Mentorship Session</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <select
                  required
                  value={sessionForm.assignment_id}
                  onChange={(e) => setSessionForm((p) => ({ ...p, assignment_id: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select Assignment</option>
                  {workspace.assignments.map((a) => (
                    <option key={a._id} value={a._id}>
                      Student {String(a.student_id).slice(-6)} ({a.status})
                    </option>
                  ))}
                </select>
                <input
                  type="datetime-local"
                  required
                  value={sessionForm.scheduled_at}
                  onChange={(e) => setSessionForm((p) => ({ ...p, scheduled_at: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Meeting Link or Venue"
                  value={sessionForm.meeting_link_or_location}
                  onChange={(e) => setSessionForm((p) => ({ ...p, meeting_link_or_location: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  placeholder="Session Agenda"
                  value={sessionForm.agenda}
                  onChange={(e) => setSessionForm((p) => ({ ...p, agenda: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Schedule Session
              </button>
            </form>
          )}

          {tab === "goals" && (
            <form onSubmit={handleCreateGoal} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">Create Improvement Goal</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <select
                  required
                  value={goalForm.assignment_id}
                  onChange={(e) => setGoalForm((p) => ({ ...p, assignment_id: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select Assignment</option>
                  {workspace.assignments.map((a) => (
                    <option key={a._id} value={a._id}>
                      Student {String(a.student_id).slice(-6)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Goal Title"
                  value={goalForm.title}
                  onChange={(e) => setGoalForm((p) => ({ ...p, title: e.target.value }))}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <textarea
                rows={3}
                placeholder="Guidance & improvement plan details"
                value={goalForm.description}
                onChange={(e) => setGoalForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Save Goal
              </button>
            </form>
          )}

          {tab === "feedback" && (
            <form onSubmit={handleSubmitFeedback} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-slate-900">Submit Mentorship Feedback</h2>
              <select
                required
                value={feedbackForm.assignment_id}
                onChange={(e) => setFeedbackForm((p) => ({ ...p, assignment_id: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Select Assignment</option>
                {workspace.assignments.map((a) => (
                  <option key={a._id} value={a._id}>
                    Student {String(a.student_id).slice(-6)}
                  </option>
                ))}
              </select>
              <textarea
                rows={3}
                required
                placeholder="Feedback comments"
                value={feedbackForm.comments}
                onChange={(e) => setFeedbackForm((p) => ({ ...p, comments: e.target.value }))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Submit Feedback
              </button>
            </form>
          )}
        </>
      )}
    </div>
  );
}
