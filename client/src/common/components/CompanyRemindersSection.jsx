import React, { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";
import {
  FiAlertTriangle,
  FiBell,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiPlus,
  FiRefreshCw,
  FiSearch,
  FiUserCheck,
  FiX,
  FiXCircle,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import Loading from "./Loading";
import {
  COMMON_TIMEZONES,
  REMINDER_CHANNELS,
  REMINDER_NOTIFICATION_OFFSETS,
  REMINDER_STATUS_TABS,
  REMINDER_TARGET_TYPE_OPTIONS,
  formatDueDateInTimezone,
  getBrowserTimeZone,
  isReminderOverdue,
  utcIsoToZonedInputs,
  validateReminderForm,
  zonedDateTimeToUtcIso,
} from "../../utils/companyReminderValidation";

const DELIVERY_BADGE_MAP = {
  SCHEDULED: "bg-indigo-50 text-[#3730a3] border-indigo-200",
  PROCESSING: "bg-amber-50 text-amber-700 border-amber-200",
  SENT: "bg-emerald-50 text-emerald-700 border-emerald-200",
  DELIVERED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  FAILED: "bg-rose-50 text-rose-700 border-rose-200",
  CANCELLED: "bg-slate-100 text-slate-600 border-slate-200",
};

const STATUS_BADGE_MAP = {
  PENDING: "bg-amber-50 text-amber-800 border-amber-200",
  COMPLETED: "bg-emerald-50 text-emerald-800 border-emerald-200",
  CANCELLED: "bg-slate-100 text-slate-600 border-slate-200",
};

const CompanyRemindersSection = ({
  companyId = "",
  companyName = "",
  canManage = true,
  canReassign = false,
  mode = "company",
}) => {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [activeTab, setActiveTab] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 15, total_pages: 1 });
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const [contacts, setContacts] = useState([]);
  const [recruiters, setRecruiters] = useState([]);

  const defaultTz = useMemo(() => getBrowserTimeZone(), []);
  const timezoneChoices = useMemo(
    () => (COMMON_TIMEZONES.includes(defaultTz) ? COMMON_TIMEZONES : [defaultTz, ...COMMON_TIMEZONES]),
    [defaultTz],
  );

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [reassignTarget, setReassignTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const [createForm, setCreateForm] = useState({
    title: "",
    description: "",
    target_entity_type: "COMPANY",
    target_entity_id: companyId || "",
    assigned_to_id: "",
    dueDate: "",
    dueTime: "10:00",
    timezone: defaultTz,
    notify_before_minutes: 30,
    notification_channels: "BOTH",
    mute_notifications: false,
  });
  const [formErrors, setFormErrors] = useState({});

  const [rescheduleForm, setRescheduleForm] = useState({
    dueDate: "",
    dueTime: "10:00",
    timezone: defaultTz,
    reason: "",
    notify_before_minutes: 30,
  });

  const [reassignAssigneeId, setReassignAssigneeId] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  const fetchReminders = useCallback(async () => {
    if (mode === "company" && !companyId) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg("");
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "15",
      });
      if (activeTab) params.set("status", activeTab);
      if (search.trim()) params.set("search", search.trim());

      const endpoint =
        mode === "my"
          ? `/reminders/my?${params.toString()}`
          : `/companies/${companyId}/reminders?${params.toString()}`;
      const res = await customFetch.get(endpoint);
      setItems(Array.isArray(res.data?.items) ? res.data.items : []);
      if (res.data?.pagination) setPagination(res.data.pagination);
    } catch (err) {
      setErrorMsg(err?.response?.data?.msg || "Failed to load follow-up reminders.");
    } finally {
      setLoading(false);
    }
  }, [activeTab, companyId, mode, page, search]);

  const fetchCompanyTargets = useCallback(async () => {
    if (!companyId) return;
    try {
      const [contactsRes, recruitersRes] = await Promise.allSettled([
        customFetch.get(`/companies/${companyId}/contacts?limit=50`),
        customFetch.get(`/companies/${companyId}/recruiters?status=ACTIVE&limit=50`),
      ]);
      if (contactsRes.status === "fulfilled") {
        setContacts(Array.isArray(contactsRes.value?.data?.items) ? contactsRes.value.data.items : []);
      }
      if (recruitersRes.status === "fulfilled") {
        setRecruiters(Array.isArray(recruitersRes.value?.data?.items) ? recruitersRes.value.data.items : []);
      }
    } catch {
      // Optional enrichment dropdowns
    }
  }, [companyId]);

  const fetchNotifications = useCallback(async () => {
    if (mode !== "my") return;
    try {
      const res = await customFetch.get("/reminders/my/notifications?unread_only=true&limit=10");
      setNotifications(Array.isArray(res.data?.items) ? res.data.items : []);
      setUnreadCount(Number(res.data?.unread_count) || 0);
    } catch {
      // Keep UI resilient
    }
  }, [mode]);

  useEffect(() => {
    fetchReminders();
  }, [fetchReminders]);

  useEffect(() => {
    fetchCompanyTargets();
  }, [fetchCompanyTargets]);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const openCreateModal = () => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const { date } = utcIsoToZonedInputs(tomorrow.toISOString(), defaultTz);
    setCreateForm({
      title: "",
      description: "",
      target_entity_type: "COMPANY",
      target_entity_id: companyId || "",
      assigned_to_id: "",
      dueDate: date,
      dueTime: "10:00",
      timezone: defaultTz,
      notify_before_minutes: 30,
      notification_channels: "BOTH",
      mute_notifications: false,
    });
    setFormErrors({});
    setShowCreateModal(true);
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    const validation = validateReminderForm(createForm);
    if (!validation.valid) {
      setFormErrors(validation.errors);
      return;
    }

    const targetCompanyId = companyId;
    if (!targetCompanyId) {
      toast.error("Company context is required to create a reminder.");
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        title: createForm.title.trim(),
        description: createForm.description.trim(),
        target_entity_type: createForm.target_entity_type,
        target_entity_id:
          createForm.target_entity_type === "COMPANY"
            ? targetCompanyId
            : createForm.target_entity_id,
        due_at: validation.dueAtIso,
        timezone: validation.timezone,
        notify_before_minutes: Number(createForm.notify_before_minutes),
        notification_channels: createForm.notification_channels,
        mute_notifications: Boolean(createForm.mute_notifications),
      };
      if (canReassign && createForm.assigned_to_id) {
        payload.assigned_to_id = createForm.assigned_to_id;
      }
      await customFetch.post(`/companies/${targetCompanyId}/reminders`, payload);
      toast.success("Follow-up reminder scheduled.");
      setShowCreateModal(false);
      fetchReminders();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to schedule follow-up reminder.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleComplete = async (reminder) => {
    try {
      await customFetch.post(`/reminders/${reminder.id}/complete`);
      toast.success("Reminder marked as completed.");
      fetchReminders();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Could not complete reminder.");
    }
  };

  const handleCancelSubmit = async (e) => {
    e.preventDefault();
    if (!cancelTarget) return;
    setSubmitting(true);
    try {
      await customFetch.post(`/reminders/${cancelTarget.id}/cancel`, {
        reason: cancelReason.trim(),
      });
      toast.success("Reminder cancelled.");
      setCancelTarget(null);
      setCancelReason("");
      fetchReminders();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Could not cancel reminder.");
    } finally {
      setSubmitting(false);
    }
  };

  const openReschedule = (reminder) => {
    const tz = reminder.timezone || defaultTz;
    const { date, time } = utcIsoToZonedInputs(reminder.due_at, tz);
    setRescheduleForm({
      dueDate: date,
      dueTime: time || "10:00",
      timezone: tz,
      reason: "",
      notify_before_minutes: reminder.notify_before_minutes ?? 30,
    });
    setRescheduleTarget(reminder);
  };

  const handleRescheduleSubmit = async (e) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    const dueAtIso = zonedDateTimeToUtcIso(
      rescheduleForm.dueDate,
      rescheduleForm.dueTime,
      rescheduleForm.timezone,
    );
    if (!dueAtIso || new Date(dueAtIso).getTime() <= Date.now()) {
      toast.error("Rescheduled date and time must be in the future.");
      return;
    }

    setSubmitting(true);
    try {
      await customFetch.post(`/reminders/${rescheduleTarget.id}/reschedule`, {
        due_at: dueAtIso,
        timezone: rescheduleForm.timezone,
        notify_before_minutes: Number(rescheduleForm.notify_before_minutes),
        reason: rescheduleForm.reason.trim(),
      });
      toast.success("Follow-up reminder rescheduled.");
      setRescheduleTarget(null);
      fetchReminders();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to reschedule reminder.");
    } finally {
      setSubmitting(false);
    }
  };

  const openReassign = (reminder) => {
    setReassignAssigneeId(reminder.assigned_to_id || "");
    setReassignTarget(reminder);
  };

  const handleReassignSubmit = async (e) => {
    e.preventDefault();
    if (!reassignTarget || !reassignAssigneeId) return;
    setSubmitting(true);
    try {
      await customFetch.patch(`/reminders/${reassignTarget.id}/reassign`, {
        assigned_to_id: reassignAssigneeId,
      });
      toast.success("Follow-up reminder reassigned.");
      setReassignTarget(null);
      fetchReminders();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Could not reassign reminder.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkNotificationRead = async (notificationId) => {
    try {
      await customFetch.patch(`/reminders/my/notifications/${notificationId}/read`);
      fetchNotifications();
    } catch {
      toast.error("Failed to mark notification as read.");
    }
  };

  return (
    <div className="space-y-4">
      {mode === "my" && unreadCount > 0 && (
        <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
              <FiBell className="w-4 h-4 text-amber-700" />
              <span>Due Follow-up Notifications ({unreadCount})</span>
            </div>
          </div>
          <div className="space-y-1.5">
            {notifications.map((n) => (
              <div
                key={n.id}
                className="flex items-center justify-between gap-3 bg-white rounded-xl px-3 py-2 border border-amber-100 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900 truncate">{n.title}</p>
                  <p className="text-slate-500 truncate">{n.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleMarkNotificationRead(n.id)}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-[#3730a3] text-white font-semibold hover:bg-[#312e81]"
                >
                  Mark Read
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Header + Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {REMINDER_STATUS_TABS.map((tab) => {
            const selected = activeTab === tab.key;
            return (
              <button
                key={tab.key || "ALL"}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                  selected
                    ? "bg-[#3730a3] text-white border-[#3730a3]"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <FiSearch className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search reminders..."
              className="pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-[#3730a3]/20"
            />
          </div>
          <button
            type="button"
            onClick={fetchReminders}
            title="Refresh"
            className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          >
            <FiRefreshCw className="w-4 h-4" />
          </button>
          {canManage && companyId && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3730a3] text-white text-xs font-bold hover:bg-[#312e81]"
            >
              <FiPlus className="w-4 h-4" />
              New Reminder
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="py-10 flex justify-center">
          <Loading />
        </div>
      ) : errorMsg ? (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">
          {errorMsg}
        </div>
      ) : items.length === 0 ? (
        <div className="py-12 text-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
          <FiCalendar className="w-8 h-8 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">No follow-up reminders found</p>
          <p className="text-xs text-slate-500 mt-1">
            {canManage && companyId
              ? "Schedule a follow-up reminder for this company, a contact, or a recruiter."
              : "No follow-up reminders match the current filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const overdue = Boolean(item.is_overdue || isReminderOverdue(item));
            const isPending = item.status === "PENDING";
            const statusClass = STATUS_BADGE_MAP[item.status] || STATUS_BADGE_MAP.PENDING;
            const deliveryClass =
              DELIVERY_BADGE_MAP[item.notification_delivery_status] ||
              DELIVERY_BADGE_MAP.SCHEDULED;

            return (
              <div
                key={item.id}
                className={`rounded-2xl border p-4 bg-white transition ${
                  overdue ? "border-rose-300 bg-rose-50/20" : "border-slate-200/80"
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${statusClass}`}
                      >
                        {item.status}
                      </span>
                      {overdue && (
                        <span
                          aria-label="Overdue reminder"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300"
                        >
                          <FiAlertTriangle className="w-3 h-3" />
                          Overdue
                        </span>
                      )}
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                        {item.target_entity_type}
                        {item.target_label ? `: ${item.target_label}` : ""}
                      </span>
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${deliveryClass}`}
                      >
                        Notify: {item.notification_delivery_status}
                      </span>
                    </div>

                    <h4 className="text-sm font-extrabold text-slate-900">{item.title}</h4>
                    {item.description && (
                      <p className="text-xs text-slate-600 whitespace-pre-wrap">
                        {item.description}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 pt-1">
                      <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                        <FiClock className="w-3.5 h-3.5 text-[#3730a3]" />
                        Due: {formatDueDateInTimezone(item.due_at, item.timezone)}
                      </span>
                      {item.assigned_to_name && (
                        <span>
                          Assigned to: <strong className="text-slate-700">{item.assigned_to_name}</strong>
                        </span>
                      )}
                      {item.company_name && mode === "my" && (
                        <span>
                          Company: <strong className="text-slate-700">{item.company_name}</strong>
                        </span>
                      )}
                      {item.cancellation_reason && (
                        <span className="text-rose-700">
                          Reason: {item.cancellation_reason}
                        </span>
                      )}
                    </div>
                  </div>

                  {isPending && canManage && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleComplete(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold hover:bg-emerald-100"
                      >
                        <FiCheckCircle className="w-3.5 h-3.5" />
                        Complete
                      </button>
                      <button
                        type="button"
                        onClick={() => openReschedule(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-50 text-[#3730a3] border border-indigo-200 text-xs font-bold hover:bg-indigo-100"
                      >
                        <FiCalendar className="w-3.5 h-3.5" />
                        Reschedule
                      </button>
                      {canReassign && (
                        <button
                          type="button"
                          onClick={() => openReassign(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold hover:bg-slate-100"
                        >
                          <FiUserCheck className="w-3.5 h-3.5" />
                          Reassign
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setCancelTarget(item);
                          setCancelReason("");
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100"
                      >
                        <FiXCircle className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {pagination.total_pages > 1 && (
        <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
          <span>
            Page {pagination.page} of {pagination.total_pages} ({pagination.total} reminders)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1 rounded-xl border border-slate-200 bg-white disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.total_pages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1 rounded-xl border border-slate-200 bg-white disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Create Reminder Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  New Follow-up Reminder {companyName ? `— ${companyName}` : ""}
                </h3>
                <p className="text-xs text-slate-500">
                  Schedule an auditable reminder linked to this company, a contact, or a recruiter.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50"
              >
                <FiX className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Title *</label>
                <input
                  type="text"
                  value={createForm.title}
                  onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
                  placeholder="e.g., Follow up on campus hiring JD"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
                {formErrors.title && <p className="text-rose-600 mt-1">{formErrors.title}</p>}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={createForm.description}
                  onChange={(e) => setCreateForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Context or agenda for the follow-up..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Target Type</label>
                  <select
                    value={createForm.target_entity_type}
                    onChange={(e) =>
                      setCreateForm((f) => ({
                        ...f,
                        target_entity_type: e.target.value,
                        target_entity_id: e.target.value === "COMPANY" ? companyId : "",
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {REMINDER_TARGET_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                {createForm.target_entity_type === "CONTACT" && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Contact *</label>
                    <select
                      value={createForm.target_entity_id}
                      onChange={(e) =>
                        setCreateForm((f) => ({ ...f, target_entity_id: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      required
                    >
                      <option value="">Select contact</option>
                      {contacts.map((ct) => (
                        <option key={ct._id || ct.id} value={ct._id || ct.id}>
                          {[ct.first_name, ct.last_name].filter(Boolean).join(" ") || ct.email}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {createForm.target_entity_type === "RECRUITER" && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Recruiter *</label>
                    <select
                      value={createForm.target_entity_id}
                      onChange={(e) =>
                        setCreateForm((f) => ({ ...f, target_entity_id: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                      required
                    >
                      <option value="">Select recruiter</option>
                      {recruiters.map((r) => (
                        <option key={r._id || r.id} value={r._id || r.id}>
                          {r.full_name || r.user?.full_name || r.email || r.recruiter_role}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Due Date *</label>
                  <input
                    type="date"
                    value={createForm.dueDate}
                    onChange={(e) => setCreateForm((f) => ({ ...f, dueDate: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Due Time *</label>
                  <input
                    type="time"
                    value={createForm.dueTime}
                    onChange={(e) => setCreateForm((f) => ({ ...f, dueTime: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Timezone</label>
                  <select
                    value={createForm.timezone}
                    onChange={(e) => setCreateForm((f) => ({ ...f, timezone: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {timezoneChoices.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {formErrors.dueDate && <p className="text-rose-600">{formErrors.dueDate}</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Notify Before</label>
                  <select
                    value={createForm.notify_before_minutes}
                    onChange={(e) =>
                      setCreateForm((f) => ({
                        ...f,
                        notify_before_minutes: Number(e.target.value),
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {REMINDER_NOTIFICATION_OFFSETS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Channels</label>
                  <select
                    value={createForm.notification_channels}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, notification_channels: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    {REMINDER_CHANNELS.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {canReassign && recruiters.length > 0 && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Assign To (optional, defaults to you)
                  </label>
                  <select
                    value={createForm.assigned_to_id}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, assigned_to_id: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  >
                    <option value="">Assign to myself</option>
                    {recruiters.map((r) => (
                      <option key={r.user_id || r._id} value={r.user_id || r._id}>
                        {r.full_name || r.user?.full_name || r.email}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white font-bold hover:bg-[#312e81] disabled:opacity-60"
                >
                  {submitting ? "Saving..." : "Schedule Reminder"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              Reschedule — {rescheduleTarget.title}
            </h3>
            <form onSubmit={handleRescheduleSubmit} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">New Date</label>
                  <input
                    type="date"
                    value={rescheduleForm.dueDate}
                    onChange={(e) =>
                      setRescheduleForm((f) => ({ ...f, dueDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    required
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">New Time</label>
                  <input
                    type="time"
                    value={rescheduleForm.dueTime}
                    onChange={(e) =>
                      setRescheduleForm((f) => ({ ...f, dueTime: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Timezone</label>
                <select
                  value={rescheduleForm.timezone}
                  onChange={(e) =>
                    setRescheduleForm((f) => ({ ...f, timezone: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                >
                  {timezoneChoices.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Reason (optional)</label>
                <input
                  type="text"
                  value={rescheduleForm.reason}
                  onChange={(e) =>
                    setRescheduleForm((f) => ({ ...f, reason: e.target.value }))
                  }
                  placeholder="e.g., Recruiter requested next week"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRescheduleTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white font-bold hover:bg-[#312e81]"
                >
                  {submitting ? "Updating..." : "Save Schedule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reassign Modal */}
      {reassignTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              Reassign Reminder — {reassignTarget.title}
            </h3>
            <form onSubmit={handleReassignSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">New Assignee</label>
                <select
                  value={reassignAssigneeId}
                  onChange={(e) => setReassignAssigneeId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white"
                  required
                >
                  <option value="">Select team member</option>
                  {companyId && <option value={companyId}>{companyName || "Company Account"}</option>}
                  {recruiters.map((r) => (
                    <option key={r.user_id || r._id} value={r.user_id || r._id}>
                      {r.full_name || r.user?.full_name || r.email}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReassignTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-[#3730a3] text-white font-bold hover:bg-[#312e81]"
                >
                  {submitting ? "Saving..." : "Reassign"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              Cancel Reminder — {cancelTarget.title}
            </h3>
            <form onSubmit={handleCancelSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Cancellation Reason</label>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Optional reason for audit log"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCancelTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 font-bold text-slate-600"
                >
                  Keep Reminder
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-xl bg-rose-600 text-white font-bold hover:bg-rose-700"
                >
                  {submitting ? "Cancelling..." : "Confirm Cancel"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default CompanyRemindersSection;
