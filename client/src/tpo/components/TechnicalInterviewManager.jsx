import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiVideo, FiAward, FiCalendar } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { validateTechnicalInterviewForm } from "../../utils/technicalInterviewRound";

const TechnicalInterviewManager = ({
  examId: initialExamId,
  placementDriveId,
  stageId,
  jobId,
  assessmentKind = "TECHNICAL_INTERVIEW",
  onConfigured,
}) => {
  const isHr = assessmentKind === "HR_INTERVIEW";
  const apiBase = isHr ? "/hr-interviews" : "/technical-interviews";
  const [examId, setExamId] = useState(initialExamId || "");
  const [dashboard, setDashboard] = useState(null);

  const [configForm, setConfigForm] = useState({
    title: isHr ? "HR Interview Round" : "Technical Interview Round",
    instructions: isHr
      ? "Be ready to discuss your career goals, culture fit, and experiences."
      : "Be ready to discuss your projects, CS fundamentals, and problem-solving.",
    duration_minutes: isHr ? 30 : 45,
    total_marks: 100,
    passing_marks: isHr ? 60 : 50,
  });

  const loadDashboard = async (idToLoad) => {
    if (!idToLoad) return;
    try {
      const { data } = await customFetch.get(`${apiBase}/${idToLoad}/dashboard`);
      setDashboard(data);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load technical interview dashboard");
    }
  };

  useEffect(() => {
    if (examId) loadDashboard(examId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId]);

  const handleCreate = async (e) => {
    e.preventDefault();
    const check = validateTechnicalInterviewForm(configForm);
    if (!check.valid) {
      toast.error(check.error);
      return;
    }
    try {
      const { data } = await customFetch.post(apiBase, {
        ...configForm,
        assessment_kind: assessmentKind,
        placement_drive_id: placementDriveId || undefined,
        stage_id: stageId || undefined,
        job_id: jobId || undefined,
      });
      toast.success(`${isHr ? "HR" : "Technical"} interview round configured`);
      setExamId(data.exam._id);
      if (onConfigured) onConfigured(data.exam);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to configure technical interview round");
    }
  };

  const handlePublish = async () => {
    try {
      await customFetch.post(`/technical-interviews/${examId}/publish-results`);
      toast.success("Technical interview results published");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to publish results");
    }
  };

  if (!examId) {
    return (
      <form onSubmit={handleCreate} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="text-base font-extrabold text-slate-800 flex items-center gap-2">
          <FiVideo className="text-[#3730a3]" /> Configure Technical Interview Round
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Title *</label>
            <input
              type="text"
              required
              value={configForm.title}
              onChange={(e) => setConfigForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Duration (minutes)</label>
            <input
              type="number"
              min="1"
              max="240"
              value={configForm.duration_minutes}
              onChange={(e) => setConfigForm((p) => ({ ...p, duration_minutes: Number(e.target.value) }))}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <button type="submit" className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold">
          Create Technical Interview Round
        </button>
      </form>
    );
  }

  const exam = dashboard?.exam;
  const stats = dashboard?.stats || {};
  const sessions = dashboard?.sessions || [];

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex items-center justify-between">
        <div>
          <h3 className="text-lg font-extrabold text-slate-800">{exam?.title}</h3>
          <p className="text-xs text-slate-500">
            Scheduled: {stats.scheduled ?? 0} · Evaluated: {stats.evaluated ?? 0} · Pass Rate: {stats.passPercentage ?? 0}%
          </p>
        </div>
        <button type="button" onClick={handlePublish} className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold inline-flex items-center gap-1">
          <FiAward /> Publish Results
        </button>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h4 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5 mb-3">
          <FiCalendar /> Interview Sessions ({sessions.length})
        </h4>
        {sessions.length === 0 ? (
          <p className="text-xs text-slate-500">No interview sessions scheduled yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {sessions.map((s) => (
              <div key={s._id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                <div>
                  <p className="font-bold text-slate-800">{s.student_id?.student_name || "Candidate"}</p>
                  <p className="text-slate-500">{new Date(s.scheduled_at).toLocaleString()} · {s.interview_format}</p>
                </div>
                <span className="font-bold uppercase text-[10px] px-2 py-1 rounded bg-slate-100">
                  {s.session_lifecycle}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default TechnicalInterviewManager;
