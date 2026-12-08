import React, { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "react-toastify";
import { FiArrowLeft, FiHelpCircle, FiSidebar } from "react-icons/fi";
import customFetch from "../../../utils/customFetch";
import CodeEditorPanel from "../../../common/components/CodeEditorPanel";
import { CODING_LANGUAGE_OPTIONS } from "../../../utils/codingRound";
import {
  getDifficultyBadgeClass,
  getStarterCodeForLanguage,
} from "../../../utils/codingProblemLibrary";

const LANGUAGE_LABEL_MAP = Object.fromEntries(
  CODING_LANGUAGE_OPTIONS.map((o) => [o.value, o.label])
);

const StudentCodingProblemDetail = () => {
  const { problemId } = useParams();
  const navigate = useNavigate();

  const [problem, setProblem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [availableLanguages, setAvailableLanguages] = useState([]);
  const [languageLabels, setLanguageLabels] = useState(LANGUAGE_LABEL_MAP);
  const [language, setLanguage] = useState("python");
  const [codeByLang, setCodeByLang] = useState({});
  const [showHints, setShowHints] = useState(false);
  const [collapseProblem, setCollapseProblem] = useState(false);

  const [useCustomInput, setUseCustomInput] = useState(false);
  const [customInput, setCustomInput] = useState("");
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [saveStatus, setSaveStatus] = useState("idle");
  const [execResult, setExecResult] = useState(null);
  const [execError, setExecError] = useState(null);
  const [lastExecMode, setLastExecMode] = useState(null);
  const [submissions, setSubmissions] = useState([]);
  const [rightTab, setRightTab] = useState("output"); // output | history
  const [compareIds, setCompareIds] = useState([]);
  const [compareResult, setCompareResult] = useState(null);
  const [comparing, setComparing] = useState(false);

  const autoSaveTimerRef = useRef(null);

  const currentCode = codeByLang[language] ?? "";

  useEffect(() => {
    const loadProblemAndDrafts = async () => {
      setLoading(true);
      try {
        const [probRes, langRes, draftRes, subRes] = await Promise.all([
          customFetch.get(`/coding-problems/${problemId}`),
          customFetch.get(`/coding-problems/languages?active_only=true&problem_id=${problemId}`).catch(() => null),
          customFetch.get(`/coding-problems/${problemId}/draft`).catch(() => ({ data: { drafts: [] } })),
          customFetch.get(`/coding-problems/${problemId}/submissions`).catch(() => ({ data: { submissions: [] } })),
        ]);

        const p = probRes.data.problem;
        setProblem(p);
        setSubmissions(subRes.data?.submissions || []);

        const configuredLangs = langRes?.data?.languages || [];
        const activeIds =
          configuredLangs.length > 0
            ? configuredLangs.map((l) => l.language)
            : p.supported_languages || ["python"];
        setAvailableLanguages(activeIds);

        if (configuredLangs.length > 0) {
          const labels = { ...LANGUAGE_LABEL_MAP };
          for (const l of configuredLangs) {
            labels[l.language] = l.version ? `${l.display_name} (${l.version})` : l.display_name;
          }
          setLanguageLabels(labels);
        }

        const firstLang = langRes?.data?.default_language || activeIds[0] || "python";
        setLanguage(firstLang);

        const initialMap = {};
        for (const lang of activeIds) {
          const probStarter = getStarterCodeForLanguage(p, lang);
          const globalStarter = configuredLangs.find((c) => c.language === lang)?.default_starter_code || "";
          initialMap[lang] = probStarter || globalStarter;
        }
        for (const d of draftRes.data?.drafts || []) {
          if (d.language && typeof d.source_code === "string") {
            initialMap[d.language] = d.source_code;
          }
        }
        setCodeByLang(initialMap);
      } catch (err) {
        toast.error(err.response?.data?.msg || "Failed to load coding problem");
      } finally {
        setLoading(false);
      }
    };
    loadProblemAndDrafts();
    return () => {
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    };
  }, [problemId]);

  const handleSaveDraft = async (targetLang = language, targetCode = currentCode) => {
    if (!problem) return;
    setSaveStatus("saving");
    try {
      await customFetch.put(`/coding-problems/${problemId}/draft`, {
        language: targetLang,
        source_code: targetCode,
        client_updated_at: new Date().toISOString(),
      });
      setSaveStatus("saved");
    } catch {
      setSaveStatus("error");
    }
  };

  const handleCodeChange = (nextVal) => {
    setCodeByLang((prev) => ({ ...prev, [language]: nextVal }));
    setSaveStatus("idle");
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      handleSaveDraft(language, nextVal);
    }, 1500);
  };

  const handleLanguageChange = (nextLang) => {
    setLanguage(nextLang);
    if (codeByLang[nextLang] === undefined && problem) {
      setCodeByLang((prev) => ({
        ...prev,
        [nextLang]: getStarterCodeForLanguage(problem, nextLang),
      }));
    }
  };

  const handleResetCode = () => {
    if (!problem) return;
    const starter = getStarterCodeForLanguage(problem, language);
    setCodeByLang((prev) => ({ ...prev, [language]: starter }));
    handleSaveDraft(language, starter);
    toast.info("Reset to starter code");
  };

  const handlePracticeRun = async (mode) => {
    if (!currentCode.trim()) {
      toast.error("Please write your solution before running.");
      return;
    }
    const isSubmit = mode === "SUBMIT";
    if (isSubmit) setSubmitting(true);
    else setRunning(true);
    setExecError(null);
    setLastExecMode(mode);

    try {
      const payload = {
        language,
        source_code: currentCode,
        mode,
        ...(mode === "RUN_CUSTOM" ? { custom_input: customInput } : {}),
      };
      const { data } = await customFetch.post(`/coding-problems/${problemId}/practice/run`, payload);
      let finalData = data;
      if (data?.async && data?.job_id) {
        for (let i = 0; i < 15; i++) {
          await new Promise((r) => setTimeout(r, 800));
          const jobRes = await customFetch.get(`/coding-problems/execution/jobs/${data.job_id}`);
          const job = jobRes.data?.job;
          if (job && ["COMPLETED", "FAILED", "CANCELLED", "EXPIRED"].includes(job.status)) {
            finalData = { ...job, job_id: job.job_id };
            break;
          }
        }
      }
      setExecResult(finalData);
      setRightTab("output");

      if (isSubmit && finalData?.submission_id) {
        const [subRes, resDetail] = await Promise.all([
          customFetch.get(`/coding-problems/${problemId}/submissions`).catch(() => null),
          customFetch.get(`/coding-problems/results/submissions/${finalData.submission_id}`).catch(() => null),
        ]);
        if (subRes?.data?.submissions) setSubmissions(subRes.data.submissions);
        if (resDetail?.data?.result) {
          finalData = { ...finalData, authoritativeResult: resDetail.data.result };
          setExecResult(finalData);
        }
      } else if (isSubmit) {
        const subRes = await customFetch.get(`/coding-problems/${problemId}/submissions`).catch(() => null);
        if (subRes?.data?.submissions) setSubmissions(subRes.data.submissions);
      }

      if (finalData.verdict === "ACCEPTED") {
        toast.success(isSubmit ? "All test cases passed!" : "Execution succeeded!");
      } else {
        toast.info(`Verdict: ${finalData.verdict}`);
      }
    } catch (err) {
      const msg = err.response?.data?.msg || err.response?.data?.message || "Execution service unavailable";
      setExecError(msg);
      setRightTab("output");
      toast.error(msg);
    } finally {
      setRunning(false);
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-slate-500">Loading problem...</div>;
  }

  if (!problem) {
    return (
      <div className="p-8 text-center text-slate-500">
        Coding problem not found or unavailable.
      </div>
    );
  }

  const visibleSamples = (problem.test_cases || []).filter(
    (tc) => tc.type === "SAMPLE" || tc.type === "PUBLIC"
  );

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate("/dashboard/student/preparation/coding-library")}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-indigo-600"
        >
          <FiArrowLeft /> Back to Coding Library
        </button>

        <button
          type="button"
          onClick={() => setCollapseProblem((c) => !c)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
        >
          <FiSidebar /> {collapseProblem ? "Show Problem Panel" : "Collapse Problem Panel"}
        </button>
      </div>

      <div className={`grid grid-cols-1 ${collapseProblem ? "lg:grid-cols-1" : "lg:grid-cols-2"} gap-6`}>
        {/* Left: Problem Statement Panel */}
        {!collapseProblem && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-xl font-bold text-slate-900">{problem.title}</h1>
              <span className={`px-2.5 py-0.5 rounded-full text-xs border font-semibold ${getDifficultyBadgeClass(problem.difficulty)}`}>
                {problem.difficulty}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 text-xs">
              {problem.category_name && (
                <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium">
                  {problem.category_name}
                </span>
              )}
              {problem.topic_name && (
                <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 font-medium">
                  {problem.topic_name}
                </span>
              )}
              {problem.subtopic && (
                <span className="px-2 py-0.5 rounded bg-violet-50 text-violet-700 font-medium">
                  {problem.subtopic}
                </span>
              )}
              {(problem.tags || []).map((t) => (
                <span key={t} className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                  #{t}
                </span>
              ))}
            </div>

            {problem.objective && (
              <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-100 text-xs text-indigo-900">
                <span className="font-bold uppercase tracking-wide mr-1">Objective:</span>
                {problem.objective}
              </div>
            )}

            <div className="text-sm text-slate-700 whitespace-pre-wrap leading-relaxed">{problem.statement}</div>

            {problem.input_format && (
              <div>
                <h3 className="text-xs font-bold uppercase text-slate-500 mb-1">Input Format</h3>
                <p className="text-sm text-slate-700 whitespace-pre-wrap">{problem.input_format}</p>
              </div>
            )}

            {problem.output_format && (
              <div>
                <h3 className="text-xs font-bold uppercase text-slate-500 mb-1">Output Format</h3>
                <p className="text-sm text-slate-700 whitespace-pre-wrap">{problem.output_format}</p>
              </div>
            )}

            {(problem.constraints || (problem.structured_constraints || []).length > 0) && (
              <div>
                <h3 className="text-xs font-bold uppercase text-slate-500 mb-1">Constraints</h3>
                {(problem.structured_constraints || []).length > 0 && (
                  <ul className="list-disc list-inside text-xs font-mono text-slate-700 bg-slate-50 p-3 rounded-lg border border-slate-200 mb-2 space-y-1">
                    {problem.structured_constraints.map((c, idx) => (
                      <li key={idx}>
                        {c.expression}
                        {c.description ? <span className="font-sans text-slate-500 ml-2">— {c.description}</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
                {problem.constraints && (
                  <pre className="text-xs bg-slate-50 p-3 rounded-lg border border-slate-200 overflow-x-auto">
                    {problem.constraints}
                  </pre>
                )}
              </div>
            )}

            {problem.expected_behavior && (
              <div>
                <h3 className="text-xs font-bold uppercase text-slate-500 mb-1">Expected Behavior</h3>
                <p className="text-sm text-slate-700 whitespace-pre-wrap">{problem.expected_behavior}</p>
              </div>
            )}

            {problem.notes && (
              <div>
                <h3 className="text-xs font-bold uppercase text-slate-500 mb-1">Notes</h3>
                <p className="text-xs text-slate-600 whitespace-pre-wrap bg-amber-50/50 p-3 rounded-lg border border-amber-100">
                  {problem.notes}
                </p>
              </div>
            )}

            {(Array.isArray(problem.samples) && problem.samples.length > 0
              ? problem.samples
              : visibleSamples
            ).length > 0 && (
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase text-slate-500">Sample Examples</h3>
                {(Array.isArray(problem.samples) && problem.samples.length > 0
                  ? problem.samples
                  : visibleSamples
                ).map((ex, idx) => {
                  const inputVal = ex.input ?? "";
                  const outputVal = ex.output ?? ex.expected_output ?? "";
                  return (
                    <div key={ex._id || idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                      <div className="font-bold text-slate-800">{ex.title || `Example ${idx + 1}`}</div>
                      <div className="font-mono">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="font-bold text-slate-600">Input:</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(String(inputVal));
                              toast.success("Sample input copied");
                            }}
                            className="text-[11px] text-indigo-600 hover:underline font-sans"
                          >
                            Copy Input
                          </button>
                        </div>
                        <pre className="bg-white p-2 rounded border border-slate-200 overflow-x-auto">{inputVal || "(empty)"}</pre>
                      </div>
                      <div className="font-mono">
                        <div className="flex items-center justify-between mb-0.5">
                          <span className="font-bold text-slate-600">Output:</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(String(outputVal));
                              toast.success("Sample output copied");
                            }}
                            className="text-[11px] text-indigo-600 hover:underline font-sans"
                          >
                            Copy Output
                          </button>
                        </div>
                        <pre className="bg-white p-2 rounded border border-slate-200 overflow-x-auto">{outputVal}</pre>
                      </div>
                      {ex.explanation && (
                        <div className="font-sans text-slate-600 pt-1">
                          <span className="font-semibold">Explanation:</span> {ex.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {Array.isArray(problem.hints) && problem.hints.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setShowHints((s) => !s)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600"
                >
                  <FiHelpCircle /> {showHints ? "Hide Hints" : `Show Hints (${problem.hints.length})`}
                </button>
                {showHints && (
                  <ul className="mt-2 list-disc list-inside text-xs text-slate-600 space-y-1">
                    {problem.hints.map((h, i) => (
                      <li key={i}>{h.text}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {/* Right: Code Editor + Custom Input + Execution Result Panel */}
        <div className="space-y-4">
          {availableLanguages.length === 0 ? (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-semibold">
              No active programming languages are currently configured for this problem.
            </div>
          ) : (
            <CodeEditorPanel
              language={language}
              supportedLanguages={availableLanguages}
              languageLabels={languageLabels}
              value={currentCode}
              onChange={handleCodeChange}
              onLanguageChange={handleLanguageChange}
              onSaveDraft={() => handleSaveDraft()}
              onRun={() => handlePracticeRun(useCustomInput ? "RUN_CUSTOM" : "RUN_SAMPLE")}
              onSubmit={() => handlePracticeRun("SUBMIT")}
              onReset={handleResetCode}
              saveStatus={saveStatus}
              running={running}
              submitting={submitting}
              runLabel={useCustomInput ? "Run Custom" : "Run Sample"}
            />
          )}

          {/* Custom Input Toggle */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={useCustomInput}
                onChange={(e) => setUseCustomInput(e.target.checked)}
              />
              Test with Custom Input (stdin)
            </label>
            {useCustomInput && (
              <textarea
                rows={3}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                placeholder="Enter custom standard input..."
                className="w-full p-2.5 rounded-lg border border-slate-300 font-mono text-xs"
              />
            )}
          </div>

          {/* Execution Result & Submission History Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <div className="flex gap-2 border-b border-slate-200 pb-2 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setRightTab("output")}
                className={`px-3 py-1 rounded-lg ${
                  rightTab === "output" ? "bg-indigo-600 text-white" : "text-slate-600"
                }`}
              >
                Execution Result
              </button>
              <button
                type="button"
                onClick={() => setRightTab("history")}
                className={`px-3 py-1 rounded-lg ${
                  rightTab === "history" ? "bg-indigo-600 text-white" : "text-slate-600"
                }`}
              >
                Submissions ({submissions.length})
              </button>
            </div>

            {rightTab === "output" && (
              <div className="text-xs space-y-2">
                {(running || submitting) && (
                  <div className="p-2.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold">
                    Executing code in isolated sandbox...
                  </div>
                )}
                {execError && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-between gap-2">
                    <span>{execError}</span>
                    {lastExecMode && (
                      <button
                        type="button"
                        onClick={() => handlePracticeRun(lastExecMode)}
                        className="px-2.5 py-1 rounded bg-rose-600 text-white font-semibold shrink-0"
                      >
                        Retry
                      </button>
                    )}
                  </div>
                )}
                {!execResult && !execError ? (
                  <p className="text-slate-500">Run sample tests, custom input, or submit to view results.</p>
                ) : execResult ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-900">
                      <span>Verdict: {execResult.verdict}</span>
                      <span className="font-normal text-slate-500">
                        {execResult.runtime_ms ?? 0} ms · {execResult.memory_kb ?? 0} KB
                        {execResult.job_id ? ` · Ref: ${execResult.job_id}` : ""}
                      </span>
                    </div>
                    {execResult.total_test_cases !== undefined && (
                      <div className="text-slate-600 flex flex-wrap items-center justify-between gap-2">
                        <span>
                          Passed {execResult.passed_test_cases}/{execResult.total_test_cases} test cases
                        </span>
                        {execResult.max_score !== undefined && (
                          <span className="font-semibold text-slate-800">
                            Score: {execResult.score ?? 0} / {execResult.max_score}
                          </span>
                        )}
                      </div>
                    )}
                    {execResult.authoritativeResult && (
                      <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 space-y-1">
                        <div className="font-semibold">
                          {execResult.authoritativeResult.status_label}:{" "}
                          {execResult.authoritativeResult.feedback_summary}
                        </div>
                        {Array.isArray(execResult.authoritativeResult.actionable_tips) &&
                          execResult.authoritativeResult.actionable_tips.length > 0 && (
                            <ul className="list-disc pl-4 text-[11px] text-indigo-800">
                              {execResult.authoritativeResult.actionable_tips.map((tip, idx) => (
                                <li key={idx}>{tip}</li>
                              ))}
                            </ul>
                          )}
                        {execResult.authoritativeResult.error_location?.line && (
                          <div className="text-[11px] font-mono text-rose-700">
                            Location: Line {execResult.authoritativeResult.error_location.line}
                            {execResult.authoritativeResult.error_location.column
                              ? `, Column ${execResult.authoritativeResult.error_location.column}`
                              : ""}
                          </div>
                        )}
                      </div>
                    )}
                    {execResult.hidden_summary && execResult.hidden_summary.total > 0 && (
                      <div className="p-2 rounded bg-slate-100 text-slate-700">
                        Hidden Test Cases: {execResult.hidden_summary.passed}/{execResult.hidden_summary.total} passed (
                        {execResult.hidden_summary.failed} failed)
                      </div>
                    )}
                    {Array.isArray(execResult.public_results) && execResult.public_results.length > 0 && (
                      <div className="space-y-1.5">
                        {execResult.public_results.map((pr, idx) => (
                          <div
                            key={pr.test_case_id || idx}
                            className={`p-2 rounded border ${
                              pr.passed
                                ? "bg-emerald-50/60 border-emerald-200 text-emerald-800"
                                : "bg-rose-50/60 border-rose-200 text-rose-800"
                            }`}
                          >
                            <div className="font-semibold">
                              {pr.name || `Public Case #${idx + 1}`}: {pr.verdict}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {execResult.compile_output && (
                      <pre className="p-2 rounded bg-rose-50 text-rose-700 overflow-x-auto">
                        Compilation Error: {execResult.compile_output}
                      </pre>
                    )}
                    {execResult.stderr && (
                      <pre className="p-2 rounded bg-amber-50 text-amber-800 overflow-x-auto">
                        Stderr: {execResult.stderr}
                      </pre>
                    )}
                    {execResult.stdout !== undefined && (
                      <pre className="p-2 rounded bg-slate-50 border border-slate-200 overflow-x-auto">
                        Output: {execResult.stdout || "(empty)"}
                      </pre>
                    )}
                  </>
                ) : null}
              </div>
            )}

            {rightTab === "history" && (
              <div className="space-y-2 max-h-56 overflow-y-auto text-xs">
                {submissions.length >= 2 && (
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-100">
                    <span className="text-slate-500">
                      Select 2 submissions to compare ({compareIds.length}/2)
                    </span>
                    <button
                      type="button"
                      disabled={compareIds.length !== 2 || comparing}
                      onClick={async () => {
                        setComparing(true);
                        try {
                          const { data } = await customFetch.get(
                            `/coding-problems/submissions/compare?left_id=${compareIds[0]}&right_id=${compareIds[1]}`
                          );
                          setCompareResult(data);
                        } catch {
                          setCompareResult(null);
                        } finally {
                          setComparing(false);
                        }
                      }}
                      className="px-2.5 py-1 rounded bg-indigo-600 text-white font-semibold disabled:opacity-50"
                    >
                      {comparing ? "Comparing..." : "Compare"}
                    </button>
                  </div>
                )}

                {compareResult && (
                  <div className="p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 space-y-1">
                    <div className="flex items-center justify-between font-semibold text-indigo-900">
                      <span>
                        Comparison: Score Δ {compareResult.comparison?.score_delta ?? 0} | Runtime Δ{" "}
                        {compareResult.comparison?.runtime_delta_ms ?? 0}ms | Changed lines:{" "}
                        {compareResult.comparison?.changed_lines ?? 0}
                      </span>
                      <button
                        type="button"
                        onClick={() => setCompareResult(null)}
                        className="text-indigo-700 underline"
                      >
                        Close
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <pre className="p-2 rounded bg-white border border-indigo-100 overflow-x-auto max-h-24">
                        {compareResult.left?.source_code || ""}
                      </pre>
                      <pre className="p-2 rounded bg-white border border-indigo-100 overflow-x-auto max-h-24">
                        {compareResult.right?.source_code || ""}
                      </pre>
                    </div>
                  </div>
                )}

                {submissions.length === 0 ? (
                  <p className="text-slate-500">No submissions yet for this problem.</p>
                ) : (
                  submissions.map((s) => {
                    const checked = compareIds.includes(s._id);
                    return (
                      <div key={s._id} className="p-2.5 rounded-lg border border-slate-200 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setCompareIds((prev) =>
                                prev.includes(s._id)
                                  ? prev.filter((id) => id !== s._id)
                                  : [...prev.slice(-1), s._id]
                              );
                            }}
                          />
                          <div>
                            <span className="font-bold text-slate-800">{s.verdict}</span>{" "}
                            <span className="text-slate-500">
                              ({s.language}{s.submission_code ? ` · ${s.submission_code}` : ""})
                            </span>
                          </div>
                        </div>
                        <div className="text-slate-500">
                          {s.passed_test_cases}/{s.total_test_cases} · {new Date(s.createdAt).toLocaleString()}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default StudentCodingProblemDetail;
