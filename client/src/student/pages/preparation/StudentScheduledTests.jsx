import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../../utils/customFetch";

const TABS = [
  { key: "upcoming", label: "Upcoming" },
  { key: "today", label: "Today" },
  { key: "ongoing", label: "Ongoing" },
  { key: "registered", label: "Registered" },
  { key: "completed", label: "Completed" },
  { key: "missed", label: "Missed" },
  { key: "cancelled", label: "Cancelled" },
];

function formatCountdown(seconds) {
  if (!seconds || seconds <= 0) return "Starting now";
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export default function StudentScheduledTests() {
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(null);
  const [activeTab, setActiveTab] = useState("upcoming");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [prefs, setPrefs] = useState({ reminders_enabled: true, email_enabled: true });

  async function loadDashboard() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      const [dashRes, prefRes] = await Promise.allSettled([
        customFetch.get(`/scheduled-practice/student/dashboard?${params.toString()}`),
        customFetch.get("/test-notifications/student/preferences"),
      ]);
      if (dashRes.status === "fulfilled") setDashboard(dashRes.value.data);
      if (prefRes.status === "fulfilled" && prefRes.value.data?.preferences) {
        setPrefs(prefRes.value.data.preferences);
      }
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load scheduled practice tests");
    } finally {
      setLoading(false);
    }
  }

  async function togglePreference(key) {
    try {
      const next = { ...prefs, [key]: !prefs[key] };
      setPrefs(next);
      await customFetch.put("/test-notifications/student/preferences", { [key]: next[key] });
      toast.success("Notification preferences updated");
    } catch {
      toast.error("Could not update notification preferences");
    }
  }

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRegister(scheduleId) {
    try {
      await customFetch.post(`/scheduled-practice/student/${scheduleId}/register`);
      toast.success("Registered for scheduled test");
      await loadDashboard();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Registration failed");
    }
  }

  async function handleCancelRegistration(scheduleId) {
    try {
      await customFetch.delete(`/scheduled-practice/student/${scheduleId}/register`);
      toast.info("Registration cancelled");
      await loadDashboard();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Could not cancel registration");
    }
  }

  async function handleStartTest(scheduleId) {
    try {
      const { data } = await customFetch.post(`/scheduled-practice/student/${scheduleId}/start`);
      const attempt = data.attempt;
      navigate(`/dashboard/student/preparation/take-test/${attempt._id}`, {
        state: {
          attempt,
          questions: data.questions,
          remainingSeconds: data.remaining_seconds,
        },
      });
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Unable to start scheduled test");
    }
  }

  const items = (dashboard && dashboard[activeTab]) || [];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Scheduled Practice Tests</h1>
          <p className="text-sm text-slate-500">
            View upcoming sessions, register early, and launch tests during the live window
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search scheduled tests..."
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Search
          </button>
        </div>
      </div>

      {/* Notification Preferences Strip */}
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
        <span className="font-semibold">Notification Preferences:</span>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={prefs.reminders_enabled !== false}
            onChange={() => togglePreference("reminders_enabled")}
          />
          Test Reminders
        </label>
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={prefs.email_enabled !== false}
            onChange={() => togglePreference("email_enabled")}
          />
          Email Alerts
        </label>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map((t) => {
          const count = dashboard?.[t.key]?.length ?? 0;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                activeTab === t.key
                  ? "bg-indigo-600 text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {t.label} ({count})
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading scheduled practice tests...
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No scheduled tests in this category.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((item) => (
            <div
              key={item._id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900">{item.title}</h3>
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {item.status}
                  </span>
                </div>
                {item.description && (
                  <p className="mt-1 text-xs text-slate-600">{item.description}</p>
                )}
                <div className="mt-3 space-y-1 text-xs text-slate-500">
                  <div>Starts: {new Date(item.start_at).toLocaleString()}</div>
                  <div>Ends: {new Date(item.end_at).toLocaleString()}</div>
                  <div>Duration: {item.duration_minutes} mins</div>
                  {item.is_upcoming && (
                    <div className="font-medium text-indigo-600">
                      Starts in: {formatCountdown(item.starts_in_seconds)}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                {!item.is_cancelled && !item.is_registered && (
                  <button
                    type="button"
                    onClick={() => handleRegister(item._id)}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                  >
                    Register
                  </button>
                )}
                {!item.is_cancelled && item.is_registered && item.is_upcoming && (
                  <button
                    type="button"
                    onClick={() => handleCancelRegistration(item._id)}
                    className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                  >
                    Cancel Registration
                  </button>
                )}
                {item.is_ongoing && (!item.registration_required || item.is_registered) && (
                  <button
                    type="button"
                    onClick={() => handleStartTest(item._id)}
                    className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    Start / Resume Test
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
