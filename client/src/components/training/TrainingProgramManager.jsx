import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiBookOpen, FiCalendar, FiLayers, FiPlus, FiUsers } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";
import TrainerManagementPanel from "./TrainerManagementPanel";
import BatchManagementPanel from "./BatchManagementPanel";
import TrainingAttendancePanel from "./TrainingAttendancePanel";
import TrainingAssignmentPanel from "./TrainingAssignmentPanel";
import TrainingAssessmentPanel from "./TrainingAssessmentPanel";
import CertificateManagementPanel from "./CertificateManagementPanel";
import TrainingCompletionPanel from "./TrainingCompletionPanel";
import TrainingAnalyticsPanel from "./TrainingAnalyticsPanel";
import TrainingCalendarPanel from "./TrainingCalendarPanel";
import TrainingNotificationPanel from "./TrainingNotificationPanel";
import ReadinessScoreManager from "../readiness/ReadinessScoreManager";

const EMPTY_PROGRAM = {
  title: "",
  program_code: "",
  description: "",
  objectives: "",
  category: "Programming and Coding",
  training_type: "TECHNICAL",
  level: "Beginner",
  mode: "Hybrid",
  duration_label: "4 Weeks",
  estimated_total_hours: 30,
  max_capacity: 100,
  allow_self_enrollment: false,
};

const TrainingProgramManager = ({ userRole = "TPO" }) => {
  const isCoordinator = hasAllowedRole(userRole, ["Admin", "TPO", "College", "Academic & Training Coordinator"]);
  const [mainTab, setMainTab] = useState("programs");
  const [stats, setStats] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter] = useState("");
  const [search, setSearch] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_PROGRAM);
  const [selectedProgram, setSelectedProgram] = useState(null);
  const [detailTab, setDetailTab] = useState("batches");
  const [batches, setBatches] = useState([]);
  const [modules, setModules] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [sessions, setSessions] = useState([]);
  const [batchStudents, setBatchStudents] = useState([]);

  const [batchForm, setBatchForm] = useState({ batch_name: "", batch_code: "", capacity: 50 });
  const [moduleForm, setModuleForm] = useState({ module_name: "", topic: "", estimated_hours: 2, sequence: 1 });
  const [sessionForm, setSessionForm] = useState({ title: "", session_date: "", start_time: "10:00", end_time: "11:30", mode: "Online", meeting_link: "" });
  const [materialForm, setMaterialForm] = useState({ title: "", material_type: "PDF", file_url: "" });
  const [trainerIdInput, setTrainerIdInput] = useState("");
  const [enrollStudentInput, setEnrollStudentInput] = useState("");

  const loadPrograms = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set("status", statusFilter);
      if (categoryFilter) qs.set("category", categoryFilter);
      if (search.trim()) qs.set("search", search.trim());
      const [listRes, statsRes] = await Promise.all([
        customFetch.get(`/training/programs?${qs.toString()}`),
        customFetch.get("/training/dashboard/stats").catch(() => null),
      ]);
      setPrograms(listRes.data?.programs || []);
      setCategories(listRes.data?.categories || []);
      if (statsRes?.data?.summary) setStats(statsRes.data.summary);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to load training programs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPrograms();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, categoryFilter]);

  const loadProgramDetails = async (prog) => {
    setSelectedProgram(prog);
    try {
      const [bRes, mRes, tRes, matRes] = await Promise.all([
        customFetch.get(`/training/programs/${prog._id}/batches`),
        customFetch.get(`/training/programs/${prog._id}/modules`),
        customFetch.get(`/training/programs/${prog._id}/trainers`),
        customFetch.get(`/training/programs/${prog._id}/materials`),
      ]);
      const bList = bRes.data?.batches || [];
      setBatches(bList);
      setModules(mRes.data?.modules || []);
      setTrainers(tRes.data?.trainers || []);
      setMaterials(matRes.data?.materials || []);
      if (bList.length > 0) {
        setSelectedBatchId(bList[0]._id);
        const [sRes, stRes] = await Promise.all([
          customFetch.get(`/training/batches/${bList[0]._id}/sessions`),
          customFetch.get(`/training/batches/${bList[0]._id}/students`).catch(() => ({ data: { students: [] } })),
        ]);
        setSessions(sRes.data?.sessions || []);
        setBatchStudents(stRes.data?.students || []);
      } else {
        setSelectedBatchId("");
        setSessions([]);
        setBatchStudents([]);
      }
    } catch (err) {
      toast.error(err.response?.data?.msg || "Failed to load program details");
    }
  };

  const handleCreateProgram = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/training/programs", form);
      toast.success("Training program created");
      setShowForm(false);
      setForm(EMPTY_PROGRAM);
      await loadPrograms();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to create program");
    }
  };

  const handleStatusChange = async (progId, status) => {
    try {
      await customFetch.patch(`/training/programs/${progId}/status`, { status });
      toast.success(`Program moved to ${status}`);
      await loadPrograms();
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to update status");
    }
  };

  const handleCreateBatch = async (e) => {
    e.preventDefault();
    if (!selectedProgram) return;
    try {
      await customFetch.post(`/training/programs/${selectedProgram._id}/batches`, batchForm);
      toast.success("Training batch created");
      setBatchForm({ batch_name: "", batch_code: "", capacity: 50 });
      await loadProgramDetails(selectedProgram);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to create batch");
    }
  };

  const handleEnrollStudent = async () => {
    if (!selectedBatchId || !enrollStudentInput.trim()) return;
    try {
      const ids = enrollStudentInput.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
      if (ids.length > 1) {
        await customFetch.post(`/training/batches/${selectedBatchId}/bulk-enroll`, { student_ids: ids });
      } else {
        await customFetch.post(`/training/batches/${selectedBatchId}/enroll`, { student_id: ids[0] });
      }
      toast.success("Student(s) enrolled");
      setEnrollStudentInput("");
      await loadProgramDetails(selectedProgram);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to enroll student");
    }
  };

  const handleAddModule = async (e) => {
    e.preventDefault();
    if (!selectedProgram) return;
    try {
      await customFetch.post(`/training/programs/${selectedProgram._id}/modules`, moduleForm);
      toast.success("Module added");
      setModuleForm({ module_name: "", topic: "", estimated_hours: 2, sequence: modules.length + 2 });
      await loadProgramDetails(selectedProgram);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to add module");
    }
  };

  const handleCreateSession = async (e) => {
    e.preventDefault();
    if (!selectedBatchId) return;
    try {
      await customFetch.post(`/training/batches/${selectedBatchId}/sessions`, sessionForm);
      toast.success("Session scheduled");
      setSessionForm({ title: "", session_date: "", start_time: "10:00", end_time: "11:30", mode: "Online", meeting_link: "" });
      await loadProgramDetails(selectedProgram);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to schedule session");
    }
  };

  const handleAddMaterial = async (e) => {
    e.preventDefault();
    if (!selectedProgram) return;
    try {
      await customFetch.post(`/training/programs/${selectedProgram._id}/materials`, materialForm);
      toast.success("Training material attached");
      setMaterialForm({ title: "", material_type: "PDF", file_url: "" });
      await loadProgramDetails(selectedProgram);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to add material");
    }
  };

  const handleAssignTrainer = async () => {
    if (!selectedProgram || !trainerIdInput.trim()) return;
    try {
      await customFetch.post(`/training/programs/${selectedProgram._id}/trainers`, {
        trainer_id: trainerIdInput.trim(),
      });
      toast.success("Trainer assigned");
      setTrainerIdInput("");
      await loadProgramDetails(selectedProgram);
    } catch (err) {
      toast.error(err.response?.data?.msg || err.response?.data?.message || "Failed to assign trainer");
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5 mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FiBookOpen className="text-indigo-600" />
            Training Program Management ({userRole})
          </h2>
          <p className="text-xs text-slate-500">
            Create placement-readiness training programs, organize batches, assign trainers, and schedule sessions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMainTab("programs")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "programs" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Programs
          </button>
          <button
            type="button"
            onClick={() => setMainTab("batches")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "batches" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Batches
          </button>
          <button
            type="button"
            onClick={() => setMainTab("trainers")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "trainers" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Trainers
          </button>
          <button
            type="button"
            onClick={() => setMainTab("attendance")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "attendance" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Attendance
          </button>
          <button
            type="button"
            onClick={() => setMainTab("assignments")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "assignments" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Assignments
          </button>
          <button
            type="button"
            onClick={() => setMainTab("assessments")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "assessments" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Assessments
          </button>
          <button
            type="button"
            onClick={() => setMainTab("certificates")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "certificates" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Certificates
          </button>
          <button
            type="button"
            onClick={() => setMainTab("completion")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "completion" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Completion
          </button>
          <button
            type="button"
            onClick={() => setMainTab("analytics")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "analytics" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Analytics
          </button>
          <button
            type="button"
            onClick={() => setMainTab("calendar")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "calendar" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Calendar
          </button>
          <button
            type="button"
            onClick={() => setMainTab("notifications")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "notifications" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Notifications
          </button>
          <button
            type="button"
            onClick={() => setMainTab("readiness")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold ${
              mainTab === "readiness" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            Readiness
          </button>
          {isCoordinator && mainTab === "programs" && (
            <button
              type="button"
              onClick={() => setShowForm((s) => !s)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              <FiPlus /> {showForm ? "Close Form" : "New Training Program"}
            </button>
          )}
        </div>
      </div>

      {mainTab === "trainers" ? (
        <TrainerManagementPanel userRole={userRole} />
      ) : mainTab === "batches" ? (
        <BatchManagementPanel userRole={userRole} />
      ) : mainTab === "attendance" ? (
        <TrainingAttendancePanel userRole={userRole} />
      ) : mainTab === "assignments" ? (
        <TrainingAssignmentPanel userRole={userRole} />
      ) : mainTab === "assessments" ? (
        <TrainingAssessmentPanel userRole={userRole} />
      ) : mainTab === "certificates" ? (
        <CertificateManagementPanel userRole={userRole} />
      ) : mainTab === "completion" ? (
        <TrainingCompletionPanel userRole={userRole} />
      ) : mainTab === "analytics" ? (
        <TrainingAnalyticsPanel userRole={userRole} />
      ) : mainTab === "calendar" ? (
        <TrainingCalendarPanel userRole={userRole} />
      ) : mainTab === "notifications" ? (
        <TrainingNotificationPanel userRole={userRole} />
      ) : mainTab === "readiness" ? (
        <ReadinessScoreManager userRole={userRole} />
      ) : (
        <>

      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Total Programs</div>
            <div className="text-xl font-bold text-slate-900">{stats.total_programs}</div>
          </div>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-700">Published / Ongoing</div>
            <div className="text-xl font-bold text-emerald-900">
              {(stats.published_programs || 0) + (stats.ongoing_programs || 0)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
            <div className="text-indigo-700">Enrolled Students</div>
            <div className="text-xl font-bold text-indigo-900">{stats.total_enrolled_students}</div>
          </div>
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
            <div className="text-amber-700">Completed</div>
            <div className="text-xl font-bold text-amber-900">{stats.completed_programs}</div>
          </div>
        </div>
      )}

      {showForm && isCoordinator && (
        <form onSubmit={handleCreateProgram} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              required
              placeholder="Program Title *"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <input
              type="text"
              required
              placeholder="Unique Code (e.g. DSA-2026) *"
              value={form.program_code}
              onChange={(e) => setForm((f) => ({ ...f, program_code: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
            <select
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              {(categories.length > 0 ? categories : ["Programming and Coding", "Aptitude Training", "Soft Skills"]).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <select
              value={form.level}
              onChange={(e) => setForm((f) => ({ ...f, level: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Beginner">Beginner</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
            <select
              value={form.mode}
              onChange={(e) => setForm((f) => ({ ...f, mode: e.target.value }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            >
              <option value="Online">Online</option>
              <option value="Offline">Offline</option>
              <option value="Hybrid">Hybrid</option>
            </select>
            <input
              type="number"
              min="1"
              placeholder="Estimated Hours"
              value={form.estimated_total_hours}
              onChange={(e) => setForm((f) => ({ ...f, estimated_total_hours: Number(e.target.value) }))}
              className="px-3 py-2 rounded-lg border border-slate-200 bg-white"
            />
          </div>
          <textarea
            rows="2"
            placeholder="Description & Objectives"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-600 text-white font-bold">
            Create Program
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <input
          type="text"
          placeholder="Search title or code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-slate-200"
        >
          <option value="">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="PUBLISHED">Published</option>
          <option value="SCHEDULED">Scheduled</option>
          <option value="ONGOING">Ongoing</option>
          <option value="COMPLETED">Completed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <button
          type="button"
          onClick={loadPrograms}
          className="px-3 py-1.5 rounded-lg bg-slate-800 text-white font-semibold"
        >
          Search
        </button>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500 py-4 text-center">Loading training programs...</div>
      ) : programs.length === 0 ? (
        <div className="text-sm text-slate-500 py-6 text-center border border-dashed border-slate-300 rounded-xl">
          No training programs found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {programs.map((p) => (
            <div key={p._id} className="p-4 rounded-xl border border-slate-200 flex flex-col justify-between gap-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-indigo-700">{p.program_code}</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">{p.status}</span>
                </div>
                <h3 className="font-bold text-slate-900 text-sm mt-1">{p.title}</h3>
                <p className="text-slate-500 mt-0.5">
                  {p.category} · {p.level} · {p.mode} · {p.estimated_total_hours}h
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => loadProgramDetails(p)}
                  className="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 font-semibold"
                >
                  Manage Details
                </button>
                {isCoordinator && p.status === "DRAFT" && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(p._id, "PUBLISHED")}
                    className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-700 font-semibold"
                  >
                    Publish
                  </button>
                )}
                {isCoordinator && p.status === "PUBLISHED" && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(p._id, "ONGOING")}
                    className="px-2.5 py-1 rounded bg-sky-50 text-sky-700 font-semibold"
                  >
                    Start
                  </button>
                )}
                {isCoordinator && p.status === "ONGOING" && (
                  <button
                    type="button"
                    onClick={() => handleStatusChange(p._id, "COMPLETED")}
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

      {selectedProgram && (
        <div className="p-4 rounded-xl border border-indigo-200 bg-indigo-50/30 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-slate-900 text-sm">
              {selectedProgram.title} ({selectedProgram.program_code})
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {["batches", "curriculum", "sessions", "trainers", "materials"].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setDetailTab(tab)}
                  className={`px-2.5 py-1 rounded font-semibold capitalize ${
                    detailTab === tab ? "bg-indigo-600 text-white" : "bg-white text-slate-700 border border-slate-200"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          {detailTab === "batches" && (
            <div className="space-y-3">
              {isCoordinator && (
                <form onSubmit={handleCreateBatch} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Batch Name"
                    value={batchForm.batch_name}
                    onChange={(e) => setBatchForm((b) => ({ ...b, batch_name: e.target.value }))}
                    className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                  />
                  <input
                    type="text"
                    required
                    placeholder="Batch Code"
                    value={batchForm.batch_code}
                    onChange={(e) => setBatchForm((b) => ({ ...b, batch_code: e.target.value }))}
                    className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                  />
                  <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-semibold">
                    Add Batch
                  </button>
                </form>
              )}
              {batches.length > 0 && isCoordinator && (
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Enroll Student IDs (comma-separated)"
                    value={enrollStudentInput}
                    onChange={(e) => setEnrollStudentInput(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleEnrollStudent}
                    className="px-3 py-1.5 rounded bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                  >
                    <FiUsers /> Enroll
                  </button>
                </div>
              )}
              <div className="text-slate-700">
                Batches ({batches.length}) · Enrolled in active batch: {batchStudents.length}
              </div>
            </div>
          )}

          {detailTab === "curriculum" && (
            <div className="space-y-2">
              <form onSubmit={handleAddModule} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  required
                  placeholder="Module Name"
                  value={moduleForm.module_name}
                  onChange={(e) => setModuleForm((m) => ({ ...m, module_name: e.target.value }))}
                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                />
                <input
                  type="text"
                  placeholder="Topic"
                  value={moduleForm.topic}
                  onChange={(e) => setModuleForm((m) => ({ ...m, topic: e.target.value }))}
                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                />
                <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-semibold inline-flex items-center gap-1">
                  <FiLayers /> Add Module
                </button>
              </form>
              {modules.map((m) => (
                <div key={m._id} className="p-2 rounded bg-white border border-slate-200">
                  #{m.sequence} {m.module_name} ({m.estimated_hours}h)
                </div>
              ))}
            </div>
          )}

          {detailTab === "sessions" && (
            <div className="space-y-2">
              <form onSubmit={handleCreateSession} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  required
                  placeholder="Session Title"
                  value={sessionForm.title}
                  onChange={(e) => setSessionForm((s) => ({ ...s, title: e.target.value }))}
                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                />
                <input
                  type="date"
                  required
                  value={sessionForm.session_date}
                  onChange={(e) => setSessionForm((s) => ({ ...s, session_date: e.target.value }))}
                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                />
                <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-semibold inline-flex items-center gap-1">
                  <FiCalendar /> Schedule Session
                </button>
              </form>
              {sessions.map((s) => (
                <div key={s._id} className="p-2 rounded bg-white border border-slate-200">
                  {s.title} · {new Date(s.session_date).toLocaleDateString()} ({s.start_time}-{s.end_time}) [{s.status}]
                </div>
              ))}
            </div>
          )}

          {detailTab === "trainers" && (
            <div className="space-y-2">
              {isCoordinator && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Trainer User/Faculty ID"
                    value={trainerIdInput}
                    onChange={(e) => setTrainerIdInput(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleAssignTrainer}
                    className="px-3 py-1.5 rounded bg-indigo-600 text-white font-semibold"
                  >
                    Assign Trainer
                  </button>
                </div>
              )}
              <div>Assigned Trainers: {trainers.length}</div>
            </div>
          )}

          {detailTab === "materials" && (
            <div className="space-y-2">
              <form onSubmit={handleAddMaterial} className="flex flex-wrap gap-2">
                <input
                  type="text"
                  required
                  placeholder="Material Title"
                  value={materialForm.title}
                  onChange={(e) => setMaterialForm((m) => ({ ...m, title: e.target.value }))}
                  className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                />
                <input
                  type="url"
                  required
                  placeholder="Resource URL"
                  value={materialForm.file_url}
                  onChange={(e) => setMaterialForm((m) => ({ ...m, file_url: e.target.value }))}
                  className="flex-1 px-2.5 py-1.5 rounded border border-slate-200 bg-white"
                />
                <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-semibold">
                  Attach Material
                </button>
              </form>
              {materials.map((mat) => (
                <div key={mat._id} className="p-2 rounded bg-white border border-slate-200">
                  {mat.title} ({mat.material_type})
                </div>
              ))}
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
};

export default TrainingProgramManager;
