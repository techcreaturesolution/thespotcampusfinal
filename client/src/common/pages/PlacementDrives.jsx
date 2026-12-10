import React, { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FiBell,
  FiCalendar,
  FiCheckCircle,
  FiEdit2,
  FiExternalLink,
  FiMapPin,
  FiPlus,
  FiSend,
  FiUsers,
  FiVideo,
  FiX,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "../components/Loading";
import PageHeader from "../components/PageHeader";
import ApplyResumeModal from "../../student/components/ApplyResumeModal";
import {
  COMMON_TIMEZONES,
  PLACEMENT_DRIVE_MODE_OPTIONS,
  PLACEMENT_DRIVE_TYPE_OPTIONS,
  buildPlacementDrivePayload,
  canCreatePlacementDrive,
  filterJobsByCompany,
  getStudentDriveRegistrationAction,
  validatePlacementDriveForm,
} from "../../utils/placementDriveValidation";

const INITIAL_FORM = {
  name: "",
  drive_code: "",
  drive_type: "ON_CAMPUS",
  company_id: "",
  job_id: "",
  job_ids: [],
  start_date: "",
  end_date: "",
  registration_deadline: "",
  start_time: "09:30",
  end_time: "17:00",
  timezone: "Asia/Kolkata",
  mode: "PHYSICAL",
  venue: "",
  address: "",
  city: "",
  state: "",
  virtual_platform: "",
  meeting_link: "",
  assessment_link: "",
  joining_instructions: "",
  maximum_candidates: "",
  recruitment_stages_text: "",
  description: "",
};

const PlacementDrives = () => {
  const { role } = useOutletContext() || {};
  const canCreate = canCreatePlacementDrive(role);
  const isStudent = role === "Student";

  const [drives, setDrives] = useState([]);
  const [studentTab, setStudentTab] = useState("all");
  const [companies, setCompanies] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDrive, setEditingDrive] = useState(null);
  const [form, setForm] = useState(INITIAL_FORM);
  const [companyLinkableJobs, setCompanyLinkableJobs] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [virtualAccessByDrive, setVirtualAccessByDrive] = useState({});
  const [poolModalDrive, setPoolModalDrive] = useState(null);
  const [poolData, setPoolData] = useState({ candidates: [], total: 0, eligible_count: 0 });
  const [poolFilterEligible, setPoolFilterEligible] = useState("all");
  const [driveStages, setDriveStages] = useState([]);
  const [newStageName, setNewStageName] = useState("");
  const [newStageType, setNewStageType] = useState("CUSTOM");
  const [newStageRequiresAttendance, setNewStageRequiresAttendance] = useState(false);
  const [viewMode, setViewMode] = useState("list");
  const [calendarEvents, setCalendarEvents] = useState([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [applyDriveTarget, setApplyDriveTarget] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifPrefs, setNotifPrefs] = useState({
    in_app_enabled: true,
    email_enabled: true,
    reminders_enabled: true,
  });

  const fetchDrives = async (tab = studentTab) => {
    try {
      if (isStudent && tab === "my-registrations") {
        const { data } = await customFetch.get("/placement-drives/my-registrations");
        setDrives(data.registrations || []);
      } else if (isStudent && tab === "my-invitations") {
        const { data } = await customFetch.get("/placement-drives/my-invitations");
        setDrives(data.invitations || []);
      } else {
        const { data } = await customFetch.get("/placement-drives");
        setDrives(data.drives || []);
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to load placement drives");
    } finally {
      setLoading(false);
    }
  };

  const fetchReferenceOptions = async () => {
    try {
      const [compRes, jobRes] = await Promise.all([
        customFetch.get("/companies"),
        customFetch.get("/jobs/college"),
      ]);
      setCompanies(compRes.data?.companies || []);
      setJobs(jobRes.data?.jobs || []);
    } catch {
      // Reference loading failures are non-fatal for viewing list
    }
  };

  const fetchNotifications = async () => {
    try {
      const [listRes, prefRes] = await Promise.all([
        customFetch.get("/notifications"),
        customFetch.get("/notifications/preferences").catch(() => ({ data: {} })),
      ]);
      setNotifications(listRes.data?.notifications || []);
      setUnreadCount(listRes.data?.unread_count || 0);
      if (prefRes.data?.preferences) setNotifPrefs(prefRes.data.preferences);
    } catch {
      // Non-fatal
    }
  };

  const handleMarkNotificationRead = async (id) => {
    try {
      await customFetch.patch(`/notifications/${id}/read`);
      await fetchNotifications();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to mark notification read");
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await customFetch.post("/notifications/read-all");
      await fetchNotifications();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to mark all read");
    }
  };

  const handleToggleNotifPref = async (key) => {
    try {
      const nextVal = !notifPrefs[key];
      const { data } = await customFetch.patch("/notifications/preferences", { [key]: nextVal });
      setNotifPrefs(data.preferences || { ...notifPrefs, [key]: nextVal });
      toast.success("Notification preference updated");
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to update preference");
    }
  };

  useEffect(() => {
    fetchDrives();
    fetchNotifications();
    if (canCreate) {
      fetchReferenceOptions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canCreate]);

  const handleOpenCreate = () => {
    setEditingDrive(null);
    setCompanyLinkableJobs([]);
    setForm(INITIAL_FORM);
    setFieldErrors({});
    setModalOpen(true);
  };

  const handleOpenEdit = (drive) => {
    const companyId = typeof drive.company_id === "object" ? drive.company_id?._id || "" : drive.company_id || "";
    const primaryJobId = typeof drive.job_id === "object" ? drive.job_id?._id || "" : drive.job_id || "";
    const linkedJobIds = Array.isArray(drive.job_ids)
      ? drive.job_ids.map((j) => (typeof j === "object" ? j?._id : j)).filter(Boolean)
      : [];
    setEditingDrive(drive);
    setForm({
      ...INITIAL_FORM,
      name: drive.name || "",
      drive_code: drive.drive_code || "",
      drive_type: drive.drive_type || "ON_CAMPUS",
      company_id: companyId,
      job_id: primaryJobId,
      job_ids: linkedJobIds,
      start_date: String(drive.start_date || "").slice(0, 10),
      end_date: String(drive.end_date || "").slice(0, 10),
      registration_deadline: drive.registration_deadline
        ? String(drive.registration_deadline).slice(0, 10)
        : "",
      start_time: drive.start_time || "09:30",
      end_time: drive.end_time || "17:00",
      timezone: drive.timezone || "Asia/Kolkata",
      mode: drive.mode || "PHYSICAL",
      venue: drive.location?.venue || "",
      address: drive.location?.address || "",
      city: drive.location?.city || "",
      state: drive.location?.state || "",
      virtual_platform: drive.virtual_platform || "",
      meeting_link: drive.meeting_link || "",
      assessment_link: drive.assessment_link || "",
      joining_instructions: drive.joining_instructions || "",
      maximum_candidates: drive.maximum_candidates || "",
      recruitment_stages_text: Array.isArray(drive.recruitment_stages)
        ? drive.recruitment_stages.map((s) => s.name).filter(Boolean).join(", ")
        : "",
      description: drive.description || "",
    });
    setFieldErrors({});
    setModalOpen(true);
  };

  useEffect(() => {
    if (!modalOpen || !canCreate || !form.company_id) {
      setCompanyLinkableJobs([]);
      return;
    }
    let cancelled = false;
    customFetch
      .get(`/placement-drives/companies/${form.company_id}/jobs`)
      .then(({ data }) => {
        if (!cancelled) setCompanyLinkableJobs(data?.jobs || []);
      })
      .catch(() => {
        if (!cancelled) setCompanyLinkableJobs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [modalOpen, canCreate, form.company_id]);

  const handleChange = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "company_id" && value !== prev.company_id) {
        next.job_id = "";
        next.job_ids = [];
      }
      if (key === "drive_type" && value === "VIRTUAL" && prev.mode === "PHYSICAL") {
        next.mode = "VIRTUAL";
      }
      if (
        key === "drive_type" &&
        (value === "ON_CAMPUS" || value === "OFF_CAMPUS") &&
        prev.mode === "VIRTUAL"
      ) {
        next.mode = "PHYSICAL";
        next.meeting_link = "";
        next.assessment_link = "";
        next.virtual_platform = "";
      }
      return next;
    });
    if (fieldErrors[key]) {
      setFieldErrors((prev) => ({ ...prev, [key]: undefined }));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const validation = validatePlacementDriveForm(form);
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors);
      toast.error(validation.error || "Please fix the form errors");
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildPlacementDrivePayload(form);
      if (editingDrive?._id) {
        await customFetch.patch(`/placement-drives/${editingDrive._id}`, payload);
        toast.success("Placement drive updated");
      } else {
        await customFetch.post("/placement-drives", payload);
        toast.success("Placement drive created in DRAFT state");
      }
      setModalOpen(false);
      setEditingDrive(null);
      await fetchDrives();
    } catch (err) {
      toast.error(err?.response?.data?.error || err?.response?.data?.msg || "Failed to save placement drive");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublishDrive = async (driveId) => {
    try {
      await customFetch.post(`/placement-drives/${driveId}/publish`);
      toast.success("Placement drive published");
      await fetchDrives();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to publish drive");
    }
  };

  const handleStudentRegister = async (driveId) => {
    try {
      await customFetch.post(`/placement-drives/${driveId}/register`);
      toast.success("Successfully registered for placement drive");
      await fetchDrives();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to register for drive");
    }
  };

  const handleStudentWithdraw = async (driveId) => {
    try {
      await customFetch.post(`/placement-drives/${driveId}/withdraw`);
      toast.success("Registration withdrawn");
      await fetchDrives();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to withdraw registration");
    }
  };

  const handleDeclineInvitation = async (driveId) => {
    try {
      await customFetch.post(`/placement-drives/${driveId}/invitations/decline`);
      toast.success("Invitation declined");
      await fetchDrives();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to decline invitation");
    }
  };

  const handleGetVirtualAccess = async (driveId) => {
    try {
      const { data } = await customFetch.get(`/placement-drives/${driveId}/virtual-access`);
      setVirtualAccessByDrive((prev) => ({ ...prev, [driveId]: data.virtualAccess }));
    } catch (err) {
      toast.error(err?.response?.data?.error || "Unable to fetch virtual participation details");
    }
  };

  const handleJoinVirtualDrive = async (driveId) => {
    try {
      const { data } = await customFetch.post(`/placement-drives/${driveId}/virtual-join`);
      setVirtualAccessByDrive((prev) => ({ ...prev, [driveId]: data.participation }));
      toast.success("Virtual participation recorded");
      await fetchDrives();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to join virtual drive");
    }
  };

  const handleOpenCandidatePool = async (drive, eligibleFilter = "all") => {
    setPoolModalDrive(drive);
    setPoolFilterEligible(eligibleFilter);
    try {
      const params = eligibleFilter === "all" ? {} : { eligible: eligibleFilter };
      const [poolRes, stagesRes] = await Promise.all([
        customFetch.get(`/placement-drives/${drive._id}/candidates`, { params }),
        customFetch.get(`/placement-drives/${drive._id}/stages`).catch(() => ({ data: { stages: [] } })),
      ]);
      setPoolData(poolRes.data);
      setDriveStages(stagesRes.data?.stages || []);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to load candidate pool");
    }
  };

  const handleInviteEligible = async (driveId, studentIds) => {
    try {
      const { data } = await customFetch.post(`/placement-drives/${driveId}/invitations/bulk`, {
        studentIds,
      });
      toast.success(
        `Invited ${data.invited_count || 0} candidate(s)` +
          (data.ineligible_count ? ` (${data.ineligible_count} ineligible skipped)` : ""),
      );
      if (poolModalDrive) await handleOpenCandidatePool(poolModalDrive, poolFilterEligible);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to invite candidates");
    }
  };

  const handleResendInvitation = async (driveId, studentId) => {
    try {
      await customFetch.post(`/placement-drives/${driveId}/invitations/${studentId}/resend`);
      toast.success("Invitation resent");
      if (poolModalDrive) await handleOpenCandidatePool(poolModalDrive, poolFilterEligible);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to resend invitation");
    }
  };

  const handleRevokeInvitation = async (driveId, studentId) => {
    try {
      await customFetch.post(`/placement-drives/${driveId}/invitations/${studentId}/revoke`);
      toast.success("Invitation revoked");
      if (poolModalDrive) await handleOpenCandidatePool(poolModalDrive, poolFilterEligible);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to revoke invitation");
    }
  };

  const handleUpdateCandidateOutcome = async (driveId, studentId, outcome) => {
    try {
      await customFetch.patch(`/placement-drives/${driveId}/candidates/${studentId}/stage`, {
        outcome,
      });
      toast.success("Candidate outcome updated");
      if (poolModalDrive) await handleOpenCandidatePool(poolModalDrive, poolFilterEligible);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to update candidate");
    }
  };

  const handleAdvanceCandidateStage = async (driveId, studentId, stage) => {
    try {
      await customFetch.patch(`/placement-drives/${driveId}/candidates/${studentId}/stage`, {
        stage,
      });
      toast.success(`Candidate moved to ${stage}`);
      if (poolModalDrive) await handleOpenCandidatePool(poolModalDrive, poolFilterEligible);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to update candidate stage");
    }
  };

  const handleAddStage = async (driveId) => {
    if (!newStageName.trim()) {
      toast.error("Stage name is required");
      return;
    }
    try {
      const { data } = await customFetch.post(`/placement-drives/${driveId}/stages`, {
        name: newStageName.trim(),
        type: newStageType,
        requires_attendance: newStageRequiresAttendance,
      });
      setDriveStages(data.stages || []);
      setNewStageName("");
      setNewStageRequiresAttendance(false);
      toast.success("Recruitment stage added");
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to add stage");
    }
  };

  const handleToggleStageActive = async (driveId, stage) => {
    try {
      const { data } = await customFetch.patch(
        `/placement-drives/${driveId}/stages/${stage.stage_id}`,
        { active: stage.active === false },
      );
      setDriveStages(data.stages || []);
      toast.success("Stage status updated");
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to update stage");
    }
  };

  const handleMoveStage = async (driveId, index, direction) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= driveStages.length) return;
    const copy = [...driveStages];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIdx, 0, moved);
    try {
      const { data } = await customFetch.patch(`/placement-drives/${driveId}/stages/reorder`, {
        stageIds: copy.map((s) => s.stage_id),
      });
      setDriveStages(data.stages || []);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to reorder stages");
    }
  };

  const handleDeleteStage = async (driveId, stageId) => {
    try {
      const { data } = await customFetch.delete(`/placement-drives/${driveId}/stages/${stageId}`);
      setDriveStages(data.stages || []);
      toast.success(
        data.action === "DEACTIVATED" ? "Stage deactivated (referenced by history)" : "Stage removed",
      );
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to remove stage");
    }
  };

  const handleMarkAttendance = async (driveId, studentId, attendance_status) => {
    try {
      await customFetch.post(`/placement-drives/${driveId}/attendance`, {
        studentId,
        attendance_status,
      });
      toast.success(`Marked ${attendance_status}`);
      if (poolModalDrive) await handleOpenCandidatePool(poolModalDrive, poolFilterEligible);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to mark attendance");
    }
  };

  const handleCorrectAttendance = async (driveId, studentId, attendance_status) => {
    try {
      await customFetch.patch(`/placement-drives/${driveId}/attendance/${studentId}`, {
        attendance_status,
        reason: "Corrected via placement drive console",
      });
      toast.success(`Attendance updated to ${attendance_status}`);
      if (poolModalDrive) await handleOpenCandidatePool(poolModalDrive, poolFilterEligible);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to correct attendance");
    }
  };

  const handleBulkMarkPresent = async (driveId) => {
    const entries = (poolData.candidates || [])
      .filter(
        (c) =>
          ["REGISTERED", "JOINED", "PARTICIPATED", "COMPLETED", "SHORTLISTED", "SELECTED"].includes(
            c.registration_status,
          ) && !c.attendance_status,
      )
      .map((c) => ({ studentId: c.student_id, attendance_status: "PRESENT" }));
    if (entries.length === 0) {
      toast.info("No unmarked registered candidates in current view");
      return;
    }
    try {
      const { data } = await customFetch.post(`/placement-drives/${driveId}/attendance/bulk`, {
        entries,
      });
      toast.success(`Marked ${data.marked_count || 0} candidate(s) PRESENT`);
      if (poolModalDrive) await handleOpenCandidatePool(poolModalDrive, poolFilterEligible);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to mark bulk attendance");
    }
  };

  const fetchCalendarFeed = async () => {
    try {
      const { data } = await customFetch.get("/placement-drives/calendar/feed");
      setCalendarEvents(data.events || []);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to load drive calendar");
    }
  };

  const handleSyncDriveCalendar = async (driveId) => {
    try {
      await customFetch.post(`/placement-drives/${driveId}/calendar`);
      toast.success("Drive synchronized with calendar");
      if (viewMode === "calendar") await fetchCalendarFeed();
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to sync drive calendar");
    }
  };

  const handleDownloadIcs = async (driveId = null) => {
    try {
      const url = driveId
        ? `/placement-drives/${driveId}/calendar/export`
        : "/placement-drives/calendar/export";
      const { data } = await customFetch.get(url, { responseType: "blob" });
      const blobUrl = window.URL.createObjectURL(new Blob([data], { type: "text/calendar" }));
      const link = document.createElement("a");
      link.href = blobUrl;
      link.setAttribute("download", driveId ? `drive-${driveId}.ics` : "placement-drives.ics");
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(blobUrl);
    } catch (err) {
      toast.error(err?.response?.data?.error || "Failed to export .ICS calendar");
    }
  };

  const companyJobs =
    form.company_id && companyLinkableJobs.length > 0
      ? companyLinkableJobs
      : filterJobsByCompany(jobs, form.company_id);

  const isEditingLinkLocked = Boolean(
    editingDrive &&
      (["PUBLISHED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "ARCHIVED"].includes(
        editingDrive.status,
      ) ||
        (editingDrive.registration_count || 0) > 0),
  );

  const handleToggleExtraJob = (jobId) => {
    setForm((prev) => {
      const current = Array.isArray(prev.job_ids) ? prev.job_ids : [];
      const exists = current.includes(jobId);
      const nextIds = exists ? current.filter((id) => id !== jobId) : [...current, jobId];
      return {
        ...prev,
        job_ids: nextIds,
        job_id: prev.job_id || nextIds[0] || "",
      };
    });
  };

  if (loading) return <Loading />;

  return (
    <div className="max-w-7xl mx-auto px-1 sm:px-4 py-3">
      <PageHeader
        icon={FiCalendar}
        title="Placement Drives"
        subtitle={isStudent ? "View published drives, register, and access virtual links" : "Create and manage campus recruitment drives"}
        badge={`${drives.length} drives`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = !notifOpen;
                setNotifOpen(next);
                if (next) fetchNotifications();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
            >
              <FiBell className="w-3.5 h-3.5" />
              Notifications {unreadCount > 0 ? `(${unreadCount})` : ""}
            </button>
            <button
              type="button"
              onClick={() => {
                const next = viewMode === "calendar" ? "list" : "calendar";
                setViewMode(next);
                if (next === "calendar") fetchCalendarFeed();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
            >
              <FiCalendar className="w-3.5 h-3.5" />
              {viewMode === "calendar" ? "List View" : "Calendar View"}
            </button>
            <button
              type="button"
              onClick={() => handleDownloadIcs()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
            >
              Export .ICS
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3730a3] text-white text-xs font-extrabold hover:bg-[#312e81] transition shadow-xs"
              >
                <FiPlus className="w-4 h-4" /> Create Placement Drive
              </button>
            )}
          </div>
        }
      />

      {notifOpen && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs mb-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <h2 className="text-sm font-extrabold text-slate-800">
              Drive Notifications ({unreadCount} unread)
            </h2>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs.in_app_enabled !== false}
                  onChange={() => handleToggleNotifPref("in_app_enabled")}
                />
                In-App
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs.email_enabled !== false}
                  onChange={() => handleToggleNotifPref("email_enabled")}
                />
                Email
              </label>
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notifPrefs.reminders_enabled !== false}
                  onChange={() => handleToggleNotifPref("reminders_enabled")}
                />
                Reminders
              </label>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllNotificationsRead}
                  className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold hover:bg-indigo-100"
                >
                  Mark all read
                </button>
              )}
            </div>
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500 py-3 text-center">No drive notifications yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {notifications.map((n) => (
                <div
                  key={n._id}
                  className={`p-2.5 rounded-xl border flex items-start justify-between gap-2 ${
                    n.is_read ? "bg-slate-50 border-slate-100" : "bg-indigo-50/50 border-indigo-100"
                  }`}
                >
                  <div>
                    <p className="text-xs font-extrabold text-slate-800">{n.title}</p>
                    <p className="text-[11px] text-slate-600">{n.message}</p>
                  </div>
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => handleMarkNotificationRead(n._id)}
                      className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-700 hover:bg-slate-100 shrink-0"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {viewMode === "calendar" ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs space-y-3 mb-6">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <h2 className="text-sm font-extrabold text-slate-800">
              Drive Schedule & Calendar Events ({calendarEvents.length})
            </h2>
          </div>
          {calendarEvents.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              No scheduled calendar events found.
            </p>
          ) : (
            <div className="space-y-2">
              {calendarEvents.map((ev) => (
                <div
                  key={ev.event_id}
                  className="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-xs font-extrabold text-slate-800">{ev.title}</p>
                    <p className="text-[11px] font-semibold text-slate-500">
                      {ev.company_name ? `${ev.company_name} • ` : ""}
                      {ev.event_type} • {String(ev.start_at || "").slice(0, 16).replace("T", " ")} (
                      {ev.timezone})
                      {ev.location_text ? ` • ${ev.location_text}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        ev.status === "CANCELLED"
                          ? "bg-rose-50 text-rose-700"
                          : "bg-indigo-50 text-indigo-700"
                      }`}
                    >
                      {ev.status}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDownloadIcs(ev.drive_id)}
                      className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200"
                    >
                      .ICS
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {isStudent && (
        <div className="flex items-center gap-2 mb-4">
          <button
            type="button"
            onClick={() => {
              setStudentTab("all");
              fetchDrives("all");
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
              studentTab === "all"
                ? "bg-[#3730a3] text-white border-[#3730a3]"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            Available Drives
          </button>
          <button
            type="button"
            onClick={() => {
              setStudentTab("my-registrations");
              fetchDrives("my-registrations");
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
              studentTab === "my-registrations"
                ? "bg-[#3730a3] text-white border-[#3730a3]"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            My Registrations
          </button>
          <button
            type="button"
            onClick={() => {
              setStudentTab("my-invitations");
              fetchDrives("my-invitations");
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
              studentTab === "my-invitations"
                ? "bg-[#3730a3] text-white border-[#3730a3]"
                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
            }`}
          >
            My Invitations
          </button>
        </div>
      )}

      {drives.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
          <p className="text-sm font-bold text-slate-600">No placement drives available yet.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {drives.map((drive) => {
            const access = virtualAccessByDrive[drive._id];
            const isVirtualMode = drive.mode === "VIRTUAL" || drive.mode === "HYBRID" || drive.drive_type === "VIRTUAL";
            return (
              <div
                key={drive._id}
                className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-800">{drive.name}</h3>
                      <p className="text-xs font-semibold text-slate-500 mt-0.5">
                        {drive.company_id?.display_name || drive.company_id?.company_name || "Company"}
                        {drive.company_id?.industry ? ` (${drive.company_id.industry})` : ""}
                        {drive.job_id?.job_title ? ` • ${drive.job_id.job_title}` : ""}
                        {drive.job_id?.job_type ? ` [${drive.job_id.job_type}]` : ""}
                        {drive.drive_code ? ` • ${drive.drive_code}` : ""}
                      </p>
                      {Array.isArray(drive.job_ids) && drive.job_ids.length > 1 && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {drive.job_ids.map((j, idx) => (
                            <span
                              key={j?._id || idx}
                              className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700"
                            >
                              {j?.job_title || "Linked Job"}
                              {j?.job_type ? ` (${j.job_type})` : ""}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-100">
                        {drive.drive_type === "VIRTUAL"
                          ? "Virtual Drive"
                          : drive.drive_type === "POOL"
                            ? "Pool Drive"
                            : drive.drive_type}
                      </span>
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-50 text-amber-700 border border-amber-100">
                        {drive.status}
                      </span>
                    </div>
                  </div>
                  {drive.description && (
                    <p className="text-xs text-slate-600 mt-2 line-clamp-2">{drive.description}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-500 pt-2 border-t border-slate-100">
                  <span className="inline-flex items-center gap-1">
                    <FiCalendar className="w-3.5 h-3.5" />
                    {String(drive.start_date || "").slice(0, 10)} ({drive.start_time}–{drive.end_time})
                  </span>
                  {drive.mode === "VIRTUAL" ? (
                    <span className="inline-flex items-center gap-1 text-indigo-600">
                      <FiVideo className="w-3.5 h-3.5" />
                      {drive.virtual_platform || "Online / Virtual"}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <FiMapPin className="w-3.5 h-3.5" /> {drive.location?.venue || drive.mode}
                    </span>
                  )}
                  {drive.maximum_candidates && (
                    <span className="inline-flex items-center gap-1">
                      <FiUsers className="w-3.5 h-3.5" /> Max {drive.maximum_candidates}
                    </span>
                  )}
                </div>

                {canCreate && (
                  <div className="pt-2 flex flex-wrap justify-end gap-2">
                    {["DRAFT", "SCHEDULED"].includes(drive.status) && (
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(drive)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
                      >
                        <FiEdit2 className="w-3.5 h-3.5" /> Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSyncDriveCalendar(drive._id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
                    >
                      <FiCalendar className="w-3.5 h-3.5" /> Sync Calendar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenCandidatePool(drive)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition"
                    >
                      <FiUsers className="w-3.5 h-3.5" /> Candidate Pool
                    </button>
                    {drive.status === "DRAFT" && (
                      <button
                        type="button"
                        onClick={() => handlePublishDrive(drive._id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition"
                      >
                        <FiSend className="w-3.5 h-3.5" /> Publish Drive
                      </button>
                    )}
                  </div>
                )}

                {isStudent && (() => {
                  const regAction = getStudentDriveRegistrationAction(drive);
                  return (
                    <div className="pt-2 flex flex-wrap items-center gap-2">
                      {regAction.canRegister ? (
                        <button
                          type="button"
                          onClick={() => handleStudentRegister(drive._id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#3730a3] text-white text-xs font-bold hover:bg-[#312e81] transition"
                        >
                          <FiCheckCircle className="w-3.5 h-3.5" /> {regAction.label}
                        </button>
                      ) : (
                        <span
                          className={`px-2.5 py-1 rounded-lg border text-xs font-bold ${
                            regAction.tone === "success"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : regAction.tone === "danger"
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-slate-100 text-slate-600 border-slate-200"
                          }`}
                        >
                          {regAction.label}
                        </span>
                      )}

                      {regAction.canWithdraw && (
                        <button
                          type="button"
                          onClick={() => handleStudentWithdraw(drive._id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100 transition"
                        >
                          Withdraw
                        </button>
                      )}

                      {drive.my_registration?.status === "INVITED" &&
                        drive.my_registration?.invitation_status !== "DECLINED" &&
                        drive.my_registration?.invitation_status !== "REVOKED" && (
                          <button
                            type="button"
                            onClick={() => handleDeclineInvitation(drive._id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold hover:bg-slate-200 transition"
                          >
                            Decline Invite
                          </button>
                        )}

                      {drive.my_registration?.current_stage && (
                        <span className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                          Stage: {drive.my_registration.current_stage}
                        </span>
                      )}

                      {["REGISTERED", "JOINED", "PARTICIPATED", "COMPLETED", "SHORTLISTED"].includes(
                        drive.my_registration?.status,
                      ) &&
                        (drive.job_id?._id || drive.job_id) &&
                        (drive.has_applied ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                            Already Applied
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setApplyDriveTarget({
                                driveId: drive._id,
                                job:
                                  typeof drive.job_id === "object"
                                    ? drive.job_id
                                    : { _id: drive.job_id, job_title: drive.name },
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition"
                          >
                            Apply to Job
                          </button>
                        ))}

                      {drive.my_registration?.attendance_status && (
                        <span className="px-2 py-1 rounded-lg bg-teal-50 text-teal-700 border border-teal-200 text-[11px] font-bold">
                          Attendance: {drive.my_registration.attendance_status}
                        </span>
                      )}

                      {Array.isArray(drive.my_registration?.stage_history) &&
                        drive.my_registration.stage_history.length > 0 && (
                          <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 text-[11px] font-semibold">
                            Steps: {drive.my_registration.stage_history.map((h) => h.stage_name).filter(Boolean).join(" → ")}
                          </span>
                        )}

                      {isVirtualMode && drive.has_virtual_access && !access && (
                      <button
                        type="button"
                        onClick={() => handleGetVirtualAccess(drive._id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold hover:bg-indigo-100 transition"
                      >
                        <FiVideo className="w-3.5 h-3.5" /> View Virtual Access
                      </button>
                    )}

                    {access && (
                      <div className="w-full mt-2 p-3 rounded-xl bg-indigo-50/70 border border-indigo-100 text-xs space-y-1.5">
                        {access.virtual_platform && (
                          <p className="font-bold text-slate-700">Platform: {access.virtual_platform}</p>
                        )}
                        {access.joining_instructions && (
                          <p className="text-slate-600">{access.joining_instructions}</p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {access.meeting_link && (
                            <a
                              href={access.meeting_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => handleJoinVirtualDrive(drive._id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-bold hover:bg-indigo-700"
                            >
                              <FiExternalLink className="w-3 h-3" /> Join Meeting
                            </a>
                          )}
                          {access.assessment_link && (
                            <a
                              href={access.assessment_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white text-indigo-700 border border-indigo-200 font-bold hover:bg-indigo-50"
                            >
                              <FiExternalLink className="w-3 h-3" /> Assessment Link
                            </a>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                  );
                })()}
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <h2 className="text-base font-extrabold text-slate-800">
                {editingDrive ? "Edit Placement Drive" : "Create Placement Drive"}
              </h2>
              <button
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingDrive(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Drive Name *</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => handleChange("name", e.target.value)}
                    placeholder="e.g. TCS Virtual Campus Drive 2026"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                  {fieldErrors.name && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.name}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Drive Code (Optional)</label>
                  <input
                    type="text"
                    value={form.drive_code}
                    onChange={(e) => handleChange("drive_code", e.target.value)}
                    placeholder="e.g. TCS-VIRT-01"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold uppercase"
                  />
                  {fieldErrors.drive_code && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.drive_code}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Drive Type *</label>
                  <select
                    value={form.drive_type}
                    onChange={(e) => handleChange("drive_type", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    {PLACEMENT_DRIVE_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  {fieldErrors.drive_type && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.drive_type}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Mode *</label>
                  <select
                    value={form.mode}
                    onChange={(e) => handleChange("mode", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    {PLACEMENT_DRIVE_MODE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                  {fieldErrors.mode && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.mode}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Company *</label>
                  <select
                    value={form.company_id}
                    disabled={isEditingLinkLocked}
                    onChange={(e) => handleChange("company_id", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold disabled:bg-slate-100"
                  >
                    <option value="">Select company...</option>
                    {companies.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.display_name || c.company_name}
                        {c.industry ? ` (${c.industry})` : ""}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.company_id && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.company_id}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Primary Job / Internship
                  </label>
                  <select
                    value={form.job_id}
                    disabled={isEditingLinkLocked || !form.company_id}
                    onChange={(e) => handleChange("job_id", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold disabled:bg-slate-100"
                  >
                    <option value="">
                      {form.company_id ? "Select job / internship (optional)..." : "Select a company first..."}
                    </option>
                    {companyJobs.map((j) => (
                      <option key={j._id} value={j._id}>
                        {j.job_title}
                        {j.job_type ? ` (${j.job_type})` : ""}
                        {j.lifecycle_status ? ` — ${j.lifecycle_status}` : ""}
                      </option>
                    ))}
                  </select>
                </div>

                {form.company_id && companyJobs.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Additional Linked Jobs / Internships (for Pool / Multi-Role Drives)
                    </label>
                    <div className="flex flex-wrap gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50 max-h-28 overflow-y-auto">
                      {companyJobs.map((j) => {
                        const checked =
                          form.job_id === j._id ||
                          (Array.isArray(form.job_ids) && form.job_ids.includes(j._id));
                        return (
                          <label
                            key={j._id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              disabled={isEditingLinkLocked}
                              checked={checked}
                              onChange={() => handleToggleExtraJob(j._id)}
                              className="rounded border-slate-300"
                            />
                            <span>{j.job_title}</span>
                            {j.job_type && (
                              <span className="text-[10px] text-indigo-600 font-bold">
                                [{j.job_type}]
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Start Date *</label>
                  <input
                    type="date"
                    value={form.start_date}
                    onChange={(e) => handleChange("start_date", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                  {fieldErrors.start_date && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.start_date}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">End Date *</label>
                  <input
                    type="date"
                    value={form.end_date}
                    onChange={(e) => handleChange("end_date", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                  {fieldErrors.end_date && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.end_date}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Start Time *</label>
                  <input
                    type="time"
                    value={form.start_time}
                    onChange={(e) => handleChange("start_time", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                  {fieldErrors.start_time && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.start_time}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">End Time *</label>
                  <input
                    type="time"
                    value={form.end_time}
                    onChange={(e) => handleChange("end_time", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                  {fieldErrors.end_time && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.end_time}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Timezone *</label>
                  <select
                    value={form.timezone}
                    onChange={(e) => handleChange("timezone", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>{tz}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Registration Deadline (Optional)</label>
                  <input
                    type="date"
                    value={form.registration_deadline}
                    onChange={(e) => handleChange("registration_deadline", e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                  {fieldErrors.registration_deadline && (
                    <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.registration_deadline}</p>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Max Candidates (Optional)</label>
                  <input
                    type="number"
                    min="1"
                    max="50000"
                    value={form.maximum_candidates}
                    onChange={(e) => handleChange("maximum_candidates", e.target.value)}
                    placeholder="e.g. 250"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                  {fieldErrors.maximum_candidates && (
                    <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.maximum_candidates}</p>
                  )}
                </div>
              </div>

              {(form.mode === "PHYSICAL" || form.mode === "HYBRID") && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Venue *</label>
                    <input
                      type="text"
                      value={form.venue}
                      onChange={(e) => handleChange("venue", e.target.value)}
                      placeholder="e.g. Main Auditorium"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                    />
                    {fieldErrors.venue && <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.venue}</p>}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Address</label>
                    <input
                      type="text"
                      value={form.address}
                      onChange={(e) => handleChange("address", e.target.value)}
                      placeholder="Campus block / street address"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                    />
                  </div>
                </div>
              )}

              {(form.mode === "VIRTUAL" || form.mode === "HYBRID") && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Virtual Platform</label>
                      <input
                        type="text"
                        value={form.virtual_platform}
                        onChange={(e) => handleChange("virtual_platform", e.target.value)}
                        placeholder="e.g. Google Meet, Zoom, MS Teams"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Meeting Link *</label>
                      <input
                        type="url"
                        value={form.meeting_link}
                        onChange={(e) => handleChange("meeting_link", e.target.value)}
                        placeholder="https://meet.google.com/..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                      />
                      {fieldErrors.meeting_link && (
                        <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.meeting_link}</p>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Assessment Link (Optional)</label>
                    <input
                      type="url"
                      value={form.assessment_link}
                      onChange={(e) => handleChange("assessment_link", e.target.value)}
                      placeholder="https://assessment.platform.com/..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                    />
                    {fieldErrors.assessment_link && (
                      <p className="text-[11px] text-rose-600 mt-1">{fieldErrors.assessment_link}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Remote Joining Instructions</label>
                    <textarea
                      rows={2}
                      value={form.joining_instructions}
                      onChange={(e) => handleChange("joining_instructions", e.target.value)}
                      placeholder="Instructions for joining the online session..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Recruitment Stages (Optional, comma-separated)
                </label>
                <input
                  type="text"
                  value={form.recruitment_stages_text}
                  onChange={(e) => handleChange("recruitment_stages_text", e.target.value)}
                  placeholder="e.g. Online Assessment, Technical Round, HR Round"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => handleChange("description", e.target.value)}
                  placeholder="Drive overview, instructions, or schedule notes..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-extrabold hover:bg-[#312e81] disabled:opacity-60"
                >
                  {submitting ? "Creating..." : "Create Drive"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {poolModalDrive && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-4xl p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
              <div>
                <h2 className="text-base font-extrabold text-slate-800">
                  Candidate Pool — {poolModalDrive.name}
                </h2>
                <p className="text-xs text-slate-500">
                  Eligible: {poolData.eligible_count || 0} / Total: {poolData.total || 0}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPoolModalDrive(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <div className="mb-4 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-700">
                  Configured Recruitment Stages ({driveStages.length})
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={newStageName}
                    onChange={(e) => setNewStageName(e.target.value)}
                    placeholder="New stage name..."
                    className="px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
                  />
                  <select
                    value={newStageType}
                    onChange={(e) => setNewStageType(e.target.value)}
                    className="px-2 py-1 rounded-lg border border-slate-200 text-xs font-semibold bg-white"
                  >
                    <option value="CUSTOM">Custom</option>
                    <option value="SCREENING">Screening</option>
                    <option value="ASSESSMENT">Assessment</option>
                    <option value="TECHNICAL_INTERVIEW">Technical Interview</option>
                    <option value="HR_INTERVIEW">HR Interview</option>
                    <option value="FINAL_SELECTION">Final Selection</option>
                  </select>
                  <label className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600">
                    <input
                      type="checkbox"
                      checked={newStageRequiresAttendance}
                      onChange={(e) => setNewStageRequiresAttendance(e.target.checked)}
                    />
                    Req. Attendance
                  </label>
                  <button
                    type="button"
                    onClick={() => handleAddStage(poolModalDrive._id)}
                    className="px-2.5 py-1 rounded-lg bg-[#3730a3] text-white text-xs font-bold hover:bg-[#312e81]"
                  >
                    Add Stage
                  </button>
                </div>
              </div>
              {driveStages.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {driveStages.map((s, idx) => (
                    <div
                      key={s.stage_id || s.name}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold ${
                        s.active === false
                          ? "bg-slate-100 text-slate-400 border-slate-200"
                          : "bg-white text-slate-700 border-slate-200"
                      }`}
                    >
                      <span>
                        {idx + 1}. {s.name}
                      </span>
                      {s.stage_id && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleMoveStage(poolModalDrive._id, idx, -1)}
                            disabled={idx === 0}
                            className="px-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveStage(poolModalDrive._id, idx, 1)}
                            disabled={idx === driveStages.length - 1}
                            className="px-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleStageActive(poolModalDrive._id, s)}
                            className="px-1 text-indigo-600 hover:underline"
                          >
                            {s.active === false ? "Enable" : "Pause"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStage(poolModalDrive._id, s.stage_id)}
                            className="px-1 text-rose-600 hover:underline"
                          >
                            ×
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                {["all", "true", "false"].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleOpenCandidatePool(poolModalDrive, val)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                      poolFilterEligible === val
                        ? "bg-[#3730a3] text-white border-[#3730a3]"
                        : "bg-white text-slate-600 border-slate-200"
                    }`}
                  >
                    {val === "all" ? "All" : val === "true" ? "Eligible" : "Ineligible"}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleBulkMarkPresent(poolModalDrive._id)}
                  className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-bold hover:bg-teal-700"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const eligibleIds = (poolData.candidates || [])
                      .filter((c) => c.eligible && c.registration_status === "NOT_REGISTERED")
                      .map((c) => c.student_id);
                    if (eligibleIds.length > 0) {
                      handleInviteEligible(poolModalDrive._id, eligibleIds);
                    } else {
                      toast.info("No uninvited eligible candidates in current view");
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700"
                >
                  Invite All Eligible
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Candidate</th>
                    <th className="py-2 pr-3">Eligibility</th>
                    <th className="py-2 pr-3">Invitation</th>
                    <th className="py-2 pr-3">Registration</th>
                    <th className="py-2 pr-3">Attendance</th>
                    <th className="py-2 pr-3">Stage</th>
                    <th className="py-2">Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {(poolData.candidates || []).map((c) => (
                    <tr key={c.student_id} className="border-b border-slate-100">
                      <td className="py-2 pr-3 font-semibold text-slate-700">
                        {c.student_id}
                        {c.department ? ` (${c.department})` : ""}
                      </td>
                      <td className="py-2 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            c.eligible
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-rose-50 text-rose-700"
                          }`}
                        >
                          {c.eligible ? "ELIGIBLE" : "INELIGIBLE"}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold">{c.invitation_status || "—"}</span>
                          {c.eligible && c.registration_status === "NOT_REGISTERED" && (
                            <button
                              type="button"
                              onClick={() => handleInviteEligible(poolModalDrive._id, [c.student_id])}
                              className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold hover:bg-indigo-100"
                            >
                              Invite
                            </button>
                          )}
                          {c.registration_status === "INVITED" && c.invitation_status !== "REVOKED" && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleResendInvitation(poolModalDrive._id, c.student_id)}
                                className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-bold hover:bg-slate-200"
                              >
                                Resend
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRevokeInvitation(poolModalDrive._id, c.student_id)}
                                className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-bold hover:bg-rose-100"
                              >
                                Revoke
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-2 pr-3 font-semibold">{c.registration_status}</td>
                      <td className="py-2 pr-3">
                        {["REGISTERED", "JOINED", "PARTICIPATED", "COMPLETED", "SHORTLISTED", "SELECTED"].includes(
                          c.registration_status,
                        ) ? (
                          c.attendance_status ? (
                            <select
                              value={c.attendance_status}
                              onChange={(e) =>
                                handleCorrectAttendance(
                                  poolModalDrive._id,
                                  c.student_id,
                                  e.target.value,
                                )
                              }
                              className="px-2 py-1 rounded border border-slate-200 text-[11px] font-bold"
                            >
                              <option value="PRESENT">PRESENT</option>
                              <option value="ABSENT">ABSENT</option>
                              <option value="LATE">LATE</option>
                              <option value="EXCUSED">EXCUSED</option>
                              <option value="PARTICIPATED">PARTICIPATED</option>
                            </select>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  handleMarkAttendance(poolModalDrive._id, c.student_id, "PRESENT")
                                }
                                className="px-2 py-0.5 rounded bg-teal-50 text-teal-700 text-[10px] font-bold hover:bg-teal-100"
                              >
                                Present
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  handleMarkAttendance(poolModalDrive._id, c.student_id, "ABSENT")
                                }
                                className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-bold hover:bg-rose-100"
                              >
                                Absent
                              </button>
                            </div>
                          )
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        {c.registration_status !== "NOT_REGISTERED" &&
                        driveStages.some((s) => s.active !== false) ? (
                          <select
                            value={c.current_stage || ""}
                            onChange={(e) => {
                              if (e.target.value) {
                                handleAdvanceCandidateStage(
                                  poolModalDrive._id,
                                  c.student_id,
                                  e.target.value,
                                );
                              }
                            }}
                            className="px-2 py-1 rounded border border-slate-200 text-[11px] font-semibold"
                          >
                            <option value="">Select stage...</option>
                            {driveStages
                              .filter((s) => s.active !== false)
                              .map((s) => (
                                <option key={s.stage_id || s.name} value={s.name}>
                                  {s.name}
                                </option>
                              ))}
                          </select>
                        ) : (
                          c.current_stage || "—"
                        )}
                      </td>
                      <td className="py-2">
                        {c.registration_status !== "NOT_REGISTERED" ? (
                          <select
                            value={c.outcome || "PENDING"}
                            onChange={(e) =>
                              handleUpdateCandidateOutcome(
                                poolModalDrive._id,
                                c.student_id,
                                e.target.value,
                              )
                            }
                            className="px-2 py-1 rounded border border-slate-200 text-xs font-semibold"
                          >
                            <option value="PENDING">PENDING</option>
                            <option value="SELECTED">SELECTED</option>
                            <option value="REJECTED">REJECTED</option>
                            <option value="WITHDRAWN">WITHDRAWN</option>
                          </select>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <ApplyResumeModal
        isOpen={Boolean(applyDriveTarget)}
        onClose={() => setApplyDriveTarget(null)}
        job={applyDriveTarget?.job}
        placementDriveId={applyDriveTarget?.driveId || null}
        onSuccess={fetchDrives}
      />
    </div>
  );
};

export default PlacementDrives;
