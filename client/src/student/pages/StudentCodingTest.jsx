import React, { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiClock, FiPlay, FiSend, FiCheckCircle } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { formatRemainingSeconds } from "../../utils/aptitudeRound";

const StudentCodingTest = () => {
  const { examId } = useParams();
  const [searchParams] = useSearchParams();
  const applicationId = searchParams.get("applicationId");

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeAttempt, setActiveAttempt] = useState(null);
  const [problems, setProblems] = useState([]);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [language, setLanguage] = useState("python");
  const [codeMap, setCodeMap] = useState({});
  const [runResult, setRunResult] = useState(null);
  const [submissionMap, setSubmissionMap] = useState({});
  const [remainingSec, setRemainingSec] = useState(0);
  const [finalResult, setFinalResult] = useState(null);

  const fetchOverview = async () => {
    setLoading(true);
    try {
      const qs = applicationId ? `?applicationId=${encodeURIComponent(applicationId)}` : "";
      const { data } = await customFetch.get(`/coding/${examId}/student/overview${qs}`);
      setOverview(data);
      if (data?.exam?.allowed_languages?.length) {
        setLanguage(data.exam.allowed_languages[0]);
      }
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to load coding round");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
  }, [examId, applicationId]);

  useEffect(() => {
    if (!activeAttempt?.expires_at) return undefined;
    const tick = () => {
      const diff = Math.max(0, Math.floor((new Date(activeAttempt.expires_at).getTime() - Date.now()) / 1000));
      setRemainingSec(diff);
      if (diff === 0) {
        handleFinalize("timeout");
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [activeAttempt]);

  const handleStart = async () => {
    try {
      const { data } = await customFetch.post(`/coding/${examId}/student/start`, {
        application_id: applicationId || undefined,
      });
      setActiveAttempt(data);
      setProblems(data.problems || []);
      setSelectedIdx(0);
      toast.success("Coding round started");
    } catch (error) {
      toast.error(error.response?.data?.msg || "Unable to start coding round");
    }
  };

  const currentProblem = problems[selectedIdx];
  const currentCode = currentProblem ? codeMap[String(currentProblem._id)] || "" : "";

  const handleSaveDraft = async () => {
    if (!activeAttempt?.attempt_id || !currentProblem) return;
    try {
      await customFetch.patch(`/coding/student/attempts/${activeAttempt.attempt_id}/draft`, {
        problem_id: currentProblem._id,
        language,
        source_code: currentCode,
      });
      toast.success("Draft saved");
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to save draft");
    }
  };

  const handleRunSample = async () => {
    if (!activeAttempt?.attempt_id || !currentProblem) return;
    try {
      const { data } = await customFetch.post(`/coding/student/attempts/${activeAttempt.attempt_id}/run`, {
        problem_id: currentProblem._id,
        language,
        source_code: currentCode,
      });
      setRunResult(data);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Sample run failed");
    }
  };

  const handleSubmitSolution = async () => {
    if (!activeAttempt?.attempt_id || !currentProblem) return;
    try {
      const { data } = await customFetch.post(`/coding/student/attempts/${activeAttempt.attempt_id}/submit-solution`, {
        problem_id: currentProblem._id,
        language,
        source_code: currentCode,
      });
      setSubmissionMap((p) => ({ ...p, [String(currentProblem._id)]: data }));
      toast.success(`Verdict: ${data.verdict}`);
    } catch (error) {
      toast.error(error.response?.data?.msg || "Submission failed");
    }
  };

  const handleFinalize = async (reason = "manual") => {
    if (!activeAttempt?.attempt_id) return;
    try {
      const { data } = await customFetch.post(`/coding/student/attempts/${activeAttempt.attempt_id}/finalize`, {
        submission_reason: reason,
      });
      setFinalResult(data);
      setActiveAttempt(null);
      toast.success("Coding round finalized");
      await fetchOverview();
    } catch (error) {
      toast.error(error.response?.data?.msg || "Failed to finalize coding round");
    }
  };

  if (loading) return <div className="p-8 text-center text-sm text-slate-500">Loading coding round...</div>;
  if (!overview?.exam) return <div className="p-8 text-center text-sm text-rose-600">Coding round unavailable.</div>;

  const { exam, attempts = [] } = overview;

  if (activeAttempt && currentProblem) {
    const allowedLangs = currentProblem.supported_languages?.length ? currentProblem.supported_languages : exam.allowed_languages || ["python"];
    const lastSub = submissionMap[String(currentProblem._id)];

    return (
      <div className="max-w-6xl mx-auto p-4 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {problems.map((p, idx) => (
              <button
                key={p._id}
                type="button"
                onClick={() => { setSelectedIdx(idx); setRunResult(null); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  idx === selectedIdx ? "bg-[#3730a3] text-white border-[#3730a3]" : "bg-white text-slate-700 border-slate-200"
                }`}
              >
                P{idx + 1}. {p.title}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 text-xs font-extrabold border border-amber-200">
              <FiClock /> {formatRemainingSeconds(remainingSec)}
            </span>
            <button
              type="button"
              onClick={() => handleFinalize("manual")}
              className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
            >
              <FiSend /> Finish Round
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="text-base font-extrabold text-slate-800">{currentProblem.title}</h2>
            <p className="text-xs text-slate-600 whitespace-pre-line">{currentProblem.statement}</p>
            {currentProblem.sample_test_cases?.length > 0 && (
              <div className="space-y-2 pt-2">
                <h4 className="text-xs font-bold text-slate-700 uppercase">Sample Test Cases</h4>
                {currentProblem.sample_test_cases.map((tc, i) => (
                  <div key={tc._id || i} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono">
                    <div>Input: {tc.input || "(empty)"}</div>
                    <div>Output: {tc.expected_output}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="px-3 py-1.5 text-xs font-bold border border-slate-200 rounded-xl"
              >
                {allowedLangs.map((lang) => (
                  <option key={lang} value={lang}>{lang.toUpperCase()}</option>
                ))}
              </select>
              <button type="button" onClick={handleSaveDraft} className="text-xs font-bold text-indigo-700 hover:underline">
                Save Draft
              </button>
            </div>
            <textarea
              rows="12"
              value={currentCode}
              onChange={(e) => setCodeMap((p) => ({ ...p, [String(currentProblem._id)]: e.target.value }))}
              placeholder="Write your solution here..."
              className="w-full p-3 text-xs font-mono border border-slate-200 rounded-xl bg-slate-900 text-slate-100"
            />
            <div className="flex gap-2">
              <button type="button" onClick={handleRunSample} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold inline-flex items-center gap-1">
                <FiPlay /> Run Sample
              </button>
              <button type="button" onClick={handleSubmitSolution} className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold inline-flex items-center gap-1">
                <FiSend /> Submit Solution
              </button>
            </div>
            {runResult && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                <p className="font-bold">Sample Run: {runResult.verdict} ({runResult.passed_test_cases}/{runResult.total_test_cases})</p>
              </div>
            )}
            {lastSub && (
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs">
                <p className="font-bold text-indigo-900">
                  Submission #{lastSub.submission_number}: {lastSub.verdict} · Score {lastSub.score}/{lastSub.max_score}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
        <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded bg-indigo-50 text-indigo-700">
          {exam.lifecycle_status}
        </span>
        <h1 className="text-xl font-extrabold text-slate-800">{exam.title}</h1>
        <p className="text-xs text-slate-600">{exam.instructions}</p>
        <p className="text-xs font-semibold text-slate-500">
          {exam.problems?.length || 0} Problems · {exam.duration_minutes} mins · Languages: {(exam.allowed_languages || []).join(", ")}
        </p>
        {attempts.length < exam.max_attempts && (
          <button type="button" onClick={handleStart} className="px-5 py-2.5 rounded-xl bg-[#3730a3] text-white text-xs font-bold">
            Start Coding Round
          </button>
        )}
      </div>

      {finalResult && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
          <FiCheckCircle className="w-5 h-5 text-emerald-600" />
          <span>Coding round finalized successfully.</span>
        </div>
      )}
    </div>
  );
};

export default StudentCodingTest;
