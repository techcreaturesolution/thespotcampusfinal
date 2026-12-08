import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheckCircle, FiMic, FiPause, FiPlay, FiRefreshCw, FiSend } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const StudentMockInterview = () => {
  const [templates, setTemplates] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [interviewType, setInterviewType] = useState("TECHNICAL");
  const [targetRole, setTargetRole] = useState("Software Developer");
  const [difficulty, setDifficulty] = useState("Intermediate");
  const [questionCount, setQuestionCount] = useState(5);
  const [answerText, setAnswerText] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [feedbackReports, setFeedbackReports] = useState([]);
  const [selectedReport, setSelectedReport] = useState(null);

  const loadData = async () => {
    setLoading(true);
    setError("");
    try {
      const [tplRes, sesRes, fbRes] = await Promise.all([
        customFetch.get("/mock-interviews/templates").catch(() => ({ data: { templates: [] } })),
        customFetch.get("/mock-interviews/sessions").catch(() => ({ data: { sessions: [] } })),
        customFetch.get("/mock-interviews/feedback/my").catch(() => ({ data: { reports: [] } })),
      ]);
      setTemplates(tplRes.data?.templates || []);
      const list = sesRes.data?.sessions || [];
      setSessions(list);
      if (list.length > 0 && !activeSession) {
        setActiveSession(list[0]);
      }
      const fbList = fbRes.data?.reports || [];
      setFeedbackReports(fbList);
      if (fbList.length > 0 && !selectedReport) {
        setSelectedReport(fbList[0]);
      }
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load AI Mock Interview");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartSession = async () => {
    try {
      const { data } = await customFetch.post("/mock-interviews/sessions", {
        interview_type: interviewType,
        target_role: targetRole,
        difficulty,
        question_count: Number(questionCount) || 5,
      });
      if (data?.session) {
        setActiveSession(data.session);
        setSessions((prev) => [data.session, ...prev]);
        setAnswerText("");
        toast.success("Mock interview session started");
      }
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to start mock interview");
    }
  };

  const handleSubmitAnswer = async (questionId) => {
    if (!answerText.trim() || submitting) return;
    setSubmitting(true);
    try {
      const { data } = await customFetch.post(
        `/mock-interviews/sessions/${activeSession._id}/questions/${questionId}/answer`,
        { answer_text: answerText },
      );
      if (data?.session) {
        setActiveSession(data.session);
        setSessions((prev) => prev.map((s) => (s._id === data.session._id ? data.session : s)));
        setAnswerText("");
        toast.success("Answer evaluated");
      }
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to submit answer");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePauseResume = async (action) => {
    try {
      const { data } = await customFetch.post(
        `/mock-interviews/sessions/${activeSession._id}/${action === "PAUSE" ? "pause" : "resume"}`,
      );
      if (data?.session) setActiveSession(data.session);
    } catch {
      toast.error("Failed to update session state");
    }
  };

  const handleComplete = async () => {
    try {
      const { data } = await customFetch.post(`/mock-interviews/sessions/${activeSession._id}/complete`);
      if (data?.session) {
        setActiveSession(data.session);
        setSessions((prev) => prev.map((s) => (s._id === data.session._id ? data.session : s)));
        toast.success("Mock interview completed");
      }
    } catch {
      toast.error("Failed to complete mock interview");
    }
  };

  const handleGenerateDetailedReport = async (sessionId) => {
    try {
      const { data } = await customFetch.post(`/mock-interviews/sessions/${sessionId}/feedback-report`);
      if (data?.report) {
        setSelectedReport(data.report);
        setFeedbackReports((prev) => [data.report, ...prev.filter((r) => r._id !== data.report._id)]);
        toast.success("Detailed interview feedback report generated");
      }
    } catch {
      toast.error("Failed to generate detailed feedback report");
    }
  };

  if (loading) {
    return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading AI Mock Interview...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadData} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  const nextUnanswered = (activeSession?.questions || []).find((q) => !q.answer_text);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiMic className="text-indigo-600" /> AI Mock Interview
          </h1>
          <p className="text-slate-500">
            Practice Technical, HR, Behavioral, and Role-Specific interviews. Practice simulations remain separate from official recruitment interviews.
          </p>
        </div>
        <button type="button" onClick={loadData} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold">
          <FiRefreshCw /> Refresh
        </button>
      </div>

      {/* Configuration */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="font-bold text-slate-900">Start New Practice Session</div>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
          <select value={interviewType} onChange={(e) => setInterviewType(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
            <option value="TECHNICAL">TECHNICAL</option>
            <option value="HR">HR</option>
            <option value="BEHAVIORAL">BEHAVIORAL</option>
            <option value="ROLE_SPECIFIC">ROLE_SPECIFIC</option>
            <option value="COMPANY_PRACTICE">COMPANY_PRACTICE</option>
          </select>
          <input value={targetRole} onChange={(e) => setTargetRole(e.target.value)} placeholder="Target Role" className="border border-slate-200 rounded-lg px-2.5 py-1.5" />
          <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
            <option value="Beginner">Beginner</option>
            <option value="Intermediate">Intermediate</option>
            <option value="Advanced">Advanced</option>
          </select>
          <input type="number" min={1} max={10} value={questionCount} onChange={(e) => setQuestionCount(e.target.value)} className="border border-slate-200 rounded-lg px-2.5 py-1.5" />
          <button type="button" onClick={handleStartSession} className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold">
            Start Mock Interview
          </button>
        </div>
        {templates.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {templates.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setInterviewType(t.interview_type);
                  setTargetRole(t.target_role);
                  setDifficulty(t.difficulty);
                  setQuestionCount(t.question_count);
                }}
                className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200"
              >
                {t.title}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Active Session */}
      {activeSession && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900">
                {activeSession.interview_type} — {activeSession.target_role} ({activeSession.difficulty})
              </div>
              <div className="text-slate-500">Status: {activeSession.status}</div>
            </div>
            {activeSession.status !== "COMPLETED" && (
              <div className="flex items-center gap-2">
                {activeSession.status === "PAUSED" ? (
                  <button type="button" onClick={() => handlePauseResume("RESUME")} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold">
                    <FiPlay /> Resume
                  </button>
                ) : (
                  <button type="button" onClick={() => handlePauseResume("PAUSE")} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold">
                    <FiPause /> Pause
                  </button>
                )}
                <button type="button" onClick={handleComplete} className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold">
                  <FiCheckCircle /> End & Generate Report
                </button>
              </div>
            )}
          </div>

          {activeSession.status === "IN_PROGRESS" && nextUnanswered && (
            <div className="p-3 rounded-xl bg-indigo-50/40 border border-indigo-200 space-y-2">
              <div className="font-bold text-indigo-950">
                Question {nextUnanswered.order}: {nextUnanswered.question_text}
              </div>
              <textarea
                rows={3}
                value={answerText}
                onChange={(e) => setAnswerText(e.target.value)}
                placeholder="Type your interview answer here..."
                className="w-full border border-slate-200 rounded-xl p-2.5 bg-white"
              />
              <button
                type="button"
                disabled={submitting || !answerText.trim()}
                onClick={() => handleSubmitAnswer(nextUnanswered.question_id)}
                className="inline-flex items-center gap-1 px-4 py-1.5 rounded-xl bg-indigo-600 text-white font-bold disabled:opacity-50"
              >
                <FiSend /> {submitting ? "Evaluating..." : "Submit Answer"}
              </button>
            </div>
          )}

          {/* Question-level feedback */}
          <div className="space-y-2">
            {(activeSession.questions || [])
              .filter((q) => q.answer_text)
              .map((q) => (
                <div key={q.question_id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="font-bold text-slate-900">Q{q.order}: {q.question_text}</div>
                  <div className="text-slate-700">Your Answer: {q.answer_text}</div>
                  {q.evaluation && (
                    <div className="text-emerald-900 bg-emerald-50/60 p-2 rounded-lg border border-emerald-200">
                      <strong>Score: {q.evaluation.score}/100</strong> · {q.evaluation.summary}
                    </div>
                  )}
                </div>
              ))}
          </div>

          {activeSession.final_report && (
            <div className="p-3 rounded-xl bg-amber-50/50 border border-amber-200 space-y-1">
              <div className="font-bold text-amber-950">
                Final Mock Interview Report — Overall Score: {activeSession.final_report.overall_score ?? "—"} / 100
              </div>
              <div className="text-slate-700">
                Answered: {activeSession.final_report.answered_count} · Unanswered: {activeSession.final_report.unanswered_count}
              </div>
              <div className="text-[11px] text-amber-800">{activeSession.final_report.note}</div>
              <button
                type="button"
                onClick={() => handleGenerateDetailedReport(activeSession._id)}
                className="mt-2 px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
              >
                Generate Detailed Feedback Report
              </button>
            </div>
          )}
        </div>
      )}

      {/* S14-07 Detailed Interview Feedback Report */}
      {selectedReport && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-slate-900">
              Detailed Interview Feedback ({selectedReport.source_type}) — {selectedReport.approval_status}
            </div>
            <span className="text-slate-500">
              Rubric v{selectedReport.rubric_version} · Prompt {selectedReport.prompt_version}
            </span>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-slate-800">
            {selectedReport.overall_summary}
          </div>
          {(selectedReport.recurring_weaknesses || []).length > 0 && (
            <div className="text-rose-700 font-semibold">
              Recurring Weaknesses: {selectedReport.recurring_weaknesses.join(", ")}
            </div>
          )}
          {(selectedReport.recommended_actions || []).length > 0 && (
            <div className="space-y-1">
              <div className="font-bold text-slate-800">Recommended Next Actions</div>
              {selectedReport.recommended_actions.map((act, i) => (
                <div key={i} className="p-2 rounded-lg bg-indigo-50/40 border border-indigo-100">
                  [{act.priority}] {act.action} ({act.related_skill})
                </div>
              ))}
            </div>
          )}
          {feedbackReports.length > 1 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {feedbackReports.map((r) => (
                <button
                  key={r._id}
                  type="button"
                  onClick={() => setSelectedReport(r)}
                  className={`px-2.5 py-1 rounded-lg border ${selectedReport._id === r._id ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-600 border-slate-200"}`}
                >
                  {r.interview_type} ({new Date(r.createdAt).toLocaleDateString()})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* History */}
      {sessions.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <div className="font-bold text-slate-900">Mock Interview History</div>
          <div className="space-y-1.5">
            {sessions.map((s) => (
              <button
                key={s._id}
                type="button"
                onClick={() => setActiveSession(s)}
                className="w-full text-left flex items-center justify-between p-2.5 rounded-xl border border-slate-100 hover:bg-slate-50"
              >
                <span>{s.interview_type} · {s.target_role} ({s.difficulty})</span>
                <span className="font-bold text-indigo-700">{s.status} {s.final_report?.overall_score != null ? `· ${s.final_report.overall_score}/100` : ""}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentMockInterview;
