import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiCalendar, FiLayers, FiPlus, FiRefreshCw, FiUserPlus, FiUsers } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";

const BatchManagementPanel = ({ userRole = "TPO" }) => {
  const isCoordinator = hasAllowedRole(userRole, ["Admin", "TPO", "College", "Academic & Training Coordinator"]);
  const [batches, setBatches] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [assignmentSummary, setAssignmentSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ program_id: "", status: "", mode: "", search: "" });

  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    program_id: "",
    batch_name: "",
    batch_code: "",
    capacity: 50,
    mode: "Hybrid",
    location_or_link: "",
    start_date: "",
    end_date: "",
  });

  const [selectedBatch, setSelectedBatch] = useState(null);
  const [batchDashboard, setBatchDashboard] = useState(null);
  const [eligibleStudents, setEligibleStudents] = useState([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [assignTrainerId, setAssignTrainerId] = useState("");
  const [transferTargetId, setTransferTargetId] = useState("");
  const [sessionForm, setSessionForm] = useState({
    title: "",
    session_date: "",
    start_time: "10:00",
    end_time: "11:30",
    mode: "Online",
  });

  const loadBatches = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.program_id) qs.set("program_id", filters.program_id);
      if (filters.status) qs.set("status", filters.status);
      if (filters.mode) qs.set("mode", filters.mode);
      if (filters.search.trim()) qs.set("search", filters.search.trim());

      const [bRes, pRes, tRes, aRes] = await Promise.all([
        customFetch.get(`/training/batches?${qs.toString()}`),
        customFetch.get("/training/programs?limit=100").catch(() => ({ data: { programs: [] } })),
        isCoordinator
          ? customFetch.get("/training/trainers?status=ACTIVE&limit=100").catch(() => ({ data: { trainers: [] } }))
          : Promise.resolve({ data: { trainers: [] } }),
        customFetch.get("/training/assignments/dashboard").catch(() => null),
      ]);
      setBatches(bRes.data?.batches || []);
      const progList = pRes.data?.programs || [];
      setPrograms(progList);
      setTrainers(tRes.data?.trainers || []);
      if (aRes?.data?.summary) setAssignmentSummary(aRes.data.summary);
      if (!createForm.program_id && progList.length > 0) {
        setCreateForm((f) => ({ ...f, program_id: progList[0]._id }));
      }
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to load training batches");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBatches();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.program_id, filters.status, filters.mode]);

  const inspectBatch = async (batch) => {
    setSelectedBatch(batch);
    try {
      const [dashRes, eligRes] = await Promise.all([
        customFetch.get(`/training/batches/${batch._id}/dashboard`),
        isCoordinator
          ? customFetch
              .get(`/training/programs/${batch.program_id}/eligible-students`)
              .catch(() => ({ data: { eligible_students: [] } }))
          : Promise.resolve({ data: { eligible_students: [] } }),
      ]);
      setBatchDashboard(dashRes.data);
      setEligibleStudents(eligRes.data?.eligible_students || []);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to load batch dashboard");
    }
  };

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    if (!createForm.program_id) {
      toast.error("Select a training program");
      return;
    }
    try {
      await customFetch.post(`/training/programs/${createForm.program_id}/batches`, createForm);
      toast.success("Training batch created");
      setShowCreate(false);
      setCreateForm((f) => ({ ...f, batch_name: "", batch_code: "" }));
      await loadBatches();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to create batch");
    }
  };

  const handleStatusChange = async (batchId, status) => {
    try {
      await customFetch.patch(`/training/batches/${batchId}/status`, { status });
      toast.success(`Batch updated to ${status}`);
      await loadBatches();
      if (selectedBatch?._id === batchId) inspectBatch({ ...selectedBatch, status });
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to update batch status");
    }
  };

  const handleBulkAllocate = async () => {
    if (!selectedBatch || selectedStudentIds.length === 0) return;
    try {
      const { data } = await customFetch.post(`/training/batches/${selectedBatch._id}/bulk-enroll`, {
        student_ids: selectedStudentIds,
      });
      toast.success(`Allocated ${data.enrolled_count} student(s); skipped ${data.skipped_count}`);
      setSelectedStudentIds([]);
      await inspectBatch(selectedBatch);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Bulk allocation failed");
    }
  };

  const handleAssignTrainer = async () => {
    if (!selectedBatch || !assignTrainerId) return;
    try {
      await customFetch.post(`/training/batches/${selectedBatch._id}/trainers`, {
        trainer_id: assignTrainerId,
      });
      toast.success("Trainer assigned to batch");
      setAssignTrainerId("");
      await inspectBatch(selectedBatch);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to assign trainer");
    }
  };

  const handleTransferStudent = async (studentId) => {
    if (!selectedBatch || !transferTargetId) {
      toast.error("Select a target batch first");
      return;
    }
    try {
      await customFetch.post(`/training/batches/${selectedBatch._id}/transfer`, {
        student_id: studentId,
        target_batch_id: transferTargetId,
      });
      toast.success("Student transferred");
      await inspectBatch(selectedBatch);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to transfer student");
    }
  };

  const handleWithdrawAssignment = async (enrollmentId) => {
    try {
      await customFetch.patch(`/training/assignments/${enrollmentId}/status`, {
        status: "WITHDRAWN",
        reason: "Removed by coordinator",
      });
      toast.success("Student withdrawn from batch");
      await inspectBatch(selectedBatch);
      await loadBatches();
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to withdraw student");
    }
  };

  const handleCreateSession = async (e) => {
    e.preventDefault();
    if (!selectedBatch) return;
    try {
      await customFetch.post(`/training/batches/${selectedBatch._id}/sessions`, sessionForm);
      toast.success("Batch session scheduled");
      setSessionForm({ title: "", session_date: "", start_time: "10:00", end_time: "11:30", mode: "Online" });
      await inspectBatch(selectedBatch);
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to schedule session");
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <FiLayers className="text-indigo-600" /> Training Batch Management
        </h3>
        {isCoordinator && (
          <button
            type="button"
            onClick={() => setShowCreate((s) => !s)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold"
          >
            <FiPlus /> {showCreate ? "Close" : "Create Batch"}
          </button>
        )}
      </div>

      {assignmentSummary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Total Assignments</div>
            <div className="text-lg font-bold text-slate-900">{assignmentSummary.total_assignments}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-700">Active Assigned</div>
            <div className="text-lg font-bold text-emerald-900">{assignmentSummary.total_active_assignments}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-700">Transferred</div>
            <div className="text-lg font-bold text-amber-900">{assignmentSummary.total_transferred}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
            <div className="text-rose-700">Withdrawn</div>
            <div className="text-lg font-bold text-rose-900">{assignmentSummary.total_withdrawn}</div>
          </div>
        </div>
      )}

      {showCreate && isCoordinator && (
        <form onSubmit={handleCreateBatch} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <select
              value={createForm.program_id}
              onChange={(e) => setCreateForm((f) => ({ ...f, program_id: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="">Select Program *</option>
              {programs.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.title} ({p.program_code})
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Batch Name *"
              value={createForm.batch_name}
              onChange={(e) => setCreateForm((f) => ({ ...f, batch_name: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="text"
              required
              placeholder="Batch Code *"
              value={createForm.batch_code}
              onChange={(e) => setCreateForm((f) => ({ ...f, batch_code: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
            <input
              type="number"
              min="1"
              placeholder="Capacity"
              value={createForm.capacity}
              onChange={(e) => setCreateForm((f) => ({ ...f, capacity: Number(e.target.value) }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <select
              value={createForm.mode}
              onChange={(e) => setCreateForm((f) => ({ ...f, mode: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Online">Online</option>
              <option value="Offline">Offline</option>
              <option value="Hybrid">Hybrid</option>
            </select>
            <input
              type="date"
              value={createForm.start_date}
              onChange={(e) => setCreateForm((f) => ({ ...f, start_date: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="date"
              value={createForm.end_date}
              onChange={(e) => setCreateForm((f) => ({ ...f, end_date: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold">
            Save Batch
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          placeholder="Search batch name or code..."
          value={filters.search}
          onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
          className="px-3 py-1.5 rounded-lg border border-slate-200"
        />
        <select
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
          className="px-3 py-1.5 rounded-lg border border-slate-200"
        >
          <option value="">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="OPEN_FOR_ENROLLMENT">Open for Enrollment</option>
          <option value="ONGOING">Ongoing</option>
          <option value="ON_HOLD">On Hold</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <button
          type="button"
          onClick={loadBatches}
          className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold inline-flex items-center gap-1"
        >
          <FiRefreshCw /> Filter
        </button>
      </div>

      {loading ? (
        <div className="text-slate-500 py-4 text-center">Loading batches...</div>
      ) : batches.length === 0 ? (
        <div className="text-slate-500 py-6 text-center border border-dashed border-slate-300 rounded-xl">
          No training batches found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {batches.map((b) => (
            <div key={b._id} className="p-3.5 rounded-xl border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono font-bold text-indigo-700">{b.batch_code}</span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">{b.status}</span>
              </div>
              <div className="font-bold text-slate-900 text-sm">{b.batch_name}</div>
              <div className="text-slate-500">
                Mode: {b.mode || "Hybrid"} · Capacity: {b.capacity}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => inspectBatch(b)}
                  className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold"
                >
                  Batch Dashboard
                </button>
                {isCoordinator && b.status === "PLANNED" && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(b._id, "OPEN_FOR_ENROLLMENT")}
                    className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 font-semibold"
                  >
                    Open Enrollment
                  </button>
                )}
                {isCoordinator && ["OPEN_FOR_ENROLLMENT", "PLANNED"].includes(b.status) && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(b._id, "ONGOING")}
                    className="px-2.5 py-1 rounded bg-sky-50 text-sky-700 font-semibold"
                  >
                    Start Batch
                  </button>
                )}
                {isCoordinator && b.status === "ONGOING" && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(b._id, "COMPLETED")}
                    className="px-2.5 py-1 rounded bg-violet-50 text-violet-700 font-semibold"
                  >
                    Complete
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {selectedBatch && batchDashboard && (
        <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="font-bold text-slate-900 text-sm">
              {selectedBatch.batch_name} ({selectedBatch.batch_code}) — Dashboard
            </h4>
            <div className="flex gap-2">
              <span className="px-2.5 py-1 rounded bg-white border border-slate-200 font-semibold">
                Enrolled: {batchDashboard.overview?.enrolled_count}/{batchDashboard.overview?.capacity}
              </span>
              <span className="px-2.5 py-1 rounded bg-white border border-slate-200 font-semibold">
                Sessions: {batchDashboard.overview?.completed_sessions}/{batchDashboard.overview?.total_sessions} ({batchDashboard.overview?.completion_percentage}%)
              </span>
            </div>
          </div>

          {isCoordinator && eligibleStudents.length > 0 && (
            <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 flex items-center gap-1">
                  <FiUsers /> Eligible Students ({eligibleStudents.length})
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedStudentIds(
                        eligibleStudents.filter((s) => !s.already_enrolled).map((s) => s._id)
                      )
                    }
                    className="px-2.5 py-1 rounded border border-slate-300 text-slate-700 font-semibold"
                  >
                    Select All Eligible
                  </button>
                  <button
                    type="button"
                    disabled={selectedStudentIds.length === 0}
                    onClick={handleBulkAllocate}
                    className="px-3 py-1 rounded bg-emerald-600 text-white font-bold disabled:opacity-50"
                  >
                    Allocate Selected ({selectedStudentIds.length})
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
                {eligibleStudents.map((st) => (
                  <label key={st._id} className="flex items-center gap-2 p-1.5 rounded border border-slate-100">
                    <input
                      type="checkbox"
                      disabled={st.already_enrolled}
                      checked={st.already_enrolled || selectedStudentIds.includes(st._id)}
                      onChange={(e) => {
                        setSelectedStudentIds((prev) =>
                          e.target.checked ? [...prev, st._id] : prev.filter((id) => id !== st._id)
                        );
                      }}
                    />
                    <span className="font-medium">{st.student_name}</span>
                    <span className="text-slate-500">{st.academic_batch || ""}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {isCoordinator && (
            <div className="flex flex-wrap gap-2">
              <select
                value={assignTrainerId}
                onChange={(e) => setAssignTrainerId(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
              >
                <option value="">Assign Trainer from S12-02...</option>
                {trainers.map((t) => (
                  <option key={t._id} value={t.user_id || t._id}>
                    {t.name} ({t.trainer_type})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleAssignTrainer}
                className="px-3 py-1.5 rounded bg-indigo-600 text-white font-semibold inline-flex items-center gap-1"
              >
                <FiUserPlus /> Assign Trainer
              </button>
            </div>
          )}

          {isCoordinator && (
            <form onSubmit={handleCreateSession} className="flex flex-wrap gap-2">
              <input
                type="text"
                required
                placeholder="New Session Title"
                value={sessionForm.title}
                onChange={(e) => setSessionForm((s) => ({ ...s, title: e.target.value }))}
                className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
              />
              <input
                type="date"
                required
                value={sessionForm.session_date}
                onChange={(e) => setSessionForm((s) => ({ ...s, session_date: e.target.value }))}
                className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-slate-800 text-white font-semibold inline-flex items-center gap-1"
              >
                <FiCalendar /> Add Session
              </button>
            </form>
          )}

          {Array.isArray(batchDashboard.enrollments) && batchDashboard.enrollments.length > 0 && isCoordinator && (
            <div className="p-3 rounded-lg bg-white border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700">Transfer Enrolled Student</span>
                <select
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  className="px-2 py-1 rounded border border-slate-200"
                >
                  <option value="">Target Batch...</option>
                  {batches
                    .filter((b) => b._id !== selectedBatch._id && String(b.program_id) === String(selectedBatch.program_id))
                    .map((b) => (
                      <option key={b._id} value={b._id}>
                        {b.batch_name} ({b.batch_code})
                      </option>
                    ))}
                </select>
              </div>
              {batchDashboard.enrollments
                .filter((e) => !["WITHDRAWN", "CANCELLED"].includes(e.status))
                .slice(0, 5)
                .map((e) => (
                  <div key={e._id} className="flex items-center justify-between text-slate-700">
                    <span>Student ID: {String(e.student_id).slice(-6)} ({e.status})</span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleTransferStudent(e.student_id)}
                        className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold"
                      >
                        Transfer
                      </button>
                      <button
                        type="button"
                        onClick={() => handleWithdrawAssignment(e._id)}
                        className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 font-semibold"
                      >
                        Withdraw
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default BatchManagementPanel;
