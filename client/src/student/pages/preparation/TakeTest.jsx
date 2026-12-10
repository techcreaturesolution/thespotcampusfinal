import React, { useState, useEffect, useCallback, useRef } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiClock, FiChevronLeft, FiChevronRight, FiFlag, FiBookmark } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const TakeTest = () => {
  const { attemptId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const [questions, setQuestions] = useState(location.state?.questions || []);
  const [attempt, setAttempt] = useState(location.state?.attempt || null);
  const [currentIdx, setCurrentIdx] = useState(location.state?.last_question_index || 0);
  const [answers, setAnswers] = useState({});
  const [markedForReview, setMarkedForReview] = useState({});
  const [timeLeft, setTimeLeft] = useState(location.state?.remainingSeconds ?? null);
  const [submitting, setSubmitting] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState("");
  const [isOnline, setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [resumedBanner, setResumedBanner] = useState(Boolean(location.state?.resumed));
  const saveSeqRef = useRef(0);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const persistAnswer = useCallback(
    async (qId, optionIdx, reviewFlag, qIdx = currentIdx) => {
      const currentAttemptId = attemptId || attempt?._id;
      if (!currentAttemptId || submitting) return;
      saveSeqRef.current += 1;
      setAutosaveStatus("Saving...");
      try {
        const { data } = await customFetch.post(`/preparation/mock-tests/save/${currentAttemptId}`, {
          answers: [
            {
              question_id: qId,
              selected_option: optionIdx !== undefined ? optionIdx : -1,
              marked_for_review: Boolean(reviewFlag),
              client_seq: saveSeqRef.current,
            },
          ],
          last_question_index: qIdx,
        });
        if (data?.remaining_seconds !== undefined) {
          setTimeLeft(data.remaining_seconds);
        }
        setAutosaveStatus("Saved");
      } catch (err) {
        if (err?.response?.status === 409 && err?.response?.data?.code === "ATTEMPT_EXPIRED") {
          toast.info("Time expired. Your test was auto-submitted.");
          navigate(`/dashboard/student/preparation/test-result/${currentAttemptId}`, { replace: true });
          return;
        }
        setAutosaveStatus("Offline — retrying on submit");
      }
    },
    [attemptId, attempt, currentIdx, submitting, navigate],
  );

  const handleAnswer = (qId, optionIdx) => {
    setAnswers((prev) => {
      const next = { ...prev, [qId]: optionIdx };
      persistAnswer(qId, optionIdx, markedForReview[qId]);
      return next;
    });
  };

  const toggleMarkForReview = (qId) => {
    setMarkedForReview((prev) => {
      const nextFlag = !prev[qId];
      const next = { ...prev, [qId]: nextFlag };
      persistAnswer(qId, answers[qId], nextFlag);
      return next;
    });
  };

  const handleSubmit = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    const answerPayload = questions.map((q) => ({
      question_id: q._id,
      selected_option: answers[q._id] !== undefined ? answers[q._id] : -1,
      marked_for_review: Boolean(markedForReview[q._id]),
      time_spent_seconds: 0,
    }));
    try {
      await customFetch.post(`/preparation/mock-tests/submit/${attemptId || attempt._id}`, {
        answers: answerPayload,
      });
      toast.success("Test submitted successfully!");
      navigate(`/dashboard/student/preparation/test-result/${attemptId || attempt._id}`, { replace: true });
    } catch (err) {
      if (err?.response?.status === 409 && err?.response?.data?.code === "DUPLICATE_SUBMISSION") {
        navigate(`/dashboard/student/preparation/test-result/${attemptId || attempt._id}`, { replace: true });
        return;
      }
      toast.error("Failed to submit test");
      setSubmitting(false);
    }
  }, [submitting, answers, markedForReview, questions, attemptId, attempt, navigate]);

  const formatTime = (s) => {
    if (s === null) return "--:--";
    return `${Math.floor(s / 60)
      .toString()
      .padStart(2, "0")}:${(s % 60).toString().padStart(2, "0")}`;
  };

  useEffect(() => {
    if ((!attempt || !questions.length) && attemptId) {
      customFetch
        .get(`/preparation/mock-tests/attempt/${attemptId}/recover`)
        .then(({ data }) => {
          if (data.expired || data.attempt?.status === "completed") {
            navigate(`/dashboard/student/preparation/test-result/${attemptId}`, { replace: true });
          } else {
            setAttempt(data.attempt);
            setQuestions(data.questions || []);
            setResumedBanner(true);
            if (typeof data.last_question_index === "number") {
              setCurrentIdx(data.last_question_index);
            }
            if (data.remaining_seconds !== undefined) {
              setTimeLeft(data.remaining_seconds);
            }
            if (Array.isArray(data.attempt?.answers)) {
              const loadedAnswers = {};
              const loadedReviews = {};
              data.attempt.answers.forEach((ans) => {
                const qId = ans.question_id?._id || ans.question_id;
                const opt = ans.selected_option !== undefined ? ans.selected_option : ans.selected_option_index;
                if (qId && opt !== undefined && opt !== null && opt !== -1) {
                  loadedAnswers[qId] = opt;
                }
                if (qId && ans.marked_for_review) {
                  loadedReviews[qId] = true;
                }
              });
              setAnswers(loadedAnswers);
              setMarkedForReview(loadedReviews);
            }
          }
        })
        .catch(() => navigate("/dashboard/student/preparation/mock-tests", { replace: true }));
    }
  }, [attemptId, attempt, questions.length, navigate]);

  useEffect(() => {
    if (!attempt || timeLeft !== null) return;
    const durationMs = (attempt.mock_test_id?.duration_minutes || 30) * 60 * 1000;
    const elapsed = Date.now() - new Date(attempt.started_at).getTime();
    const remaining = Math.max(0, durationMs - elapsed);
    setTimeLeft(Math.floor(remaining / 1000));
  }, [attempt, timeLeft]);

  useEffect(() => {
    if (timeLeft === null) return;
    if (timeLeft <= 0 && attempt && questions.length > 0) {
      handleSubmit();
      return;
    }
    const timer = setInterval(() => setTimeLeft((t) => Math.max(0, t - 1)), 1000);
    return () => clearInterval(timer);
  }, [timeLeft, attempt, questions.length, handleSubmit]);

  const currentQ = questions[currentIdx];
  const answeredCount = Object.keys(answers).length;

  if (!questions.length) {
    return (
      <div className="max-w-4xl mx-auto py-16 text-center animate-pulse">
        <p className="text-slate-400 font-medium">Loading test questions...</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-2 text-left animate-fade-in">
      {/* Sticky Header Panel */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 mb-6 flex items-center justify-between sticky top-0 z-10 shadow-sm backdrop-blur-md bg-white/95">
        <div className="flex items-center gap-3">
          <span className="bg-slate-100 text-slate-700 px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider">
            Q {currentIdx + 1} / {questions.length}
          </span>
          <span className="text-xs text-slate-450 font-semibold hidden sm:inline">
            {answeredCount} Answered
          </span>
          {!isOnline && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
              Offline
            </span>
          )}
          {autosaveStatus && (
            <span className="text-[11px] font-semibold text-slate-500 hidden md:inline">
              {autosaveStatus}
            </span>
          )}
        </div>

        <div className="flex items-center gap-4">
          <div
            className={`flex items-center gap-1.5 font-mono text-sm font-black border rounded-full px-4 py-1.5 shadow-sm transition-colors ${
              timeLeft !== null && timeLeft < 60
                ? "bg-rose-50 border-rose-200 text-rose-600 animate-pulse"
                : "bg-slate-50 border-slate-200 text-slate-700"
            }`}
          >
            <FiClock className="w-4 h-4" /> {formatTime(timeLeft)}
          </div>

          <button
            onClick={() => {
              if (window.confirm("Are you sure you want to submit the test now?")) {
                handleSubmit();
              }
            }}
            disabled={submitting}
            className="flex items-center gap-1.5 bg-rose-600 text-white hover:bg-rose-700 px-4 py-2 rounded-full text-xs font-bold shadow-md hover:shadow-lg disabled:opacity-50 transition-all"
          >
            <FiFlag className="w-3.5 h-3.5" /> Submit Test
          </button>
        </div>
      </div>

      {/* Recovery Banner */}
      {resumedBanner && (
        <div className="mb-4 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs font-semibold text-indigo-800">
          Session recovered: saved answers and server-synchronized timer restored.
        </div>
      )}

      {/* Main Active Question Card */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 shadow-sm mb-6 transition-all duration-300">
        <div className="flex items-center justify-between mb-4">
          <span className="inline-block bg-[#2563eb]/5 text-[#2563eb] border border-[#2563eb]/10 px-3 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider">
            Question {currentIdx + 1}
          </span>
          <button
            type="button"
            onClick={() => toggleMarkForReview(currentQ?._id)}
            className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold border transition ${
              markedForReview[currentQ?._id]
                ? "bg-amber-50 border-amber-300 text-amber-700"
                : "bg-slate-50 border-slate-200 text-slate-600"
            }`}
          >
            <FiBookmark className="w-3 h-3" />
            {markedForReview[currentQ?._id] ? "Marked for Review" : "Mark for Review"}
          </button>
        </div>

        <h2 className="text-slate-800 text-base sm:text-lg font-bold mb-6 leading-relaxed">
          {currentQ?.question_text}
        </h2>

        {/* Options */}
        <div className="space-y-3">
          {currentQ?.options.map((opt, idx) => {
            const isSelected = answers[currentQ._id] === idx;

            return (
              <button
                key={idx}
                onClick={() => handleAnswer(currentQ._id, idx)}
                className={`w-full text-left px-5 py-4 rounded-2xl border transition-all text-sm flex items-center gap-3 ${
                  isSelected
                    ? "border-indigo-500 bg-indigo-50/50 text-[#3730a3] font-bold"
                    : "border-slate-250 text-slate-700 hover:border-indigo-300 hover:bg-indigo-50/50 cursor-pointer"
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0 transition-colors ${
                    isSelected ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-650"
                  }`}
                >
                  {String.fromCharCode(65 + idx)}
                </span>
                <span>{opt.text}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Navigation Row */}
      <div className="flex justify-between items-center mb-8 gap-4">
        <button
          onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          disabled={currentIdx === 0}
          className="flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition-colors disabled:opacity-50 shadow-sm"
        >
          <FiChevronLeft className="w-4 h-4" /> Previous
        </button>

        <button
          onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
          disabled={currentIdx === questions.length - 1}
          className="flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition-colors disabled:opacity-50 shadow-sm"
        >
          Next <FiChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Circular Question Palette */}
      <div className="bg-white rounded-3xl border border-slate-200 p-6 shadow-sm">
        <p className="text-xs text-slate-450 font-black uppercase tracking-wider mb-4">
          Question Palette
        </p>
        <div className="flex flex-wrap gap-2">
          {questions.map((q, i) => {
            const isActive = i === currentIdx;
            const isAnswered = answers[q._id] !== undefined;

            let paletteStyle = "bg-slate-50 text-slate-650 hover:bg-slate-100 border border-slate-200";
            if (isActive) {
              paletteStyle = "vibrant-btn text-white border-transparent shadow-sm";
            } else if (isAnswered) {
              paletteStyle = "bg-emerald-50 text-emerald-700 border border-emerald-150";
            }

            return (
              <button
                key={q._id}
                onClick={() => setCurrentIdx(i)}
                className={`w-9 h-9 rounded-full text-xs font-black transition-all flex items-center justify-center ${paletteStyle}`}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default TakeTest;

