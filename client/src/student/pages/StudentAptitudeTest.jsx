import React, { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiClock, FiCheckCircle, FiAlertCircle, FiSend } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { formatRemainingSeconds } from "../../utils/aptitudeRound";

const StudentAptitudeTest = () => {
  const { examId } = useParams();
  const [searchParams] = useSearchParams();
  const applicationId = searchParams.get("applicationId");

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answersMap, setAnswersMap] = useState({});
  const [remainingSec, setRemainingSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState(null);

  const fetchOverview = async () => {
    setLoading(true);
    try {
      const qs = applicationId ? `?applicationId=${encodeURIComponent(applicationId)}` : "";
      const { data } = await customFetch.get(`/aptitude/${examId}/student/overview${qs}`);
      setOverview(data);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load aptitude round");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [examId, applicationId]);

  useEffect(() => {
    if (!activeAttempt?.expires_at) return undefined;
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(activeAttempt.expires_at).getTime() - Date.now()) / 1000));
      setRemainingSec(diff);
      if (diff === 0 && !submitting) {
        handleSubmit("timeout");
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAttempt]);

  const handleStart = async () => {
    try {
      const { data } = await customFetch.post(`/aptitude/${examId}/student/start`, {
        application_id: applicationId || undefined,
      });
      setActiveAttempt(data);
      setQuestions(data.questions || []);
      setCurrentIdx(0);
      setAnswersMap({});
      toast.success("Aptitude test started");
    } catch (error) {
      toast.error(error.response?.data?.msg || "Unable to start aptitude test");
    }
  };

  const handleSelectOption = async (question, optionId) => {
    const qId = String(question._id);
    const prev = answersMap[qId] || [];
    const nextSelected =
      question.questionType === "multiple"
        ? prev.includes(optionId)
          ? prev.filter((id) => id !== optionId)
          : [...prev, optionId]
        : [optionId];

    const updated = { ...answersMap, [qId]: nextSelected };
    setAnswersMap(updated);

    if (activeAttempt?.attempt_id) {
      try {
        const payload = Object.entries(updated).map(([question_id, selectedOption]) => ({
          question_id,
          selectedOption,
        }));
        await customFetch.patch(`/aptitude/student/attempts/${activeAttempt.attempt_id}/answers`, {
          answers: payload,
        });
      } catch {
        // Non-blocking auto-save
      }
    }
  };

  const handleSubmit = async (reason = "manual") => {
    if (!activeAttempt?.attempt_id || submitting) return;
    setSubmitting(true);
    try {
      const payload = Object.entries(answersMap).map(([question_id, selectedOption]) => ({
        question_id,
        selectedOption,
      }));
      const { data } = await customFetch.post(`/aptitude/student/attempts/${activeAttempt.attempt_id}/submit`, {
        answers: payload,
        submission_reason: reason,
      });
      setSubmissionResult(data);
      setActiveAttempt(null);
      toast.success("Aptitude test submitted");
      await fetchOverview();
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to submit aptitude test");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm font-semibold text-slate-500">Loading aptitude round...</div>;
  }

  if (!overview?.exam) {
    return (
      <div className="max-w-xl mx-auto mt-10 p-6 bg-white rounded-2xl border border-slate-200 text-center">
        <FiAlertCircle className="w-8 h-8 text-rose-500 mx-auto mb-2" />
        <h2 className="text-base font-bold text-slate-800">Aptitude Round Unavailable</h2>
        <p className="text-xs text-slate-500 mt-1">You are not authorized or this test is not available.</p>
      </div>
    );
  }

  const { exam, attempts = [] } = overview;

  if (activeAttempt && questions.length > 0) {
    const currentQ = questions[currentIdx];
    const selected = answersMap[String(currentQ._id)] || [];
    const answeredCount = Object.values(answersMap).filter((arr) => arr.length > 0).length;

    return (
      <div className="max-w-5xl mx-auto p-4 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-800">{exam.title}</h2>
            <p className="text-xs text-slate-500">
              Question {currentIdx + 1} of {questions.length} · Answered {answeredCount}/{questions.length}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 font-extrabold text-xs border border-amber-200">
              <FiClock className="w-4 h-4" /> {formatRemainingSeconds(remainingSec)}
            </span>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit("manual")}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold"
            >
              <FiSend className="w-3.5 h-3.5" /> Submit Test
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-3 bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <p className="text-sm font-bold text-slate-800">
              Q{currentIdx + 1}. {currentQ.questionText}
            </p>
            <div className="space-y-2">
              {currentQ.options.map((opt) => {
                const optId = String(opt._id);
                const checked = selected.includes(optId);
                return (
                  <label
                    key={optId}
                    className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer text-xs font-semibold ${
                      checked ? "border-[#3730a3] bg-indigo-50/40 text-indigo-900" : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type={currentQ.questionType === "multiple" ? "checkbox" : "radio"}
                      name={`q-${currentQ._id}`}
                      checked={checked}
                      onChange={() => handleSelectOption(currentQ, optId)}
                    />
                    <span>{opt.optionText}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-between pt-4 border-t border-slate-100">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={currentIdx >= questions.length - 1}
                onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <h4 className="text-xs font-extrabold text-slate-700 uppercase mb-3">Question Palette</h4>
            <div className="grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const isAnswered = (answersMap[String(q._id)] || []).length > 0;
                return (
                  <button
                    key={q._id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`h-8 rounded-lg text-xs font-bold border ${
                      idx === currentIdx
                        ? "border-[#3730a3] bg-[#3730a3] text-white"
                        : isAnswered
                          ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                          : "border-slate-200 bg-white text-slate-600"
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
        <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded bg-indigo-50 text-indigo-700">
          {exam.lifecycle_status}
        </span>
        <h1 className="text-xl font-extrabold text-slate-800">{exam.title}</h1>
        <p className="text-xs text-slate-600 whitespace-pre-line">{exam.instructions || "Complete the test within the allotted time."}</p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-slate-500 font-bold">Duration</p>
            <p className="font-extrabold text-slate-800">{exam.duration_minutes} mins</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-slate-500 font-bold">Questions</p>
            <p className="font-extrabold text-slate-800">{exam.noOfQuestion}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-slate-500 font-bold">Total Marks</p>
            <p className="font-extrabold text-slate-800">{exam.total_marks}</p>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-slate-500 font-bold">Attempts</p>
            <p className="font-extrabold text-slate-800">{attempts.length} / {exam.max_attempts}</p>
          </div>
        </div>
        {attempts.length < exam.max_attempts && (
          <button
            type="button"
            onClick={handleStart}
            className="mt-3 px-5 py-2.5 rounded-xl bg-[#3730a3] text-white text-xs font-bold hover:bg-indigo-800"
          >
            Start Aptitude Test
          </button>
        )}
      </div>

      {submissionResult && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center gap-3 text-xs text-emerald-900">
          <FiCheckCircle className="w-5 h-5 text-emerald-600 shrink-0" />
          <div>
            <p className="font-bold">Attempt Submitted Successfully</p>
            {submissionResult.result_visible && submissionResult.result ? (
              <p>Score: {submissionResult.result.final_score}/{submissionResult.result.max_score} ({submissionResult.result.percentage}%)</p>
            ) : (
              <p>Results will be visible once published by the placement team.</p>
            )}
          </div>
        </div>
      )}

      {attempts.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
          <h3 className="text-sm font-extrabold text-slate-800">Your Attempts</h3>
          {attempts.map((a) => (
            <div key={a._id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
              <div>
                <p className="font-bold text-slate-800">Attempt #{a.attempt_number} · {a.status.toUpperCase()}</p>
                {a.submission_reason && <p className="text-slate-500">Reason: {a.submission_reason}</p>}
              </div>
              {a.result ? (
                <div className="text-right font-bold">
                  <p>{a.result.score} / {a.result.max_score} ({a.result.percentage}%)</p>
                  <p className={a.result.passed ? "text-emerald-700" : "text-rose-700"}>
                    {a.result.passed ? "PASSED" : "FAILED"}
                  </p>
                </div>
              ) : (
                <span className="text-slate-400 font-semibold">Result Pending Publication</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default StudentAptitudeTest;
