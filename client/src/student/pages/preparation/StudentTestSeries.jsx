import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "react-toastify";
import customFetch from "../../../utils/customFetch";

const TABS = [
  { key: "available", label: "Available" },
  { key: "enrolled", label: "Enrolled" },
  { key: "in_progress", label: "In Progress" },
  { key: "completed", label: "Completed" },
  { key: "upcoming", label: "Upcoming" },
];

export default function StudentTestSeries() {
  const navigate = useNavigate();
  const [dashboard, setDashboard] = useState(null);
  const [activeTab, setActiveTab] = useState("available");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedDetail, setSelectedDetail] = useState(null);

  async function loadDashboard() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      const { data } = await customFetch.get(
        `/test-series/student/dashboard?${params.toString()}`,
      );
      setDashboard(data);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load test series");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleEnroll(seriesId) {
    try {
      await customFetch.post(`/test-series/student/${seriesId}/enroll`);
      toast.success("Enrolled in test series!");
      loadDashboard();
      openSeries(seriesId);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Unable to enroll");
    }
  }

  async function openSeries(seriesId) {
    try {
      const { data } = await customFetch.get(`/test-series/student/${seriesId}`);
      setSelectedDetail(data);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Unable to open test series");
    }
  }

  async function handleStartTest(seriesId, testItemId) {
    try {
      const { data } = await customFetch.post(
        `/test-series/student/${seriesId}/tests/${testItemId}/start`,
      );
      navigate(`/dashboard/student/preparation/take-test/${data.attempt._id}`, {
        state: {
          attempt: data.attempt,
          questions: data.questions,
          remainingSeconds: data.remaining_seconds,
        },
      });
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Unable to start test");
    }
  }

  const list = dashboard?.[activeTab] || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Test Series</h1>
          <p className="text-xs text-slate-500">
            Enroll in structured placement test series, unlock tests sequentially, and track your completion progress.
          </p>
        </div>
        <div className="flex gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search test series..."
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={loadDashboard}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
          >
            Search
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setActiveTab(t.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              activeTab === t.key
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            {t.label} ({dashboard?.[t.key]?.length ?? 0})
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-slate-500">Loading test series...</div>
      ) : list.length === 0 ? (
        <div className="py-8 text-center text-xs text-slate-500">
          No test series found in this category.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {list.map((s) => (
            <div
              key={s._id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
            >
              <div className="flex justify-between items-start gap-2">
                <div>
                  <span className="text-[11px] font-mono text-indigo-600 font-semibold">
                    {s.series_code}
                  </span>
                  <h3 className="text-base font-bold text-slate-900">{s.title}</h3>
                </div>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase">
                  {s.difficulty}
                </span>
              </div>
              <p className="text-xs text-slate-600 line-clamp-2">{s.description || "Structured placement practice series."}</p>
              <div className="text-xs text-slate-700 space-y-1">
                <div>
                  Tests: <strong>{s.progress?.testsCompleted ?? 0}</strong> /{" "}
                  <strong>{s.progress?.totalTests ?? s.total_tests ?? 0}</strong> (
                  {s.progress?.completionPercentage ?? 0}%)
                </div>
                {s.progress?.averageScore !== null && s.progress?.averageScore !== undefined && (
                  <div>Average Score: <strong>{s.progress.averageScore}</strong></div>
                )}
              </div>
              <div className="pt-2 flex gap-2">
                {!s.is_enrolled ? (
                  <button
                    type="button"
                    onClick={() => handleEnroll(s._id)}
                    className="w-full rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    Enroll Now
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openSeries(s._id)}
                    className="w-full rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    Open Series
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedDetail && (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/30 p-5 space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                {selectedDetail.series?.title}
              </h2>
              <p className="text-xs text-slate-600">
                {selectedDetail.series?.instructions || "Complete tests in order according to unlock rules."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedDetail(null)}
              className="text-xs font-semibold text-slate-600"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded bg-white p-2.5 border border-slate-200">
              Completed: <strong>{selectedDetail.progress?.testsCompleted}</strong> / {selectedDetail.progress?.totalTests}
            </div>
            <div className="rounded bg-white p-2.5 border border-slate-200">
              Passed: <strong>{selectedDetail.progress?.testsPassed}</strong> | Failed: <strong>{selectedDetail.progress?.testsFailed}</strong>
            </div>
            <div className="rounded bg-white p-2.5 border border-slate-200">
              Marks: <strong>{selectedDetail.progress?.totalMarksObtained}</strong> / {selectedDetail.progress?.totalPossibleMarks}
            </div>
            <div className="rounded bg-white p-2.5 border border-slate-200">
              Progress: <strong>{selectedDetail.progress?.completionPercentage}%</strong>
            </div>
          </div>

          <div className="space-y-2">
            {(selectedDetail.tests || []).map((t) => (
              <div
                key={t._id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white p-3 border border-slate-200 text-xs"
              >
                <div>
                  <div className="font-bold text-slate-900">
                    Test #{t.sequence} {t.title_override ? `— ${t.title_override}` : ""}
                  </div>
                  <div className="text-slate-500">
                    Attempts: {t.attempts_used}/{t.max_attempts} |{" "}
                    {t.is_completed
                      ? `Best: ${t.best_score} (${t.best_percentage}%) ${t.is_passed ? "• Passed" : "• Not Passed"}`
                      : t.is_unlocked
                        ? "Unlocked"
                        : `Locked: ${t.lock_reason}`}
                  </div>
                </div>
                <div>
                  <button
                    type="button"
                    disabled={!t.can_start}
                    onClick={() => handleStartTest(selectedDetail.series._id, t._id)}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-500"
                  >
                    {t.in_progress_attempt_id ? "Resume Test" : t.is_completed ? "Retake Test" : "Start Test"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
