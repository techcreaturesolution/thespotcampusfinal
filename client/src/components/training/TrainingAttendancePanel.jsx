import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiAlertTriangle, FiCheckSquare, FiDownload, FiLock } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";

const TrainingAttendancePanel = ({ userRole = "TPO" }) => {
  const isCoordinator = hasAllowedRole(userRole, ["Admin", "TPO", "College", "Academic & Training Coordinator"]);
  const [programs, setPrograms] = useState([]);
  const [batches, setBatches] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [programId, setProgramId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [sessionId, setSessionId] = useState("");

  const [rosterData, setRosterData] = useState(null);
  const [marks, setMarks] = useState({});
  const [batchSummary, setBatchSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [qrTokenData, setQrTokenData] = useState(null);

  const handleGenerateQr = async () => {
    if (!sessionId) return;
    try {
      const { data } = await customFetch.post(`/training/sessions/${sessionId}/qr-token`, { ttl_minutes: 30 });
      setQrTokenData(data);
      toast.success("QR check-in token generated");
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to generate QR token");
    }
  };

  useEffect(() => {
    customFetch
      .get("/training/programs?limit=100")
      .then((res) => {
        const list = res.data?.programs || [];
        setPrograms(list);
        if (list.length > 0) setProgramId(list[0]._id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!programId) return;
    customFetch
      .get(`/training/programs/${programId}/batches`)
      .then((res) => {
        const list = res.data?.batches || [];
        setBatches(list);
        setBatchId(list[0]?._id || "");
      })
      .catch(() => setBatches([]));
  }, [programId]);

  useEffect(() => {
    if (!batchId) return;
    Promise.all([
      customFetch.get(`/training/batches/${batchId}/sessions`).catch(() => ({ data: { sessions: [] } })),
      customFetch.get(`/training/batches/${batchId}/attendance/summary`).catch(() => ({ data: null })),
    ]).then(([sRes, sumRes]) => {
      const sesList = sRes.data?.sessions || [];
      setSessions(sesList);
      setSessionId(sesList[0]?._id || "");
      setBatchSummary(sumRes.data);
    });
  }, [batchId]);

  const loadRoster = async (sid = sessionId) => {
    if (!sid) return;
    setLoading(true);
    try {
      const { data } = await customFetch.get(`/training/sessions/${sid}/attendance`);
      setRosterData(data);
      const init = {};
      for (const r of data.roster || []) {
        init[r.student_id] = { status: r.status || "PRESENT", remarks: r.remarks || "" };
      }
      setMarks(init);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to load session roster");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (sessionId) loadRoster(sessionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  const markAll = (status) => {
    setMarks((prev) => {
      const next = {};
      for (const [sid, val] of Object.entries(prev)) {
        next[sid] = { ...val, status };
      }
      return next;
    });
  };

  const handleSaveAttendance = async (submit = false) => {
    if (!sessionId) return;
    const records = Object.entries(marks).map(([student_id, val]) => ({
      student_id,
      status: val.status,
      remarks: val.remarks,
    }));
    try {
      await customFetch.post(`/training/sessions/${sessionId}/attendance`, { records, submit });
      toast.success(submit ? "Attendance submitted and locked" : "Attendance draft saved");
      await loadRoster(sessionId);
      const sumRes = await customFetch.get(`/training/batches/${batchId}/attendance/summary`).catch(() => null);
      if (sumRes?.data) setBatchSummary(sumRes.data);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to save attendance");
    }
  };

  const handleRequestCorrection = async (attendanceId, requested_status) => {
    try {
      await customFetch.post(`/training/attendance/${attendanceId}/corrections`, {
        requested_status,
        reason: "Correction requested from attendance panel",
      });
      toast.success("Correction request submitted");
      await loadRoster(sessionId);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to request correction");
    }
  };

  const handleReviewCorrection = async (attendanceId, correctionId, decision) => {
    try {
      await customFetch.patch(`/training/attendance/${attendanceId}/corrections/${correctionId}`, {
        decision,
      });
      toast.success(`Correction ${decision}`);
      await loadRoster(sessionId);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to review correction");
    }
  };

  const handleExportCsv = async () => {
    if (!batchId) return;
    try {
      const { data } = await customFetch.get(`/training/batches/${batchId}/attendance/export?format=csv`);
      const blob = new Blob([data?.csv || ""], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `batch-${batchId}-attendance.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Attendance report exported");
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to export attendance report");
    }
  };

  const isLocked = ["SUBMITTED", "LOCKED"].includes(rosterData?.session?.attendance_status);

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <FiCheckSquare className="text-indigo-600" /> Training Attendance Management
        </h3>
        <div className="flex flex-wrap gap-2">
          {sessionId && (
            <button
              type="button"
              onClick={handleGenerateQr}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-semibold"
            >
              Generate QR Token
            </button>
          )}
          {batchId && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold"
            >
              <FiDownload /> Export Batch CSV
            </button>
          )}
        </div>
      </div>

      {qrTokenData?.qr_token && (
        <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-bold text-indigo-900">Session QR Check-In Token (Valid 30 mins)</div>
            <div className="font-mono text-[11px] text-indigo-700 break-all">{qrTokenData.qr_token}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(qrTokenData.qr_token);
              toast.success("Token copied");
            }}
            className="px-3 py-1 rounded bg-white border border-indigo-300 text-indigo-700 font-bold"
          >
            Copy Token
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        <select
          value={programId}
          onChange={(e) => setProgramId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
        >
          <option value="">Select Program...</option>
          {programs.map((p) => (
            <option key={p._id} value={p._id}>{p.title}</option>
          ))}
        </select>
        <select
          value={batchId}
          onChange={(e) => setBatchId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
        >
          <option value="">Select Batch...</option>
          {batches.map((b) => (
            <option key={b._id} value={b._id}>{b.batch_name} ({b.batch_code})</option>
          ))}
        </select>
        <select
          value={sessionId}
          onChange={(e) => setSessionId(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
        >
          <option value="">Select Session...</option>
          {sessions.map((s) => (
            <option key={s._id} value={s._id}>
              {s.title} ({new Date(s.session_date).toLocaleDateString()}) [{s.attendance_status || "NOT_STARTED"}]
            </option>
          ))}
        </select>
      </div>

      {batchSummary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Enrolled Students</div>
            <div className="text-lg font-bold text-slate-900">{batchSummary.overview?.total_enrolled_students ?? 0}</div>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-indigo-700">Avg Attendance</div>
            <div className="text-lg font-bold text-indigo-900">{batchSummary.overview?.average_attendance_percentage ?? 0}%</div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-700">Pending Sessions</div>
            <div className="text-lg font-bold text-amber-900">{batchSummary.overview?.pending_attendance_submissions ?? 0}</div>
          </div>
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-rose-700 flex items-center gap-1">
              <FiAlertTriangle /> Below {batchSummary.threshold}%
            </div>
            <div className="text-lg font-bold text-rose-900">{batchSummary.overview?.low_attendance_count ?? 0}</div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-slate-500 py-4 text-center">Loading attendance roster...</div>
      ) : rosterData ? (
        <div className="space-y-3 border border-slate-200 rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-slate-900 text-sm">{rosterData.session?.title}</span>
              <span className="ml-2 px-2 py-0.5 rounded bg-slate-100 font-semibold">
                {rosterData.session?.attendance_status || "NOT_STARTED"}
              </span>
            </div>
            {!isLocked && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => markAll("PRESENT")}
                  className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 font-semibold"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  onClick={() => markAll("ABSENT")}
                  className="px-2.5 py-1 rounded bg-rose-50 text-rose-700 font-semibold"
                >
                  Mark All Absent
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveAttendance(false)}
                  className="px-3 py-1 rounded bg-slate-200 text-slate-800 font-semibold"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveAttendance(true)}
                  className="px-3 py-1 rounded bg-indigo-600 text-white font-bold inline-flex items-center gap-1"
                >
                  <FiLock /> Submit Attendance
                </button>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-slate-600 uppercase">
                <tr>
                  <th className="px-3 py-2">Student</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Remarks</th>
                  <th className="px-3 py-2">Corrections</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(rosterData.roster || []).map((row) => (
                  <tr key={row.student_id}>
                    <td className="px-3 py-2 font-medium">{row.student_name || row.student_id}</td>
                    <td className="px-3 py-2">
                      <select
                        disabled={isLocked}
                        value={marks[row.student_id]?.status || "PRESENT"}
                        onChange={(e) =>
                          setMarks((m) => ({
                            ...m,
                            [row.student_id]: { ...m[row.student_id], status: e.target.value },
                          }))
                        }
                        className="px-2 py-1 rounded border border-slate-200 bg-white"
                      >
                        <option value="PRESENT">Present</option>
                        <option value="ABSENT">Absent</option>
                        <option value="LATE">Late</option>
                        <option value="EXCUSED">Excused</option>
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        disabled={isLocked}
                        value={marks[row.student_id]?.remarks || ""}
                        onChange={(e) =>
                          setMarks((m) => ({
                            ...m,
                            [row.student_id]: { ...m[row.student_id], remarks: e.target.value },
                          }))
                        }
                        placeholder="Remarks..."
                        className="px-2 py-1 rounded border border-slate-200 bg-white"
                      />
                    </td>
                    <td className="px-3 py-2 space-x-1">
                      {isLocked && row.attendance_id && (
                        <button
                          type="button"
                          onClick={() => handleRequestCorrection(row.attendance_id, "PRESENT")}
                          className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold"
                        >
                          Request Present
                        </button>
                      )}
                      {isCoordinator &&
                        (row.correction_requests || [])
                          .filter((c) => c.review_status === "PENDING")
                          .map((c) => (
                            <span key={c._id} className="inline-flex gap-1">
                              <button
                                type="button"
                                onClick={() => handleReviewCorrection(row.attendance_id, c._id, "APPROVED")}
                                className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewCorrection(row.attendance_id, c._id, "REJECTED")}
                                className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold"
                              >
                                Reject
                              </button>
                            </span>
                          ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default TrainingAttendancePanel;
