import React, { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FiActivity,
  FiAward,
  FiBriefcase,
  FiCheckCircle,
  FiClock,
  FiCompass,
  FiFileText,
  FiMessageSquare,
  FiPlus,
  FiRefreshCw,
  FiSend,
  FiTarget,
  FiTrash2,
} from "react-icons/fi";
import customFetch from "../../../utils/customFetch";

const StudentAiUsage = lazy(() => import("./StudentAiUsage"));
const StudentAiHistory = lazy(() => import("./StudentAiHistory"));

const SUGGESTED_QUESTIONS = [
  "Why is my readiness score at this level and what evidence is missing?",
  "Which career options and job roles are suitable for my profile?",
  "What is my biggest skill gap and how should I improve it?",
  "Create a personalized 30-day career preparation plan for software roles.",
  "What should I prepare for upcoming technical and HR interviews?",
  "How can I improve my resume and project descriptions?",
];

const StudentCareerAssistant = () => {
  const [activeTab, setActiveTab] = useState("chat");
  const [overview, setOverview] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [activeConvId, setActiveConvId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [plans, setPlans] = useState([]);
  const [inputMsg, setInputMsg] = useState("");
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [lastFailedMessage, setLastFailedMessage] = useState("");
  const [planDays, setPlanDays] = useState(30);
  const [planRole, setPlanRole] = useState("Software Developer");
  const [prefRoles, setPrefRoles] = useState("");
  const [prefTech, setPrefTech] = useState("");
  const [savingPref, setSavingPref] = useState(false);

  const loadAll = async () => {
    setLoadingOverview(true);
    setError("");
    try {
      const [ovRes, convRes, planRes] = await Promise.all([
        customFetch.get("/career-assistant/overview"),
        customFetch.get("/career-assistant/conversations").catch(() => ({ data: { conversations: [] } })),
        customFetch.get("/career-assistant/plans").catch(() => ({ data: { plans: [] } })),
      ]);
      const ov = ovRes.data || null;
      setOverview(ov);
      setPrefRoles((ov?.profile?.preferences?.preferred_roles || []).join(", "));
      setPrefTech((ov?.profile?.preferences?.preferred_technologies || []).join(", "));
      const convList = convRes.data?.conversations || [];
      setConversations(convList);
      setPlans(planRes.data?.plans || []);
      if (convList.length > 0 && !activeConvId) {
        loadConversation(convList[0]._id);
      }
    } catch (err) {
      setError(err?.response?.data?.msg || err?.response?.data?.error || "Failed to load AI Career Assistant");
    } finally {
      setLoadingOverview(false);
    }
  };

  const loadConversation = async (convId) => {
    try {
      const { data } = await customFetch.get(`/career-assistant/conversations/${convId}`);
      setActiveConvId(convId);
      setMessages(data?.messages || []);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load conversation");
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setLastFailedMessage("");
  };

  const handleDeleteConversation = async (convId) => {
    try {
      await customFetch.delete(`/career-assistant/conversations/${convId}`);
      setConversations((prev) => prev.filter((c) => c._id !== convId));
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
      toast.success("Conversation deleted");
    } catch {
      toast.error("Failed to delete conversation");
    }
  };

  const handleSend = async (textOverride = null) => {
    const text = String(textOverride ?? inputMsg).trim();
    if (!text || sending) return;
    setSending(true);
    setLastFailedMessage("");
    if (!textOverride) setInputMsg("");

    try {
      const { data } = await customFetch.post("/career-assistant/chat", {
        conversation_id: activeConvId || undefined,
        message: text,
      });
      const conv = data?.conversation;
      if (conv?._id) {
        setActiveConvId(conv._id);
        setConversations((prev) => {
          const exists = prev.some((c) => c._id === conv._id);
          return exists ? prev : [conv, ...prev];
        });
      }
      setMessages((prev) => [...prev, data.user_message, data.assistant_message].filter(Boolean));
    } catch (err) {
      setLastFailedMessage(text);
      toast.error(err?.response?.data?.error || err?.response?.data?.msg || "AI response failed. You can retry.");
    } finally {
      setSending(false);
    }
  };

  const handleGeneratePlan = async () => {
    try {
      const { data } = await customFetch.post("/career-assistant/plans", {
        duration_days: Number(planDays) || 30,
        target_role: planRole,
      });
      if (data?.plan) {
        setPlans((prev) => [data.plan, ...prev]);
        toast.info("Draft plan created. Click Approve Plan to activate it.");
      }
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to generate preparation plan");
    }
  };

  const handleApprovePlan = async (planId) => {
    try {
      const { data } = await customFetch.post(`/career-assistant/plans/${planId}/approve`);
      if (data?.plan) {
        setPlans((prev) => prev.map((p) => (p._id === planId ? data.plan : p)));
        toast.success("Preparation plan approved and activated");
      }
    } catch {
      toast.error("Failed to approve plan");
    }
  };

  const handleActivityStatus = async (planId, activityId, status) => {
    try {
      const { data } = await customFetch.patch(`/career-assistant/plans/${planId}/activities/${activityId}`, { status });
      if (data?.plan) {
        setPlans((prev) => prev.map((p) => (p._id === planId ? data.plan : p)));
        toast.success("Activity updated (official Step 13 score updates via verified assessments only)");
      }
    } catch {
      toast.error("Failed to update activity");
    }
  };

  const handleSavePreferences = async () => {
    setSavingPref(true);
    try {
      await customFetch.put("/career-assistant/preferences", {
        preferred_roles: prefRoles.split(",").map((s) => s.trim()).filter(Boolean),
        preferred_technologies: prefTech.split(",").map((s) => s.trim()).filter(Boolean),
      });
      toast.success("Career preferences updated");
      loadAll();
    } catch {
      toast.error("Failed to update career preferences");
    } finally {
      setSavingPref(false);
    }
  };

  if (loadingOverview) {
    return <div className="p-6 max-w-6xl mx-auto text-sm text-slate-500">Loading AI Career Assistant...</div>;
  }

  if (error) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex items-center justify-between">
          <span>{error}</span>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold"
          >
            <FiRefreshCw /> Retry
          </button>
        </div>
      </div>
    );
  }

  const re = overview?.readiness_explanation;

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2">
            <FiCompass className="text-indigo-600" /> AI Career Assistant
          </h1>
          <p className="text-xs text-slate-500">
            Personalized career guidance grounded in your Step 13 employability profile, skill gaps, and Step 11/12 resources.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link
            to="/dashboard/student/ai-history"
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            AI History
          </Link>
          <Link
            to="/dashboard/student/ai-usage"
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            My AI Quotas
          </Link>
          <Link
            to="/dashboard/student/resume-analysis"
            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Resume Analysis
          </Link>
          <div className="px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-bold text-indigo-900">
            Official Readiness: {re?.official_score !== null && re?.official_score !== undefined ? `${re.official_score}/100` : re?.readiness_level || "Insufficient Data"}
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
          >
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "chat", label: "Assistant Chat", icon: <FiMessageSquare /> },
          { id: "profile", label: "Career Profile & Readiness", icon: <FiAward /> },
          { id: "matching", label: "Career Paths & Job Matching", icon: <FiBriefcase /> },
          { id: "plan", label: "Preparation Plans", icon: <FiTarget /> },
          { id: "prep", label: "Interview & Resume Prep", icon: <FiFileText /> },
          { id: "usage", label: "AI Usage", icon: <FiActivity /> },
          { id: "history", label: "AI History", icon: <FiClock /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
              activeTab === t.id
                ? "bg-indigo-600 text-white border-indigo-600"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Chat + History */}
      {activeTab === "chat" && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {/* Conversation History */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-800">Conversations</span>
              <button
                type="button"
                onClick={handleNewConversation}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-semibold"
              >
                <FiPlus /> New
              </button>
            </div>
            {conversations.length === 0 ? (
              <p className="text-slate-400">No conversations yet. Ask a question to begin.</p>
            ) : (
              <div className="space-y-1 max-h-96 overflow-y-auto">
                {conversations.map((c) => (
                  <div
                    key={c._id}
                    className={`flex items-center justify-between gap-1 p-2 rounded-lg border cursor-pointer ${
                      activeConvId === c._id ? "bg-indigo-50 border-indigo-200" : "border-slate-100 hover:bg-slate-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => loadConversation(c._id)}
                      className="text-left flex-1 truncate font-medium text-slate-700"
                    >
                      {c.title || "Career Session"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteConversation(c._id)}
                      className="text-slate-400 hover:text-rose-600 p-1"
                      aria-label="Delete conversation"
                    >
                      <FiTrash2 />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chat Thread */}
          <div className="md:col-span-3 bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between space-y-3 min-h-[440px]">
            <div className="space-y-3 overflow-y-auto max-h-[380px] pr-1">
              {messages.length === 0 ? (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                    Ask anything about your Step 13 readiness score, skill gaps, job role suitability, interview preparation, or 30-day study plan.
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {SUGGESTED_QUESTIONS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => handleSend(q)}
                        className="text-left text-xs px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50/50 text-indigo-800 hover:bg-indigo-100"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div
                    key={m._id || idx}
                    className={`p-3 rounded-xl text-xs whitespace-pre-wrap ${
                      m.role === "user"
                        ? "bg-indigo-600 text-white ml-8"
                        : "bg-slate-50 border border-slate-200 text-slate-800 mr-8"
                    }`}
                  >
                    <div className="font-bold mb-1 flex items-center justify-between text-[11px] opacity-80">
                      <span>{m.role === "user" ? "You" : "AI Career Assistant"}</span>
                      {m.role === "assistant" && (
                        <span>
                          {m.ai_metadata?.fallback_used ? "Grounded Fallback" : m.ai_metadata?.provider || "AI"} · Sources:{" "}
                          {(m.evidence_sources || []).join(", ") || "Step 13"}
                        </span>
                      )}
                    </div>
                    <div>{m.content}</div>
                  </div>
                ))
              )}
              {sending && <div className="text-xs text-slate-500">Generating evidence-grounded guidance...</div>}
              {lastFailedMessage && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center justify-between">
                  <span>Failed to send message.</span>
                  <button
                    type="button"
                    onClick={() => handleSend(lastFailedMessage)}
                    className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold"
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
              <input
                type="text"
                value={inputMsg}
                onChange={(e) => setInputMsg(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSend()}
                placeholder="Ask about your readiness score, skill gaps, job roles, or 30-day plan..."
                className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs"
                maxLength={2000}
              />
              <button
                type="button"
                disabled={sending || !inputMsg.trim()}
                onClick={() => handleSend()}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-50"
              >
                <FiSend /> Send
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Career Profile, Preferences & Official Score Explanation */}
      {activeTab === "profile" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-black text-slate-900 text-sm">Official Step 13 Readiness Explanation</h3>
            <p className="text-slate-500">{re?.authority_note}</p>
            <div className="space-y-1.5">
              {(re?.component_breakdown || []).map((c) => (
                <div key={c.component} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100">
                  <span className="font-semibold text-slate-800">{c.component}</span>
                  <span>
                    {c.score !== null ? `${c.score}/100` : "Insufficient evidence"} (Weight {c.weight_percentage ?? "—"}%)
                  </span>
                </div>
              ))}
            </div>
            {(re?.missing_evidence || []).length > 0 && (
              <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                Missing / Unavailable Evidence (not penalized as 0): {re.missing_evidence.join(", ")}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-black text-slate-900 text-sm">My Career Profile & Preferences</h3>
            <div>
              <div className="font-semibold text-slate-700 mb-1">Verified Skills</div>
              <div className="flex flex-wrap gap-1">
                {(overview?.profile?.verified_skills || []).length > 0 ? (
                  overview.profile.verified_skills.map((s) => (
                    <span key={s} className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {s}
                    </span>
                  ))
                ) : (
                  <span className="text-slate-400">No verified skills recorded yet</span>
                )}
              </div>
            </div>
            <div>
              <div className="font-semibold text-slate-700 mb-1">Self-Declared Skills (unverified)</div>
              <div className="flex flex-wrap gap-1">
                {(overview?.profile?.self_declared_skills || []).length > 0 ? (
                  overview.profile.self_declared_skills.map((s) => (
                    <span key={s} className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                      {s}
                    </span>
                  ))
                ) : (
                  <span className="text-slate-400">None listed</span>
                )}
              </div>
            </div>
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <label className="block font-semibold text-slate-700">Preferred Roles (comma-separated)</label>
              <input
                value={prefRoles}
                onChange={(e) => setPrefRoles(e.target.value)}
                className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
                placeholder="Software Engineer, Backend Developer"
              />
              <label className="block font-semibold text-slate-700">Preferred Technologies</label>
              <input
                value={prefTech}
                onChange={(e) => setPrefTech(e.target.value)}
                className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5"
                placeholder="React, Node.js, Python"
              />
              <button
                type="button"
                disabled={savingPref}
                onClick={handleSavePreferences}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
              >
                {savingPref ? "Saving..." : "Save Preferences"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Career Paths & Job Matching */}
      {activeTab === "matching" && (
        <div className="space-y-4 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-black text-slate-900 text-sm">AI-Suggested Career Paths</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(overview?.career_paths || []).map((cp) => (
                <div key={cp.role} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1">
                  <div className="font-bold text-slate-900">{cp.role} ({cp.category})</div>
                  <div className="text-slate-600">{cp.why_suggested}</div>
                  <div className="text-slate-500">Focus: {cp.what_to_improve}</div>
                  <div className="text-[11px] text-amber-700">{cp.advisory_note}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-black text-slate-900 text-sm">Job Role Matching (Advisory Only)</h3>
            {(overview?.job_matches || []).length === 0 ? (
              <p className="text-slate-500">No active institutional job openings matched right now.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {overview.job_matches.map((jm, idx) => (
                  <div key={jm.job_id || idx} className="p-3 rounded-xl border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{jm.job_title} — {jm.company_name}</span>
                      <span className="font-bold text-indigo-700">{jm.match_percentage}% Match</span>
                    </div>
                    <div className="text-slate-600">
                      Suitability: {jm.ai_suitability} · Gap Severity: {jm.gap_severity}
                    </div>
                    <div className="text-slate-500">
                      Missing Skills: {(jm.missing_skills || []).join(", ") || "None"}
                    </div>
                    <div className="text-[11px] text-slate-400">{jm.official_eligibility_note}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Personalized Preparation Plans */}
      {activeTab === "plan" && (
        <div className="space-y-4 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
            <input
              value={planRole}
              onChange={(e) => setPlanRole(e.target.value)}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 w-48"
              placeholder="Target Role"
            />
            <select
              value={planDays}
              onChange={(e) => setPlanDays(Number(e.target.value))}
              className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            >
              <option value={7}>7-Day Plan</option>
              <option value={15}>15-Day Plan</option>
              <option value={30}>30-Day Plan</option>
              <option value={60}>60-Day Plan</option>
            </select>
            <button
              type="button"
              onClick={handleGeneratePlan}
              className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
            >
              Generate Draft Plan
            </button>
          </div>

          {plans.map((p) => (
            <div key={p._id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900">{p.title}</div>
                  <div className="text-slate-500">Status: {p.status} · {p.note}</div>
                </div>
                {!p.student_approved && (
                  <button
                    type="button"
                    onClick={() => handleApprovePlan(p._id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold"
                  >
                    <FiCheckCircle /> Approve Plan
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {(p.activities || []).map((a) => (
                  <div key={a.activity_id} className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <div>
                      <div className="font-semibold text-slate-800">Day {a.day_number}: {a.title}</div>
                      <div className="text-slate-500">{a.reason} · {a.verification_requirement}</div>
                    </div>
                    <select
                      value={a.status}
                      onChange={(e) => handleActivityStatus(p._id, a.activity_id, e.target.value)}
                      className="border border-slate-200 rounded-lg px-2 py-1 bg-white"
                    >
                      <option value="PENDING">PENDING</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="COMPLETED">COMPLETED</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tab 5: Interview & Resume Prep */}
      {activeTab === "prep" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-black text-slate-900 text-sm">Interview Preparation (Advisory)</h3>
            <p className="text-slate-500">{overview?.interview_prep?.advisory_note}</p>
            {(overview?.interview_prep?.practice_questions || []).map((pq, i) => (
              <div key={i} className="p-3 rounded-xl bg-slate-50 border border-slate-100 space-y-1">
                <div className="font-bold text-indigo-800">{pq.type}</div>
                <div className="text-slate-800">{pq.question}</div>
                <div className="text-slate-500">Tip: {pq.tip}</div>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h3 className="font-black text-slate-900 text-sm">Resume & Profile Guidance</h3>
            <p className="text-slate-500">{overview?.resume_guidance?.review_required_note}</p>
            {(overview?.resume_guidance?.missing_profile_alerts || []).map((al, i) => (
              <div key={i} className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">
                {al}
              </div>
            ))}
            <ul className="list-disc pl-4 space-y-1 text-slate-700">
              {(overview?.resume_guidance?.suggestions || []).map((sg, i) => (
                <li key={i}>{sg}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {activeTab === "usage" && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading AI Usage...</div>}>
          <StudentAiUsage />
        </Suspense>
      )}

      {activeTab === "history" && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Loading AI History...</div>}>
          <StudentAiHistory />
        </Suspense>
      )}
    </div>
  );
};

export default StudentCareerAssistant;
