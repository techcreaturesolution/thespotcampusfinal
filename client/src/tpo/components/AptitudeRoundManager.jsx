import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCheckCircle, FiClock, FiPlus, FiPlay, FiTrash2, FiAward, FiUsers } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { APTITUDE_VISIBILITY_OPTIONS, validateAptitudeConfigForm } from "../../utils/aptitudeRound";

const AptitudeRoundManager = ({
  examId: initialExamId,
  placementDriveId,
  stageId,
  jobId,
  assessmentKind = "APTITUDE",
  onConfigured,
}) => {
  const apiBase = assessmentKind === "MCQ" ? "/mcq" : "/aptitude";
  const labelPrefix = assessmentKind === "MCQ" ? "MCQ" : "Aptitude";
  const [examId, setExamId] = useState(initialExamId || "");
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(false);

  const [configForm, setConfigForm] = useState({
    title: assessmentKind === "MCQ" ? "Placement MCQ Assessment" : "Placement Aptitude Assessment",
    instructions: "Read all questions carefully. Auto-submits when time expires.",
    duration_minutes: 45,
    passing_marks: 10,
    passing_percentage: 40,
    negative_marking_enabled: false,
    default_negative_marks: 0.25,
    randomize_questions: true,
    randomize_options: true,
    max_attempts: 1,
    result_visibility: "published_only",
    window_start_at: "",
    window_end_at: "",
  });

  const [questionForm, setQuestionForm] = useState({
    questionText: "",
    questionType: "single",
    marks: 1,
    negative_marks: 0,
    explanation: "",
    options: [
      { optionText: "", isCorrect: true },
      { optionText: "", isCorrect: false },
      { optionText: "", isCorrect: false },
      { optionText: "", isCorrect: false },
    ],
  });

  const loadDashboard = async (idToLoad) => {
    if (!idToLoad) return;
    setLoading(true);
    try {
      const { data } = await customFetch.get(`/aptitude/${idToLoad}/dashboard`);
      setDashboard(data);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load aptitude dashboard");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (examId) loadDashboard(examId);
  }, [examId]);

  const handleCreateConfig = async (e) => {
    e.preventDefault();
    const check = validateAptitudeConfigForm(configForm);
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
      toast.success(`${labelPrefix} round configured`);
      setExamId(data.exam._id);
      if (onConfigured) onConfigured(data.exam);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to create aptitude round");
    }
  };

  const handleAddQuestion = async (e) => {
    e.preventDefault();
    if (!examId) return;
    try {
      await customFetch.post(`/aptitude/${examId}/questions`, questionForm);
      toast.success("Question added");
      setQuestionForm({
        questionText: "",
        questionType: "single",
        marks: 1,
        negative_marks: 0,
        explanation: "",
        options: [
          { optionText: "", isCorrect: true },
          { optionText: "", isCorrect: false },
          { optionText: "", isCorrect: false },
          { optionText: "", isCorrect: false },
        ],
      });
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to add question");
    }
  };

  const handleDeleteQuestion = async (questionId) => {
    if (!examId) return;
    try {
      await customFetch.delete(`/aptitude/${examId}/questions/${questionId}`);
      toast.success("Question deleted");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to delete question");
    }
  };

  const handleToggleQuestionActive = async (question) => {
    if (!examId) return;
    try {
      await customFetch.patch(`${apiBase}/${examId}/questions/${question._id}/active`, {
        is_active: question.is_active === false,
      });
      toast.success(question.is_active === false ? "Question activated" : "Question deactivated");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to update question status");
    }
  };

  const handleLifecycle = async (action) => {
    if (!examId) return;
    try {
      await customFetch.patch(`/aptitude/${examId}/lifecycle`, {
        action,
        window_start_at: configForm.window_start_at || undefined,
        window_end_at: configForm.window_end_at || undefined,
      });
      toast.success(`Aptitude round ${action}d`);
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || `Failed to ${action} aptitude round`);
    }
  };

  const handlePublishResults = async () => {
    if (!examId) return;
    try {
      await customFetch.post(`/aptitude/${examId}/publish-results`);
      toast.success("Aptitude results published");
      await loadDashboard(examId);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to publish results");
    }
  };

  if (!examId) {
    return (
      <form onSubmit={handleCreateConfig} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h3 className="text-base font-extrabold text-slate-800">Configure Aptitude Round</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Test Title *</label>
            <input
              type="text"
              required
              value={configForm.title}
              onChange={(e) => setConfigForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Duration (minutes)</label>
            <input
              type="number"
              min="1"
              max="360"
              value={configForm.duration_minutes}
              onChange={(e) => setConfigForm((p) => ({ ...p, duration_minutes: e.target.value }))}
              className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Passing Percentage (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              value={configForm.passing_percentage}
              onChange={(e) => setConfigForm((p) => ({ ...p, passing_percentage: e.target.value }))}
              className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1">Result Visibility</label>
            <select
              value={configForm.result_visibility}
              onChange={(e) => setConfigForm((p) => ({ ...p, result_visibility: e.target.value }))}
              className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
            >
              {APTITUDE_VISIBILITY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-4 text-xs font-semibold text-slate-700">
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={configForm.negative_marking_enabled}
              onChange={(e) => setConfigForm((p) => ({ ...p, negative_marking_enabled: e.target.checked }))}
            />
            Negative Marking
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={configForm.randomize_questions}
              onChange={(e) => setConfigForm((p) => ({ ...p, randomize_questions: e.target.checked }))}
            />
            Randomize Questions
          </label>
          <label className="inline-flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={configForm.randomize_options}
              onChange={(e) => setConfigForm((p) => ({ ...p, randomize_options: e.target.checked }))}
            />
            Randomize Options
          </label>
        </div>
        <button type="submit" className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold">
          Create Aptitude Test
        </button>
      </form>
    );
  }

  const exam = dashboard?.exam;
  const stats = dashboard?.stats || {};
  const attempts = dashboard?.attempts || [];
  const questionAnalytics = dashboard?.questionAnalytics || [];

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-indigo-50 text-indigo-700">
            {exam?.lifecycle_status || "CONFIGURED"}
          </span>
          <h3 className="text-lg font-extrabold text-slate-800 mt-1">{exam?.title}</h3>
          <p className="text-xs text-slate-500">
            {exam?.noOfQuestion || 0} Questions · {exam?.total_marks || 0} Marks · {exam?.timeLimit || 60} mins
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => handleLifecycle("open")} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1">
            <FiPlay className="w-3.5 h-3.5" /> Open Test
          </button>
          <button type="button" onClick={() => handleLifecycle("close")} className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1">
            <FiClock className="w-3.5 h-3.5" /> Close Test
          </button>
          <button type="button" onClick={handlePublishResults} className="px-3 py-1.5 rounded-xl bg-[#3730a3] text-white text-xs font-bold inline-flex items-center gap-1">
            <FiAward className="w-3.5 h-3.5" /> Publish Results
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Eligible", value: stats.totalEligible ?? 0 },
          { label: "Submitted", value: stats.totalSubmitted ?? 0 },
          { label: "Passed / Failed", value: `${stats.passed ?? 0} / ${stats.failed ?? 0} (${stats.passPercentage ?? 0}%)` },
          { label: "Avg / High", value: `${stats.averageScore ?? 0} / ${stats.highestScore ?? 0}` },
        ].map((item) => (
          <div key={item.label} className="bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-[11px] font-bold text-slate-500 uppercase">{item.label}</p>
            <p className="text-lg font-extrabold text-slate-800 mt-1">{item.value}</p>
          </div>
        ))}
      </div>

      {/* Question Bank */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <h4 className="text-sm font-extrabold text-slate-800">Questions ({exam?.questions?.length || 0})</h4>
        <div className="space-y-2">
          {(exam?.questions || []).map((q, idx) => (
            <div key={q._id || idx} className="flex items-start justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/50">
              <div>
                <p className="text-xs font-bold text-slate-800">Q{idx + 1}. {q.questionText}</p>
                <p className="text-[11px] text-slate-500 mt-1">
                  {q.questionType} · {q.marks} marks · {q.options?.length || 0} options
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleToggleQuestionActive(q)}
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[10px] font-bold text-slate-700"
                >
                  {q.is_active === false ? "Activate" : "Deactivate"}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteQuestion(q._id)}
                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                >
                  <FiTrash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddQuestion} className="border-t border-slate-100 pt-4 space-y-3">
          <h5 className="text-xs font-extrabold text-slate-700 flex items-center gap-1">
            <FiPlus className="w-3.5 h-3.5" /> Add Question
          </h5>
          <input
            type="text"
            required
            placeholder="Question text..."
            value={questionForm.questionText}
            onChange={(e) => setQuestionForm((p) => ({ ...p, questionText: e.target.value }))}
            className="w-full px-3 py-2 text-xs font-semibold border border-slate-200 rounded-xl"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {questionForm.options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={opt.isCorrect}
                  onChange={(e) =>
                    setQuestionForm((p) => ({
                      ...p,
                      options: p.options.map((o, i) =>
                        i === idx
                          ? { ...o, isCorrect: e.target.checked }
                          : p.questionType === "single" && e.target.checked
                            ? { ...o, isCorrect: false }
                            : o,
                      ),
                    }))
                  }
                />
                <input
                  type="text"
                  required
                  placeholder={`Option ${idx + 1}`}
                  value={opt.optionText}
                  onChange={(e) =>
                    setQuestionForm((p) => ({
                      ...p,
                      options: p.options.map((o, i) => (i === idx ? { ...o, optionText: e.target.value } : o)),
                    }))
                  }
                  className="flex-1 px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            ))}
          </div>
          <button type="submit" disabled={loading} className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold">
            Save Question
          </button>
        </form>
      </div>

      {/* Question Analytics */}
      {questionAnalytics.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h4 className="text-sm font-extrabold text-slate-800 mb-3">Question Analytics</h4>
          <div className="space-y-2">
            {questionAnalytics.map((qa, idx) => (
              <div key={qa.question_id || idx} className="p-2.5 rounded-xl border border-slate-100 bg-slate-50/50 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800 truncate max-w-md">Q{idx + 1}. {qa.questionText}</span>
                <span className="text-slate-600 font-bold shrink-0">
                  {qa.correct}/{qa.attempts} correct ({qa.accuracyPercentage}%)
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Attempts Monitoring */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <h4 className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5 mb-3">
          <FiUsers className="w-4 h-4 text-[#3730a3]" /> Candidate Attempts ({attempts.length})
        </h4>
        {attempts.length === 0 ? (
          <p className="text-xs text-slate-500">No student attempts recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <th className="py-2">Student</th>
                  <th className="py-2">Attempt</th>
                  <th className="py-2">Score</th>
                  <th className="py-2">Result</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {attempts.map((a) => (
                  <tr key={a._id} className="border-b border-slate-100">
                    <td className="py-2 font-bold text-slate-800">{a.student_id?.student_name || "Student"}</td>
                    <td className="py-2">#{a.attempt_number || 1}</td>
                    <td className="py-2">{a.final_score ?? a.score ?? 0} / {a.max_score ?? 0} ({a.percentage ?? 0}%)</td>
                    <td className="py-2">
                      {a.passed === true ? (
                        <span className="text-emerald-700 font-bold inline-flex items-center gap-1"><FiCheckCircle /> PASS</span>
                      ) : a.passed === false ? (
                        <span className="text-rose-700 font-bold">FAIL</span>
                      ) : (
                        "Pending"
                      )}
                    </td>
                    <td className="py-2 uppercase text-[10px] font-bold">{a.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AptitudeRoundManager;
