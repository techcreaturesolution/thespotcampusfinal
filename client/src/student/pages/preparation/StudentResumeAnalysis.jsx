import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  FiCheckCircle,
  FiEdit3,
  FiFileText,
  FiRefreshCw,
  FiShield,
  FiTrash2,
  FiUpload,
} from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const StudentResumeAnalysis = () => {
  const [resumes, setResumes] = useState([]);
  const [analyses, setAnalyses] = useState([]);
  const [selectedAnalysis, setSelectedAnalysis] = useState(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState("");
  const [jobDesc, setJobDesc] = useState("");
  const [targetRole, setTargetRole] = useState("Software Developer");
  const [rewriteSection, setRewriteSection] = useState("Professional Summary");
  const [rewriteOriginal, setRewriteOriginal] = useState("");
  const [rewriteResult, setRewriteResult] = useState(null);
  const [feedbackReports, setFeedbackReports] = useState([]);
  const [selectedFeedback, setSelectedFeedback] = useState(null);
  const [priorityFilter, setPriorityFilter] = useState("ALL");
  const [compareResult, setCompareResult] = useState(null);

  const loadResumes = async () => {
    setLoading(true);
    setError("");
    try {
      const [{ data }, fbRes] = await Promise.all([
        customFetch.get("/resume-analysis"),
        customFetch.get("/resume-analysis/feedback").catch(() => ({ data: { reports: [] } })),
      ]);
      setResumes(data?.resumes || []);
      const list = data?.analyses || [];
      setAnalyses(list);
      if (list.length > 0 && !selectedAnalysis) {
        setSelectedAnalysis(list[0]);
      }
      const fbList = fbRes?.data?.reports || [];
      setFeedbackReports(fbList);
      if (fbList.length > 0 && !selectedFeedback) {
        setSelectedFeedback(fbList[0]);
      }
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load Resume Analysis");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadResumes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("resume", file);
      await customFetch.post("/resume-analysis", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      toast.success("Resume uploaded and extracted");
      await loadResumes();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to upload resume");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleAnalyze = async (resumeId) => {
    setAnalyzing(true);
    try {
      const { data } = await customFetch.post(`/resume-analysis/${resumeId}/analyze`, {
        job_description: jobDesc || undefined,
        target_role: targetRole || undefined,
        force_refresh: Boolean(jobDesc),
      });
      if (data?.analysis) {
        setSelectedAnalysis(data.analysis);
        setAnalyses((prev) => [data.analysis, ...prev.filter((a) => a._id !== data.analysis._id)]);
        toast.success("Resume analysis completed");
      }
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to analyze resume");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDelete = async (resumeId) => {
    try {
      await customFetch.delete(`/resume-analysis/${resumeId}`);
      setResumes((prev) => prev.filter((r) => r._id !== resumeId));
      toast.success("Resume deleted");
    } catch {
      toast.error("Failed to delete resume");
    }
  };

  const handleRewrite = async () => {
    const activeResume = resumes.find((r) => r.is_active) || resumes[0];
    if (!activeResume) return toast.error("Upload a resume first");
    if (!rewriteOriginal.trim()) return toast.error("Paste original section text to rewrite");
    try {
      const { data } = await customFetch.post(`/resume-analysis/${activeResume._id}/rewrite`, {
        section_name: rewriteSection,
        original_text: rewriteOriginal,
        target_role: targetRole,
      });
      setRewriteResult(data?.rewrite || null);
      toast.info("AI rewrite suggestion ready for your review");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to generate rewrite");
    }
  };

  const handleApproveRewrite = async (rewriteId) => {
    try {
      const { data } = await customFetch.post(`/resume-analysis/rewrites/${rewriteId}/approve`);
      setRewriteResult(data?.rewrite || null);
      toast.success("Rewrite approved");
    } catch {
      toast.error("Failed to approve rewrite");
    }
  };

  const handleGenerateFeedback = async (analysisId) => {
    try {
      const { data } = await customFetch.post(`/resume-analysis/analyses/${analysisId}/feedback`);
      if (data?.feedback) {
        setSelectedFeedback(data.feedback);
        setFeedbackReports((prev) => [data.feedback, ...prev.filter((f) => f._id !== data.feedback._id)]);
        toast.success("Resume quality feedback ready");
      }
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to generate feedback");
    }
  };

  const handleFeedbackItemStatus = async (feedbackId, itemId, status) => {
    try {
      const { data } = await customFetch.patch(`/resume-analysis/feedback/${feedbackId}/items/${itemId}`, { status });
      if (data?.feedback) {
        setSelectedFeedback(data.feedback);
        setFeedbackReports((prev) => prev.map((f) => (f._id === feedbackId ? data.feedback : f)));
        toast.success("Feedback checklist updated");
      }
    } catch {
      toast.error("Failed to update feedback status");
    }
  };

  const handleCompareLatestFeedback = async () => {
    if (feedbackReports.length < 2) return;
    try {
      const { data } = await customFetch.get(
        `/resume-analysis/feedback/compare?feedbackIdA=${feedbackReports[1]._id}&feedbackIdB=${feedbackReports[0]._id}`,
      );
      setCompareResult(data || null);
    } catch {
      toast.error("Failed to compare feedback versions");
    }
  };

  if (loading) {
    return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading Resume Analysis...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={loadResumes} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold">
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  const activeResume = resumes.find((r) => r.is_active) || resumes[0] || null;

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiFileText className="text-indigo-600" /> AI Resume Analysis
          </h1>
          <p className="text-slate-500">
            Upload PDF/DOCX resumes, inspect configurable quality scores, ATS checks, verified vs resume skills, and AI rewrites.
          </p>
        </div>
        <label className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">
          <FiUpload /> {uploading ? "Uploading..." : activeResume ? "Replace Resume" : "Upload Resume (PDF/DOCX)"}
          <input type="file" accept=".pdf,.docx" onChange={handleUpload} className="hidden" disabled={uploading} />
        </label>
      </div>

      {/* Active Resume & Job Description Match Controls */}
      {activeResume ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900">
                Active Resume: {activeResume.original_filename} (v{activeResume.version_number})
              </div>
              <div className="text-slate-500">
                Pages: {activeResume.page_count} · Extraction Confidence: {activeResume.extraction_confidence}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={analyzing}
                onClick={() => handleAnalyze(activeResume._id)}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold disabled:opacity-50"
              >
                {analyzing ? "Analyzing..." : "Run Resume Analysis"}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(activeResume._id)}
                className="p-2 rounded-xl border border-slate-200 text-rose-600 hover:bg-rose-50"
                aria-label="Delete resume"
              >
                <FiTrash2 />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              value={targetRole}
              onChange={(e) => setTargetRole(e.target.value)}
              placeholder="Target Role (e.g. Software Developer)"
              className="border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
            <input
              value={jobDesc}
              onChange={(e) => setJobDesc(e.target.value)}
              placeholder="Optional: Paste Job Description for Role Matching"
              className="md:col-span-2 border border-slate-200 rounded-lg px-2.5 py-1.5"
            />
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center text-slate-500">
          No resume uploaded yet. Upload a PDF or DOCX resume to begin analysis.
        </div>
      )}

      {/* Selected Analysis Results */}
      {selectedAnalysis && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-slate-500">Resume Quality Score (Configurable)</div>
              <div className="text-2xl font-black text-indigo-900">{selectedAnalysis.quality_score} / 100</div>
              <div className="text-[11px] text-amber-700 mt-1">{selectedAnalysis.note}</div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-slate-500 flex items-center gap-1"><FiShield /> ATS Compatibility</div>
              <div className="font-bold text-slate-900 mt-1">
                Headings: {selectedAnalysis.ats_analysis?.headings_ok ? "Standard" : "Needs Standard Headings"} · Extraction:{" "}
                {selectedAnalysis.ats_analysis?.extraction_quality}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">{selectedAnalysis.ats_analysis?.disclaimer}</div>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-slate-500">Verified vs Resume Skills</div>
              <div className="text-slate-700 mt-1">
                Resume: {(selectedAnalysis.skill_classification?.resume_mentioned || []).length} · Verified:{" "}
                {(selectedAnalysis.skill_classification?.institutionally_assessed || []).length}
              </div>
            </div>
          </div>

          {/* Dimension Breakdown */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <div className="font-bold text-slate-900">Quality Dimension Breakdown</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {(selectedAnalysis.dimension_scores || []).map((d) => (
                <div key={d.dimension} className="p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                  <div className="flex justify-between font-semibold text-slate-800">
                    <span className="capitalize">{d.dimension.replace(/_/g, " ")}</span>
                    <span>{d.score}/100 (Wt {d.weight}%)</span>
                  </div>
                  <div className="text-slate-500">{d.explanation}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Suggestions */}
          {(selectedAnalysis.suggestions || []).length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">Improvement Recommendations</span>
                <button
                  type="button"
                  onClick={() => handleGenerateFeedback(selectedAnalysis._id)}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
                >
                  Generate Quality Feedback
                </button>
              </div>
              {selectedAnalysis.suggestions.map((sg, i) => (
                <div key={i} className="p-2.5 rounded-xl bg-amber-50/50 border border-amber-200">
                  <div className="font-bold text-amber-900">[{sg.priority}] {sg.section}: {sg.issue}</div>
                  <div className="text-slate-700">{sg.suggested_improvement}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* S14-03 Resume Quality Feedback & Checklist */}
      {selectedFeedback && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900">
                Resume Quality Feedback (v{selectedFeedback.resume_version}) — {selectedFeedback.quality_classification} ({selectedFeedback.overall_quality_score}/100)
              </div>
              <div className="text-slate-500">
                Strongest: {(selectedFeedback.strongest_sections || []).join(", ") || "—"} · Weakest:{" "}
                {(selectedFeedback.weakest_sections || []).join(", ") || "—"}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="border border-slate-200 rounded-lg px-2 py-1 bg-white"
              >
                <option value="ALL">All Priorities</option>
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
              {feedbackReports.length >= 2 && (
                <button
                  type="button"
                  onClick={handleCompareLatestFeedback}
                  className="px-3 py-1 rounded-lg bg-slate-100 text-slate-700 font-bold"
                >
                  Compare Versions
                </button>
              )}
            </div>
          </div>

          {compareResult && (
            <div className="p-3 rounded-xl bg-indigo-50/50 border border-indigo-200 text-slate-700">
              <strong>Version Comparison:</strong> v{compareResult.version_a?.resume_version} ({compareResult.version_a?.score}) → v
              {compareResult.version_b?.resume_version} ({compareResult.version_b?.score}) · Delta: {compareResult.score_delta} · Resolved:{" "}
              {(compareResult.resolved_items || []).length} · New: {(compareResult.new_issues || []).length}
            </div>
          )}

          <div className="space-y-2">
            {(selectedFeedback.feedback_items || [])
              .filter((it) => priorityFilter === "ALL" || it.priority === priorityFilter)
              .map((it) => (
                <div key={it.item_id} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      [{it.priority}] {it.title} ({it.category} · {it.section})
                    </span>
                    <div className="flex items-center gap-1">
                      {["ACCEPTED", "REJECTED", "IN_PROGRESS", "COMPLETED"].map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleFeedbackItemStatus(selectedFeedback._id, it.item_id, st)}
                          className={`px-2 py-0.5 rounded text-[11px] font-bold border ${
                            it.status === st ? "bg-indigo-600 text-white border-indigo-600" : "bg-white text-slate-600 border-slate-200"
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="text-slate-600">{it.issue} — <em>{it.why_it_matters}</em></div>
                  <div className="text-slate-800 font-medium">Suggestion: {it.suggested_improvement}</div>
                  {it.suggested_text && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
                      <div className="p-2 rounded bg-white border border-slate-200">
                        <div className="text-[11px] font-bold text-slate-500">Original</div>
                        <div className="whitespace-pre-wrap">{it.original_text || "(Not present)"}</div>
                      </div>
                      <div className="p-2 rounded bg-emerald-50/50 border border-emerald-200">
                        <div className="text-[11px] font-bold text-emerald-800">Suggested</div>
                        <div className="whitespace-pre-wrap">{it.suggested_text}</div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* AI Section Rewriting */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
        <div className="font-bold text-slate-900 flex items-center gap-1.5">
          <FiEdit3 className="text-indigo-600" /> AI-Powered Section Rewriting (Requires Your Approval)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <select
            value={rewriteSection}
            onChange={(e) => setRewriteSection(e.target.value)}
            className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
          >
            <option value="Professional Summary">Professional Summary</option>
            <option value="Project Description">Project Description</option>
            <option value="Internship Experience">Internship Experience</option>
            <option value="Work Experience">Work Experience</option>
          </select>
          <textarea
            value={rewriteOriginal}
            onChange={(e) => setRewriteOriginal(e.target.value)}
            rows={2}
            placeholder="Paste original section text..."
            className="md:col-span-2 border border-slate-200 rounded-lg px-2.5 py-1.5"
          />
        </div>
        <button type="button" onClick={handleRewrite} className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold">
          Generate Suggested Rewrite
        </button>

        {rewriteResult && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-bold text-slate-700 mb-1">Original</div>
              <div className="whitespace-pre-wrap text-slate-600">{rewriteResult.original_text}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2">
              <div className="font-bold text-emerald-900">AI Suggested ({rewriteResult.status})</div>
              <div className="whitespace-pre-wrap text-slate-800">{rewriteResult.suggested_text}</div>
              {rewriteResult.status !== "APPROVED" && (
                <button
                  type="button"
                  onClick={() => handleApproveRewrite(rewriteResult._id)}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                >
                  <FiCheckCircle /> Approve Suggestion
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Analysis History */}
      {analyses.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
          <div className="font-bold text-slate-900">Analysis History</div>
          <div className="space-y-1.5">
            {analyses.map((a) => (
              <button
                key={a._id}
                type="button"
                onClick={() => setSelectedAnalysis(a)}
                className="w-full text-left flex items-center justify-between p-2.5 rounded-xl border border-slate-100 hover:bg-slate-50"
              >
                <span>Resume v{a.resume_version} · {new Date(a.createdAt).toLocaleDateString()}</span>
                <span className="font-bold text-indigo-700">Quality: {a.quality_score}/100</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentResumeAnalysis;
