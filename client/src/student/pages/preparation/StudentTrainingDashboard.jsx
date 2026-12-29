import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiBookOpen, FiCalendar, FiCheckCircle } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";
import AcademicReadinessPanel from "../../../components/readiness/AcademicReadinessPanel";
import TechnicalReadinessPanel from "../../../components/readiness/TechnicalReadinessPanel";
import AptitudeReadinessPanel from "../../../components/readiness/AptitudeReadinessPanel";
import CodingReadinessPanel from "../../../components/readiness/CodingReadinessPanel";
import InterviewReadinessPanel from "../../../components/readiness/InterviewReadinessPanel";
import SkillGapPanel from "../../../components/readiness/SkillGapPanel";
import RecommendationsPanel from "../../../components/readiness/RecommendationsPanel";
import ScoreHistoryPanel from "../../../components/readiness/ScoreHistoryPanel";

const StudentTrainingDashboard = () => {
  const [data, setData] = useState(null);
  const [attendanceData, setAttendanceData] = useState(null);
  const [assignmentDash, setAssignmentDash] = useState(null);
  const [trainingAssessments, setTrainingAssessments] = useState([]);
  const [myCertificates, setMyCertificates] = useState([]);
  const [myProgress, setMyProgress] = useState([]);
  const [myCalendarEvents, setMyCalendarEvents] = useState([]);
  const [myNotifications, setMyNotifications] = useState([]);
  const [myReadiness, setMyReadiness] = useState(null);
  const [activeAssessmentAttempt, setActiveAssessmentAttempt] = useState(null);
  const [assessmentAnswers, setAssessmentAnswers] = useState({});
  const [assignmentFilter, setAssignmentFilter] = useState("all");
  const [activeAssignment, setActiveAssignment] = useState(null);
  const [submissionText, setSubmissionText] = useState("");
  const [submissionLink, setSubmissionLink] = useState("");
  const [submissionFile, setSubmissionFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeProgram, setActiveProgram] = useState(null);
  const [modules, setModules] = useState([]);
  const [materials, setMaterials] = useState([]);

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const [res, assignRes, assessRes, certRes, progRes, calRes, notifRes, readyRes] = await Promise.all([
        customFetch.get("/training/dashboard/student"),
        customFetch.get("/assignments/student/dashboard?module_scope=TRAINING").catch(() => ({ data: null })),
        customFetch.get("/training/assessments/student").catch(() => ({ data: { assessments: [] } })),
        customFetch.get("/certificates/my-certificates").catch(() => ({ data: { certificates: [] } })),
        customFetch.get("/training/progress/my-progress").catch(() => ({ data: { progress: [] } })),
        customFetch.get("/training/calendar/my-calendar").catch(() => ({ data: { events: [] } })),
        customFetch.get("/training/notifications").catch(() => ({ data: { notifications: [] } })),
        customFetch.get("/readiness/my-score").catch(() => ({ data: { readiness: null } })),
      ]);
      setData(res.data);
      setAssignmentDash(assignRes?.data || null);
      setTrainingAssessments(assessRes?.data?.assessments || []);
      setMyCertificates(certRes?.data?.certificates || []);
      setMyProgress(progRes?.data?.progress || []);
      setMyCalendarEvents(calRes?.data?.events || []);
      setMyNotifications(notifRes?.data?.notifications || []);
      setMyReadiness(readyRes?.data?.readiness || null);
      const sid = res.data?.enrollments?.[0]?.student_id;
      if (sid) {
        const attRes = await customFetch.get(`/training/students/${sid}/attendance`).catch(() => null);
        if (attRes?.data) setAttendanceData(attRes.data);
      }
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to load training dashboard");
    } finally {
      setLoading(false);
    }
  };

  const handleAssignmentSubmit = async (isDraft = false) => {
    if (!activeAssignment) return;
    try {
      const uploadedAttachments = [];
      if (submissionFile) {
        const fd = new FormData();
        fd.append("documents", submissionFile);
        const upRes = await customFetch.post(`/assignments/${activeAssignment._id}/attachments`, fd);
        if (upRes.data?.attachment) uploadedAttachments.push(upRes.data.attachment);
      }
      await customFetch.post(`/assignments/student/${activeAssignment._id}/submit`, {
        is_draft: isDraft,
        text_response: submissionText,
        external_links: submissionLink.trim() ? [submissionLink.trim()] : [],
        attachments: uploadedAttachments.length > 0 ? uploadedAttachments : undefined,
      });
      toast.success(isDraft ? "Draft saved" : "Training assignment submitted!");
      setActiveAssignment(null);
      setSubmissionText("");
      setSubmissionLink("");
      setSubmissionFile(null);
      await loadDashboard();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to submit assignment");
    }
  };

  const handleStartAssessment = async (exam) => {
    try {
      const { data: startRes } = await customFetch.post(`/training/assessments/${exam._id}/start`, {});
      setActiveAssessmentAttempt({ exam, attempt: startRes.attempt, questions: startRes.questions || [] });
      setAssessmentAnswers({});
    } catch (err) {
      toast.error(err.response?.data?.msg || "Unable to start assessment");
    }
  };

  const handleSubmitAssessment = async () => {
    if (!activeAssessmentAttempt) return;
    try {
      const formatted = Object.entries(assessmentAnswers).map(([question_id, val]) =>
        Array.isArray(val) ? { question_id, selectedOption: val } : { question_id, text_answer: val },
      );
      await customFetch.post(`/training/assessments/attempts/${activeAssessmentAttempt.attempt._id}/submit`, {
        answers: formatted,
      });
      toast.success("Training assessment submitted!");
      setActiveAssessmentAttempt(null);
      setAssessmentAnswers({});
      await loadDashboard();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to submit assessment");
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const inspectProgram = async (prog) => {
    setActiveProgram(prog);
    try {
      const [mRes, matRes] = await Promise.all([
        customFetch.get(`/training/programs/${prog._id}/modules`).catch(() => ({ data: { modules: [] } })),
        customFetch.get(`/training/programs/${prog._id}/materials`).catch(() => ({ data: { materials: [] } })),
      ]);
      setModules(mRes.data?.modules || []);
      setMaterials(matRes.data?.materials || []);
    } catch {
      setModules([]);
      setMaterials([]);
    }
  };

  const [qrCheckInToken, setQrCheckInToken] = useState("");
  const [feedbackBatchId, setFeedbackBatchId] = useState("");
  const [feedbackForm, setFeedbackForm] = useState({ trainer_rating: 5, content_rating: 5, feedback: "" });

  const handleQrCheckIn = async () => {
    if (!qrCheckInToken.trim()) return toast.error("Enter QR check-in token");
    try {
      await customFetch.post("/training/attendance/qr-checkin", { qr_token: qrCheckInToken.trim() });
      toast.success("Attendance marked via QR Check-In!");
      setQrCheckInToken("");
      await loadDashboard();
    } catch (err) {
      toast.error(err.response?.data?.msg || "QR check-in failed");
    }
  };

  const handleBatchFeedbackSubmit = async (e) => {
    e.preventDefault();
    const targetBatch = feedbackBatchId || enrolledBatches[0]?._id;
    if (!targetBatch) return toast.error("Select a batch");
    try {
      await customFetch.post(`/training/batches/${targetBatch}/feedback`, feedbackForm);
      toast.success("Training feedback submitted!");
      setFeedbackForm({ trainer_rating: 5, content_rating: 5, feedback: "" });
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to submit training feedback");
    }
  };

  const handleSelfEnroll = async (prog) => {
    try {
      const bRes = await customFetch.get(`/training/programs/${prog._id}/batches`);
      const firstBatch = bRes.data?.batches?.[0];
      if (!firstBatch) {
        toast.error("No active training batch available yet");
        return;
      }
      await customFetch.post(`/training/batches/${firstBatch._id}/enroll`, {});
      toast.success("Enrolled in training program!");
      await loadDashboard();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Unable to enroll");
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Loading training programs...</div>;
  }

  const enrolled = data?.enrolled_programs || [];
  const enrolledBatches = data?.enrolled_batches || [];
  const available = data?.available_programs || [];
  const upcoming = data?.upcoming_sessions || [];

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <FiBookOpen className="text-indigo-600" /> Training & Skill Development
        </h1>
        <p className="text-sm text-slate-500">
          View your enrolled training batches, curriculum modules, learning materials, and upcoming sessions.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <div className="text-xs text-slate-500">Enrolled Programs</div>
          <div className="text-2xl font-bold text-indigo-700">{enrolled.length}</div>
        </div>
        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <div className="text-xs text-slate-500">Assigned Batches</div>
          <div className="text-2xl font-bold text-slate-900">{enrolledBatches.length}</div>
        </div>
        <div className="p-4 rounded-xl bg-white border border-slate-200">
          <div className="text-xs text-slate-500">Upcoming Sessions</div>
          <div className="text-2xl font-bold text-emerald-700">{upcoming.length}</div>
        </div>
      </div>

      {attendanceData && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">My Training Attendance</h2>
            <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 font-bold">
              {attendanceData.summary?.attendance_percentage ?? 0}% Overall
            </span>
          </div>
          <div className="flex flex-wrap gap-3 text-slate-600">
            <span>Present: <strong>{attendanceData.summary?.present ?? 0}</strong></span>
            <span>Absent: <strong>{attendanceData.summary?.absent ?? 0}</strong></span>
            <span>Late: <strong>{attendanceData.summary?.late ?? 0}</strong></span>
            <span>Excused: <strong>{attendanceData.summary?.excused ?? 0}</strong></span>
          </div>
          <div className="pt-2 flex flex-wrap gap-2 border-t border-slate-100">
            <input
              type="text"
              placeholder="Paste session QR check-in token..."
              value={qrCheckInToken}
              onChange={(e) => setQrCheckInToken(e.target.value)}
              className="flex-1 min-w-[200px] rounded-lg border border-slate-200 px-3 py-1.5"
            />
            <button
              type="button"
              onClick={handleQrCheckIn}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold"
            >
              QR Check-In
            </button>
          </div>
        </div>
      )}

      {enrolledBatches.length > 0 && (
        <form onSubmit={handleBatchFeedbackSubmit} className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-slate-900">Submit Training Batch Feedback</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <select
              value={feedbackBatchId || enrolledBatches[0]?._id || ""}
              onChange={(e) => setFeedbackBatchId(e.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-1.5 bg-white"
            >
              {enrolledBatches.map((b) => (
                <option key={b._id} value={b._id}>{b.batch_name || b.batch_code || b._id}</option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              max={5}
              value={feedbackForm.trainer_rating}
              onChange={(e) => setFeedbackForm((p) => ({ ...p, trainer_rating: Number(e.target.value) }))}
              placeholder="Trainer Rating (1-5)"
              className="rounded-lg border border-slate-200 px-3 py-1.5"
            />
            <input
              type="number"
              min={1}
              max={5}
              value={feedbackForm.content_rating}
              onChange={(e) => setFeedbackForm((p) => ({ ...p, content_rating: Number(e.target.value) }))}
              placeholder="Content Rating (1-5)"
              className="rounded-lg border border-slate-200 px-3 py-1.5"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="Share feedback on trainer & content..."
              value={feedbackForm.feedback}
              onChange={(e) => setFeedbackForm((p) => ({ ...p, feedback: e.target.value }))}
              className="flex-1 min-w-[200px] rounded-lg border border-slate-200 px-3 py-1.5"
            />
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white font-bold">
              Submit Feedback
            </button>
          </div>
        </form>
      )}

      {assignmentDash && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">My Training Assignments</h2>
            <div className="flex flex-wrap gap-1.5">
              {["all", "pending", "submitted", "evaluated", "overdue"].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setAssignmentFilter(tab)}
                  className={`px-2.5 py-1 rounded-lg font-semibold capitalize ${
                    assignmentFilter === tab ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {tab} ({assignmentDash[tab]?.length ?? 0})
                </button>
              ))}
            </div>
          </div>

          {(assignmentDash[assignmentFilter] || []).length === 0 ? (
            <div className="text-slate-500">No training assignments in this category.</div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(assignmentDash[assignmentFilter] || []).map((a) => (
                <div key={a._id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">{a.title}</span>
                    <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                      {a.submission_status || "NOT_SUBMITTED"}
                    </span>
                  </div>
                  <div className="text-slate-500">
                    Type: {a.assignment_type} · Due: {new Date(a.effective_due_at || a.due_at).toLocaleString()} · Max Marks: {a.total_marks}
                  </div>
                  {a.marks_obtained !== null && a.marks_obtained !== undefined && (
                    <div className="text-emerald-700 font-semibold">
                      Published Marks: {a.marks_obtained} / {a.total_marks}
                      {a.trainer_feedback ? ` — Feedback: ${a.trainer_feedback}` : ""}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveAssignment(a)}
                    className="px-3 py-1 rounded bg-indigo-600 text-white font-semibold"
                  >
                    Open & Submit
                  </button>
                </div>
              ))}
            </div>
          )}

          {activeAssignment && (
            <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-2">
              <div className="font-bold text-slate-900">{activeAssignment.title}</div>
              {activeAssignment.instructions && (
                <div className="text-slate-700 whitespace-pre-wrap">{activeAssignment.instructions}</div>
              )}
              <textarea
                rows={3}
                placeholder="Write your text response..."
                value={submissionText}
                onChange={(e) => setSubmissionText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
              />
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="url"
                  placeholder="External project link (optional)"
                  value={submissionLink}
                  onChange={(e) => setSubmissionLink(e.target.value)}
                  className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white"
                />
                <input type="file" onChange={(e) => setSubmissionFile(e.target.files?.[0] || null)} />
              </div>
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setActiveAssignment(null)}
                  className="px-3 py-1.5 rounded bg-slate-200 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleAssignmentSubmit(true)}
                  className="px-3 py-1.5 rounded bg-amber-500 text-white font-semibold"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleAssignmentSubmit(false)}
                  className="px-3 py-1.5 rounded bg-emerald-600 text-white font-bold"
                >
                  Submit Assignment
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {trainingAssessments.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-slate-900">My Training Assessments</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {trainingAssessments.map((ex) => (
              <div key={ex._id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{ex.title}</span>
                  <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                    {ex.participation_state}
                  </span>
                </div>
                <div className="text-slate-500">
                  {ex.training_category} · Duration: {ex.timeLimit}m · Marks: {ex.total_marks} (Pass: {ex.passing_marks})
                </div>
                {ex.latest_attempt?.result_published && (
                  <div className="text-emerald-700 font-semibold">
                    Score: {ex.latest_attempt.final_score} / {ex.total_marks} ({ex.latest_attempt.percentage}%) —{" "}
                    {ex.latest_attempt.passed ? "PASSED" : "FAILED"}
                    {ex.latest_attempt.trainer_feedback ? ` · ${ex.latest_attempt.trainer_feedback}` : ""}
                  </div>
                )}
                {ex.attempts_used < ex.max_attempts && ex.participation_state !== "ABSENT" && (
                  <button
                    type="button"
                    onClick={() => handleStartAssessment(ex)}
                    className="px-3 py-1 rounded bg-indigo-600 text-white font-semibold"
                  >
                    Start Assessment
                  </button>
                )}
              </div>
            ))}
          </div>

          {activeAssessmentAttempt && (
            <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-3">
              <div className="font-bold text-slate-900">{activeAssessmentAttempt.exam.title}</div>
              {activeAssessmentAttempt.questions.map((q, idx) => (
                <div key={q._id} className="p-3 rounded-lg bg-white border border-slate-200 space-y-1.5">
                  <div className="font-semibold">
                    Q{idx + 1}. {q.questionText} ({q.marks}m)
                  </div>
                  {(q.options || []).length > 0 ? (
                    <div className="space-y-1">
                      {q.options.map((opt) => {
                        const sel = assessmentAnswers[q._id] || [];
                        const checked = Array.isArray(sel) && sel.includes(opt.optionText);
                        return (
                          <label key={opt._id || opt.optionText} className="flex items-center gap-2">
                            <input
                              type={q.questionType === "multiple" ? "checkbox" : "radio"}
                              name={`q_${q._id}`}
                              checked={checked}
                              onChange={() =>
                                setAssessmentAnswers((prev) => ({
                                  ...prev,
                                  [q._id]:
                                    q.questionType === "multiple"
                                      ? checked
                                        ? sel.filter((x) => x !== opt.optionText)
                                        : [...sel, opt.optionText]
                                      : [opt.optionText],
                                }))
                              }
                            />
                            {opt.optionText}
                          </label>
                        );
                      })}
                    </div>
                  ) : (
                    <textarea
                      rows={2}
                      placeholder="Write your answer..."
                      value={typeof assessmentAnswers[q._id] === "string" ? assessmentAnswers[q._id] : ""}
                      onChange={(e) => setAssessmentAnswers((prev) => ({ ...prev, [q._id]: e.target.value }))}
                      className="w-full px-2.5 py-1.5 rounded border border-slate-200"
                    />
                  )}
                </div>
              ))}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveAssessmentAttempt(null)}
                  className="px-3 py-1.5 rounded bg-slate-200 text-slate-700 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitAssessment}
                  className="px-4 py-1.5 rounded bg-emerald-600 text-white font-bold"
                >
                  Submit Assessment
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {myProgress.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-slate-900">My Training Progress</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {myProgress.map((p, idx) => (
              <div key={p.program?._id || idx} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{p.program?.title || "Training Program"}</span>
                  <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                    {p.overall_progress}% · {p.completion_status}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                  <div className="h-full bg-indigo-600" style={{ width: `${Math.min(100, p.overall_progress || 0)}%` }} />
                </div>
                {p.metrics?.missing_requirements?.length > 0 && (
                  <div className="text-rose-600">Pending: {p.metrics.missing_requirements.join(", ")}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {myReadiness && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">Career Readiness Score</h2>
            <span className="px-3 py-1 rounded-full bg-indigo-50 text-indigo-800 font-bold">
              {myReadiness.overall_score !== null ? `${myReadiness.overall_score} / 100` : "Insufficient Data"} · {myReadiness.readiness_level}
            </span>
          </div>
          <div className="text-slate-500">
            Evidence Coverage: <b>{myReadiness.evidence_coverage_percentage}%</b>
            {myReadiness.included_component_count !== undefined ? ` · Included: ${myReadiness.included_component_count} / Excluded: ${myReadiness.excluded_component_count}` : ""}
            {myReadiness.last_calculated_at ? ` · Updated: ${new Date(myReadiness.last_calculated_at).toLocaleString()}` : ""}
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {(myReadiness.category_breakdown || []).map((c) => (
              <div key={c.key} className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-semibold text-slate-800">{c.name}</div>
                <div className="text-slate-600">
                  {c.score !== null ? `${c.score}%` : "Insufficient Data"} ({c.weight}%)
                  {c.weighted_contribution > 0 ? ` · +${c.weighted_contribution} pts` : ""}
                </div>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-slate-100 space-y-3">
            <AcademicReadinessPanel userRole="Student" />
            <TechnicalReadinessPanel userRole="Student" />
            <AptitudeReadinessPanel userRole="Student" />
            <CodingReadinessPanel userRole="Student" />
            <InterviewReadinessPanel userRole="Student" />
            <SkillGapPanel userRole="Student" />
            <RecommendationsPanel userRole="Student" />
            <ScoreHistoryPanel userRole="Student" />
          </div>
        </div>
      )}

      {myNotifications.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2 text-xs">
          <h2 className="text-sm font-bold text-slate-900">My Training Notifications</h2>
          <div className="space-y-1.5">
            {myNotifications.slice(0, 5).map((n) => (
              <div key={n._id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <div>
                  <span className="font-semibold text-slate-900">{n.title}</span>
                  <span className="text-slate-500"> — {n.message}</span>
                </div>
                <span className="text-[10px] text-slate-400">{n.is_read ? "Read" : "Unread"}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {myCalendarEvents.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2 text-xs">
          <h2 className="text-sm font-bold text-slate-900">My Training Calendar</h2>
          <div className="space-y-1.5">
            {myCalendarEvents.slice(0, 6).map((ev) => (
              <div key={`${ev.source}_${ev.id}`} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="font-semibold text-slate-900">{ev.title} ({ev.event_type})</span>
                <span className="text-slate-500">{new Date(ev.start_datetime).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {myCertificates.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-slate-900">My Training Certificates</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {myCertificates.map((c) => (
              <div key={c._id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900">{c.training_program_id?.title || "Training Certificate"}</div>
                  <div className="text-slate-500">
                    ID: <b>{c.certificate_id}</b> · Status: <b>{c.certificate_status}</b>
                  </div>
                </div>
                {c.certificate_status === "ISSUED" && (
                  <a
                    href={`/api/certificates/${c._id}/download`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1 rounded bg-emerald-600 text-white font-semibold"
                  >
                    Download PDF
                  </a>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {enrolledBatches.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
          <h2 className="text-sm font-bold text-slate-900">My Assigned Training Batches</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            {enrolledBatches.map((b) => (
              <div key={b._id} className="p-3 rounded-lg bg-indigo-50/40 border border-indigo-100">
                <div className="font-bold text-slate-900">
                  {b.batch_name} ({b.batch_code})
                </div>
                <div className="text-slate-600">
                  Mode: {b.mode || "Hybrid"} · Status: {b.status}
                  {b.location_or_link ? ` · ${b.location_or_link}` : ""}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {upcoming.length > 0 && (
        <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-2">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <FiCalendar className="text-indigo-600" /> Upcoming Training Sessions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            {upcoming.map((s) => (
              <div key={s._id} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-800">{s.title}</div>
                <div className="text-slate-500">
                  {new Date(s.session_date).toLocaleDateString()} · {s.start_time}-{s.end_time} ({s.mode})
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white p-5 rounded-2xl border border-slate-200 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Training Programs</h2>
        {available.length === 0 ? (
          <p className="text-xs text-slate-500">No training programs published yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            {available.map((p) => {
              const isEnrolled = enrolled.some((ep) => String(ep._id) === String(p._id));
              return (
                <div key={p._id} className="p-4 rounded-xl border border-slate-200 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-indigo-700">{p.program_code}</span>
                      {isEnrolled && (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                          <FiCheckCircle /> Enrolled
                        </span>
                      )}
                    </div>
                    <h3 className="font-bold text-slate-900 text-sm mt-1">{p.title}</h3>
                    <p className="text-slate-500">{p.category} · {p.level} · {p.mode}</p>
                  </div>
                  <div className="flex gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => inspectProgram(p)}
                      className="px-3 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold"
                    >
                      View Curriculum & Materials
                    </button>
                    {!isEnrolled && p.allow_self_enrollment && (
                      <button
                        type="button"
                        onClick={() => handleSelfEnroll(p)}
                        className="px-3 py-1 rounded bg-emerald-600 text-white font-semibold"
                      >
                        Self Enroll
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {activeProgram && (
        <div className="bg-white p-5 rounded-2xl border border-indigo-200 space-y-3 text-xs">
          <h3 className="font-bold text-slate-900 text-sm">{activeProgram.title} — Curriculum & Materials</h3>
          <div>
            <div className="font-semibold text-slate-700 mb-1">Modules ({modules.length})</div>
            {modules.map((m) => (
              <div key={m._id} className="p-2 rounded bg-slate-50 border border-slate-100 mb-1">
                #{m.sequence} {m.module_name} ({m.estimated_hours}h)
              </div>
            ))}
          </div>
          <div>
            <div className="font-semibold text-slate-700 mb-1">Materials ({materials.length})</div>
            {materials.map((mat) => (
              <a
                key={mat._id}
                href={mat.file_url}
                target="_blank"
                rel="noreferrer"
                className="block p-2 rounded bg-indigo-50 text-indigo-700 font-semibold mb-1"
              >
                {mat.title} ({mat.material_type})
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentTrainingDashboard;
