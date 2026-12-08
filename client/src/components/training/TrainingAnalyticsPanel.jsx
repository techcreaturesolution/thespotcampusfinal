import React, { useEffect, useState } from "react";
import { FiBarChart2, FiDownload, FiTrendingUp } from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const TrainingAnalyticsPanel = ({ userRole = "TPO" }) => {
  const [programFilter, setProgramFilter] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [overviewData, setOverviewData] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [batches, setBatches] = useState([]);
  const [students, setStudents] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [trendsData, setTrendsData] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadAnalytics = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (programFilter) qs.set("program_id", programFilter);
      if (startDate) qs.set("start_date", startDate);
      if (endDate) qs.set("end_date", endDate);
      const q = qs.toString();

      const [ovRes, prRes, baRes, stRes, trRes, tdRes] = await Promise.all([
        customFetch.get(`/training/analytics/overview?${q}`).catch(() => ({ data: null })),
        customFetch.get(`/training/analytics/programs?${q}`).catch(() => ({ data: { programs: [] } })),
        customFetch.get(`/training/analytics/batches?${q}`).catch(() => ({ data: { batches: [] } })),
        customFetch.get(`/training/analytics/students?${q}`).catch(() => ({ data: { students: [] } })),
        customFetch.get(`/training/analytics/trainers?${q}`).catch(() => ({ data: { trainers: [] } })),
        customFetch.get(`/training/analytics/trends?${q}`).catch(() => ({ data: null })),
      ]);

      setOverviewData(ovRes.data || null);
      setPrograms(prRes.data?.programs || []);
      setBatches(baRes.data?.batches || []);
      setStudents(stRes.data?.students || []);
      setTrainers(trRes.data?.trainers || []);
      setTrendsData(tdRes.data || null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [programFilter, startDate, endDate]);

  const ov = overviewData?.overview;
  const perf = overviewData?.performance;

  const qsExport = new URLSearchParams();
  if (programFilter) qsExport.set("program_id", programFilter);
  if (startDate) qsExport.set("start_date", startDate);
  if (endDate) qsExport.set("end_date", endDate);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiBarChart2 className="text-indigo-600" /> Training Analytics ({userRole})
          </h3>
          <p className="text-xs text-slate-500">
            Unified analytics across programs, batches, attendance, assignments, assessments, completion, and certificates.
          </p>
        </div>
        <a
          href={`/api/training/analytics/export?${qsExport.toString()}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
        >
          <FiDownload /> Export Analytics CSV
        </a>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <select
          value={programFilter}
          onChange={(e) => setProgramFilter(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
        >
          <option value="">All Training Programs</option>
          {programs.map((p) => (
            <option key={p.program_id} value={p.program_id}>{p.program_name}</option>
          ))}
        </select>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
          title="Start Date"
        />
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
          title="End Date"
        />
      </div>

      {loading ? (
        <div className="text-xs text-slate-500">Loading training analytics...</div>
      ) : (
        <>
          {ov && perf && (
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Programs / Batches</div>
                <div className="text-xl font-bold">{ov.total_programs} / {ov.total_batches}</div>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="text-indigo-700">Enrolled / Completed</div>
                <div className="text-xl font-bold text-indigo-800">
                  {ov.total_enrolled_students} / {ov.students_completed}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <div className="text-emerald-700">Completion / Attendance</div>
                <div className="text-xl font-bold text-emerald-800">
                  {perf.overall_completion_rate}% / {perf.average_attendance_percentage}%
                </div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <div className="text-amber-700">At-Risk / Delayed</div>
                <div className="text-xl font-bold text-amber-800">
                  {ov.students_at_risk} / {ov.students_delayed}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
                <div className="text-purple-700">Assess Pass / Certs</div>
                <div className="text-xl font-bold text-purple-800">
                  {perf.assessment_pass_rate}% / {ov.total_certificates_issued}
                </div>
              </div>
            </div>
          )}

          {trendsData?.insights?.length > 0 && (
            <div className="p-3 rounded-xl bg-indigo-50/50 border border-indigo-200 text-xs space-y-1">
              <div className="font-bold text-indigo-900 flex items-center gap-1">
                <FiTrendingUp /> Actionable Training Insights
              </div>
              {trendsData.insights.map((ins, i) => (
                <div key={i} className="text-slate-700">• {ins.message}</div>
              ))}
            </div>
          )}

          {programs.length > 0 && (
            <div className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-2">
              <div className="font-bold text-slate-800">Program Performance Comparison</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {programs.map((p) => (
                  <div key={p.program_id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-semibold text-slate-900">{p.program_name}</div>
                    <div className="text-slate-600">
                      Enrolled: {p.enrolled_students} · Completion: {p.completion_rate}% · Avg Progress: {p.average_progress}% · Certs: {p.certificates_issued}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {batches.length > 0 && (
            <div className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-2">
              <div className="font-bold text-slate-800">Batch Analytics</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {batches.map((b) => (
                  <div key={b.batch_id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-semibold text-slate-900">{b.batch_name}</div>
                    <div className="text-slate-600">
                      Attendance: {b.average_attendance}% · Progress: {b.average_progress}% · Completion: {b.completion_rate}%
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {trainers.length > 0 && (
            <div className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-2">
              <div className="font-bold text-slate-800">Trainer Workload</div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {trainers.map((t) => (
                  <div key={t.trainer_id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="font-semibold text-slate-900">{t.trainer_name} ({t.trainer_type})</div>
                    <div className="text-slate-600">
                      Batches: {t.assigned_batches} · Students: {t.students_handled} · Pending Evals: {t.pending_assignment_evaluations}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {students.length > 0 && (
            <div className="p-3 rounded-xl border border-slate-200 bg-white text-xs space-y-2">
              <div className="font-bold text-slate-800">Student Performance Classification</div>
              <div className="space-y-1">
                {students.map((s) => (
                  <div key={s.student_id} className="flex items-center justify-between p-2 rounded bg-slate-50 border border-slate-100">
                    <span className="font-semibold text-slate-900">{s.student_name}</span>
                    <span className="text-slate-600">
                      Progress: {s.overall_progress}% · Attendance: {s.attendance_percentage}% · {s.classification}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default TrainingAnalyticsPanel;
