import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiAward, FiDownload, FiEye, FiRefreshCw } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const TpoReadinessAnalyticsWidget = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [levelFilter, setLevelFilter] = useState("");
  const [targetProfileFilter, setTargetProfileFilter] = useState("");
  const [drilldown, setDrilldown] = useState(null);
  const [aiAnalytics, setAiAnalytics] = useState(null);

  const loadAnalytics = async () => {
    setLoading(true);
    setError("");
    try {
      const qs = new URLSearchParams();
      if (batchFilter) qs.set("academic_batch", batchFilter);
      if (levelFilter) qs.set("readiness_level", levelFilter);
      if (targetProfileFilter) qs.set("target_profile_code", targetProfileFilter);
      const [resWrap, aiWrap] = await Promise.all([
        customFetch.get(`/readiness/tpo/analytics?${qs.toString()}`),
        customFetch.get("/career-assistant/tpo/analytics").catch(() => ({ data: null })),
      ]);
      setData(resWrap.data || null);
      setAiAnalytics(aiWrap.data || null);
    } catch (err) {
      setError(err?.response?.data?.msg || "Failed to load TPO Readiness Analytics");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchFilter, levelFilter, targetProfileFilter]);

  const handleDrilldown = async (studentId) => {
    try {
      const { data: res } = await customFetch.get(`/readiness/tpo/students/${studentId}`);
      setDrilldown(res);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to load student readiness details");
    }
  };

  const handleExport = async () => {
    try {
      const qs = new URLSearchParams();
      if (batchFilter) qs.set("academic_batch", batchFilter);
      if (levelFilter) qs.set("readiness_level", levelFilter);
      if (targetProfileFilter) qs.set("target_profile_code", targetProfileFilter);
      const res = await customFetch.get(`/readiness/tpo/export?${qs.toString()}`, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = "tpo-readiness-report.csv";
      a.click();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to export readiness CSV");
    }
  };

  const ov = data?.overview;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
            <FiAward className="text-indigo-600" /> TPO Institutional Readiness Analytics
          </h3>
          <p className="text-xs text-slate-500">
            Institution-wide career readiness distribution, batch/branch comparisons, component performance, and student drill-down.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            placeholder="Filter Batch (e.g. 2026)"
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            className="border border-slate-200 rounded-lg px-2.5 py-1.5 w-36"
          />
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
          >
            <option value="">All Classifications</option>
            <option value="Highly Ready">Highly Ready</option>
            <option value="Ready">Ready</option>
            <option value="Developing">Developing</option>
            <option value="Needs Improvement">Needs Improvement</option>
            <option value="Insufficient Data">Insufficient Data</option>
          </select>
          <select
            value={targetProfileFilter}
            onChange={(e) => setTargetProfileFilter(e.target.value)}
            className="border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white"
            aria-label="Target Profile Filter"
          >
            <option value="">All Placement Targets</option>
            {(data?.target_profiles || []).map((tp) => (
              <option key={tp.code} value={tp.code}>
                {tp.name || tp.code}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 font-bold"
          >
            <FiDownload /> Export CSV
          </button>
          <button
            type="button"
            onClick={loadAnalytics}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold"
          >
            <FiRefreshCw /> Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-slate-500">Loading TPO readiness analytics...</p>
      ) : error ? (
        <p className="text-xs text-rose-600">{error}</p>
      ) : ov ? (
        <div className="space-y-4 text-xs">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-slate-500">Total Students</div>
              <div className="text-lg font-black text-slate-900">{ov.total_registered_students}</div>
            </div>
            <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-100">
              <div className="text-indigo-700">Avg Readiness Score</div>
              <div className="text-lg font-black text-indigo-900">{ov.average_institutional_score} / 100</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100">
              <div className="text-emerald-700">Improving / Valid</div>
              <div className="text-lg font-black text-emerald-900">{ov.students_improving} / {ov.students_with_valid_score}</div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-100">
              <div className="text-rose-700">Needs Intervention</div>
              <div className="text-lg font-black text-rose-900">{ov.students_needing_intervention}</div>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {(data.classification_distribution || []).map((c) => (
              <div key={c.label} className="p-2.5 rounded-lg border border-slate-200 bg-white">
                <div className="text-slate-500">{c.label}</div>
                <div className="font-bold text-slate-900">{c.count} ({c.percentage}%)</div>
              </div>
            ))}
          </div>

          {data.placement_target_analytics && (
            <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/50 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-amber-950">
                  Placement Target Readiness: {data.placement_target_analytics.target_profile_code}
                </div>
                <span className="text-[11px] text-amber-800">
                  Advisory Skill-Gap Readiness Only (Not Official Placement Eligibility)
                </span>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <div className="p-2 rounded-lg bg-white border border-amber-100">
                  <div className="text-slate-500">Evaluated</div>
                  <div className="font-bold text-slate-900">{data.placement_target_analytics.students_evaluated}</div>
                </div>
                <div className="p-2 rounded-lg bg-white border border-emerald-100">
                  <div className="text-emerald-700">Meeting Target</div>
                  <div className="font-bold text-emerald-900">{data.placement_target_analytics.students_meeting_target}</div>
                </div>
                <div className="p-2 rounded-lg bg-white border border-amber-100">
                  <div className="text-amber-700">Needs Preparation</div>
                  <div className="font-bold text-amber-900">{data.placement_target_analytics.students_needing_preparation}</div>
                </div>
                <div className="p-2 rounded-lg bg-white border border-rose-100">
                  <div className="text-rose-700">Critical Gaps</div>
                  <div className="font-bold text-rose-900">{data.placement_target_analytics.students_with_critical_gaps}</div>
                </div>
              </div>
            </div>
          )}

          {((data.by_department || []).length > 0 || (data.by_branch || []).length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(data.by_department || []).length > 0 && (
                <div className="border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="font-bold text-slate-800">Department Comparison</div>
                  <div className="space-y-1.5">
                    {data.by_department.map((d) => (
                      <div key={d.group} className="flex items-center justify-between bg-slate-50 rounded-lg px-2.5 py-1.5">
                        <span className="font-medium text-slate-700">{d.group}</span>
                        <span className="text-slate-600">
                          {d.student_count} students · Avg {d.average_score ?? "—"} · Cov {d.average_coverage}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {(data.by_branch || []).length > 0 && (
                <div className="border border-slate-200 rounded-xl p-3 space-y-2">
                  <div className="font-bold text-slate-800">Branch Comparison</div>
                  <div className="space-y-1.5">
                    {data.by_branch.map((b) => (
                      <div key={b.group} className="flex items-center justify-between bg-slate-50 rounded-lg px-2.5 py-1.5">
                        <span className="font-medium text-slate-700">{b.group}</span>
                        <span className="text-slate-600">
                          {b.student_count} students · Avg {b.average_score ?? "—"} · Cov {b.average_coverage}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {(data.component_analytics || []).length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
                Component-Wise Readiness Performance
              </div>
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2">Component</th>
                    <th className="text-left px-3 py-2">Valid</th>
                    <th className="text-left px-3 py-2">Insufficient</th>
                    <th className="text-left px-3 py-2">Average</th>
                    <th className="text-left px-3 py-2">Highest</th>
                    <th className="text-left px-3 py-2">Lowest</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.component_analytics.map((comp) => (
                    <tr key={comp.key}>
                      <td className="px-3 py-2 font-semibold capitalize text-slate-800">{comp.key.replace(/_/g, " ")}</td>
                      <td className="px-3 py-2">{comp.valid_count}</td>
                      <td className="px-3 py-2">{comp.insufficient_count}</td>
                      <td className="px-3 py-2 font-bold">{comp.average_score ?? "—"}</td>
                      <td className="px-3 py-2">{comp.highest_score ?? "—"}</td>
                      <td className="px-3 py-2">{comp.lowest_score ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(data.skill_gap_analytics || data.recommendation_analytics) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.skill_gap_analytics && (
                <div className="border border-slate-200 rounded-xl p-3 space-y-1.5">
                  <div className="font-bold text-slate-800">Top Institutional Skill Gaps</div>
                  {(data.skill_gap_analytics.top_missing_skills || []).length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {data.skill_gap_analytics.top_missing_skills.slice(0, 6).map((sg) => (
                        <span key={sg.skill} className="px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                          {sg.skill} ({sg.student_count})
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-slate-500">No critical skill gaps recorded.</div>
                  )}
                </div>
              )}
              {data.recommendation_analytics && (
                <div className="border border-slate-200 rounded-xl p-3 space-y-1.5">
                  <div className="font-bold text-slate-800">Recommendation Follow-Through</div>
                  <div className="text-slate-600">
                    Total: {data.recommendation_analytics.total_recommendations} · Completed:{" "}
                    {data.recommendation_analytics.completed_recommendations} ({data.recommendation_analytics.completion_rate}%)
                  </div>
                </div>
              )}
            </div>
          )}

          {(data.historical_trends || []).length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 font-bold text-slate-800">
                Historical Readiness Trends
              </div>
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2">Date</th>
                    <th className="text-left px-3 py-2">Snapshots</th>
                    <th className="text-left px-3 py-2">Avg Score</th>
                    <th className="text-left px-3 py-2">Improved</th>
                    <th className="text-left px-3 py-2">Declined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.historical_trends.slice(-7).map((ht) => (
                    <tr key={ht.date}>
                      <td className="px-3 py-2 font-medium text-slate-800">{ht.date}</td>
                      <td className="px-3 py-2">{ht.snapshots}</td>
                      <td className="px-3 py-2 font-bold">{ht.average_score ?? "—"}</td>
                      <td className="px-3 py-2 text-emerald-700">{ht.improved_count}</td>
                      <td className="px-3 py-2 text-rose-700">{ht.declined_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {(data.students || []).length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="min-w-full text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2">Student</th>
                    <th className="text-left px-3 py-2">Department</th>
                    <th className="text-left px-3 py-2">Branch</th>
                    <th className="text-left px-3 py-2">Batch</th>
                    <th className="text-left px-3 py-2">Score</th>
                    <th className="text-left px-3 py-2">Classification</th>
                    <th className="text-left px-3 py-2">Coverage</th>
                    <th className="text-left px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.students.map((st) => (
                    <tr key={st.student_id}>
                      <td className="px-3 py-2 font-semibold text-slate-800">{st.student_name}</td>
                      <td className="px-3 py-2">{st.department_name || "Unspecified"}</td>
                      <td className="px-3 py-2">{st.branch_name || "Unspecified"}</td>
                      <td className="px-3 py-2">{st.academic_batch}</td>
                      <td className="px-3 py-2 font-bold">{st.overall_score ?? "—"}</td>
                      <td className="px-3 py-2">{st.readiness_level}</td>
                      <td className="px-3 py-2">{st.evidence_coverage_percentage}%</td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => handleDrilldown(st.student_id)}
                          className="text-indigo-600 font-semibold hover:underline inline-flex items-center gap-1"
                        >
                          <FiEye /> Drill-Down
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {drilldown && (
            <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/40 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-900">
                  Student Readiness Drill-Down — Score: {drilldown.readiness?.overall_score ?? "Insufficient Data"} ({drilldown.readiness?.readiness_level})
                </span>
                <button type="button" onClick={() => setDrilldown(null)} className="text-slate-500 hover:underline">Close</button>
              </div>
              <div className="text-slate-600">
                Timeline snapshots: {(drilldown.timeline || []).length} · Recommendations: {(drilldown.recommendations || []).length}
              </div>
            </div>
          )}

          {aiAnalytics?.overview && (
            <div className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/30 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900">AI Career Assistant Institutional Engagement</span>
                <span className="text-[11px] text-slate-500">{aiAnalytics.privacy_notice}</span>
              </div>
              <div className="text-slate-700">
                Active Students: <strong>{aiAnalytics.overview.active_students_count}</strong> · Interactions:{" "}
                <strong>{aiAnalytics.overview.total_interactions}</strong> · Approved Plans:{" "}
                <strong>{aiAnalytics.overview.approved_prep_plans}</strong> / {aiAnalytics.overview.total_prep_plans}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};

export default TpoReadinessAnalyticsWidget;
