import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import { FiBell, FiCheck, FiSend } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { hasAllowedRole } from "../../common/utils/roleUtils";

const TrainingNotificationPanel = ({ userRole = "TPO" }) => {
  const isCoordinator = hasAllowedRole(userRole, ["Admin", "TPO", "College", "Academic & Training Coordinator"]);
  const [subTab, setSubTab] = useState("inbox");
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [preferences, setPreferences] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [deliveryData, setDeliveryData] = useState(null);
  const [programs, setPrograms] = useState([]);
  const [previewCount, setPreviewCount] = useState(null);

  const [annForm, setAnnForm] = useState({
    program_id: "",
    title: "",
    message: "",
    priority: "NORMAL",
  });

  const [tplForm, setTplForm] = useState({
    name: "",
    category: "TRAINING_ANNOUNCEMENT",
    title_template: "",
    message_template: "",
  });

  const loadAll = async () => {
    try {
      const [nRes, pRes, prRes] = await Promise.all([
        customFetch.get("/training/notifications").catch(() => ({ data: { notifications: [], unreadCount: 0 } })),
        customFetch.get("/training/notifications/preferences").catch(() => ({ data: { preferences: null } })),
        customFetch.get("/training/programs").catch(() => ({ data: { programs: [] } })),
      ]);
      setNotifications(nRes.data?.notifications || []);
      setUnreadCount(nRes.data?.unreadCount || 0);
      setPreferences(pRes.data?.preferences || null);
      setPrograms(prRes.data?.programs || []);

      if (isCoordinator) {
        const [tRes, dRes] = await Promise.all([
          customFetch.get("/training/notifications/templates").catch(() => ({ data: { templates: [] } })),
          customFetch.get("/training/notifications/delivery-status").catch(() => ({ data: null })),
        ]);
        setTemplates(tRes.data?.templates || []);
        setDeliveryData(dRes.data || null);
      }
    } catch {
      // Non-blocking
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await customFetch.patch(`/training/notifications/${id}/read`, {});
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to mark read");
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await customFetch.patch("/training/notifications/read-all", {});
      toast.success("All notifications marked as read");
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to mark all read");
    }
  };

  const handleSavePreferences = async (e) => {
    e.preventDefault();
    if (!preferences) return;
    try {
      await customFetch.put("/training/notifications/preferences", preferences);
      toast.success("Notification preferences saved");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to save preferences");
    }
  };

  const handlePreviewRecipients = async () => {
    try {
      const { data } = await customFetch.post("/training/notifications/announcements/preview", {
        program_id: annForm.program_id || undefined,
      });
      setPreviewCount(data.recipient_count ?? 0);
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to preview recipients");
    }
  };

  const handleSendAnnouncement = async (e) => {
    e.preventDefault();
    try {
      const { data } = await customFetch.post("/training/notifications/announcements", annForm);
      toast.success(`Announcement sent to ${data.dispatched} recipients`);
      setAnnForm({ program_id: "", title: "", message: "", priority: "NORMAL" });
      setPreviewCount(null);
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to send announcement");
    }
  };

  const handleCreateTemplate = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/training/notifications/templates", tplForm);
      toast.success("Notification template created");
      setTplForm({ name: "", category: "TRAINING_ANNOUNCEMENT", title_template: "", message_template: "" });
      await loadAll();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to create template");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FiBell className="text-indigo-600" /> Training Notifications ({userRole})
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px]">
                {unreadCount} unread
              </span>
            )}
          </h3>
          <p className="text-xs text-slate-500">
            Manage training alerts, preferences, notification templates, bulk announcements, and delivery status.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {["inbox", "preferences", ...(isCoordinator ? ["announcements", "templates", "delivery"] : [])].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSubTab(tab)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold capitalize ${
                subTab === tab ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-700"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {subTab === "inbox" && (
        <div className="space-y-3 text-xs">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white font-semibold"
            >
              <FiCheck /> Mark All Read
            </button>
          </div>
          {notifications.length === 0 ? (
            <div className="text-slate-500">No training notifications yet.</div>
          ) : (
            notifications.map((n) => (
              <div
                key={n._id}
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                  n.is_read ? "bg-white border-slate-200" : "bg-indigo-50/50 border-indigo-200"
                }`}
              >
                <div>
                  <div className="font-bold text-slate-900">{n.title}</div>
                  <div className="text-slate-600">{n.message}</div>
                  <div className="text-[10px] text-slate-400">
                    {n.notification_category} · {n.priority} · {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => handleMarkRead(n._id)}
                    className="px-2.5 py-1 rounded bg-indigo-600 text-white font-semibold"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {subTab === "preferences" && preferences && (
        <form onSubmit={handleSavePreferences} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={preferences.in_app_enabled !== false}
                onChange={(e) => setPreferences((p) => ({ ...p, in_app_enabled: e.target.checked }))}
              />
              In-App Notifications
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={preferences.email_enabled !== false}
                onChange={(e) => setPreferences((p) => ({ ...p, email_enabled: e.target.checked }))}
              />
              Email Notifications
            </label>
            <label className="inline-flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={preferences.reminders_enabled !== false}
                onChange={(e) => setPreferences((p) => ({ ...p, reminders_enabled: e.target.checked }))}
              />
              Session & Deadline Reminders
            </label>
          </div>
          <button type="submit" className="px-4 py-1.5 rounded bg-indigo-600 text-white font-bold">
            Save Preferences
          </button>
        </form>
      )}

      {subTab === "announcements" && isCoordinator && (
        <form onSubmit={handleSendAnnouncement} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              required
              value={annForm.program_id}
              onChange={(e) => setAnnForm((f) => ({ ...f, program_id: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            >
              <option value="">Select Target Training Program</option>
              {programs.map((p) => (
                <option key={p._id} value={p._id}>{p.title}</option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Announcement Title"
              value={annForm.title}
              onChange={(e) => setAnnForm((f) => ({ ...f, title: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            />
            <select
              value={annForm.priority}
              onChange={(e) => setAnnForm((f) => ({ ...f, priority: e.target.value }))}
              className="px-3 py-2 rounded border border-slate-200 bg-white"
            >
              <option value="NORMAL">Normal Priority</option>
              <option value="HIGH">High Priority</option>
              <option value="CRITICAL">Critical Priority</option>
            </select>
          </div>
          <textarea
            rows={2}
            required
            placeholder="Announcement message..."
            value={annForm.message}
            onChange={(e) => setAnnForm((f) => ({ ...f, message: e.target.value }))}
            className="w-full px-3 py-2 rounded border border-slate-200 bg-white"
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePreviewRecipients}
                className="px-3 py-1.5 rounded bg-slate-200 text-slate-800 font-semibold"
              >
                Preview Recipients
              </button>
              {previewCount !== null && <span className="text-slate-600">Recipients: <b>{previewCount}</b></span>}
            </div>
            <button type="submit" className="inline-flex items-center gap-1 px-4 py-1.5 rounded bg-emerald-600 text-white font-bold">
              <FiSend /> Send Announcement
            </button>
          </div>
        </form>
      )}

      {subTab === "templates" && isCoordinator && (
        <div className="space-y-3 text-xs">
          <form onSubmit={handleCreateTemplate} className="p-3 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-2">
            <input
              type="text"
              required
              placeholder="Template Name"
              value={tplForm.name}
              onChange={(e) => setTplForm((f) => ({ ...f, name: e.target.value }))}
              className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
            />
            <input
              type="text"
              required
              placeholder="Title ({{program_name}})"
              value={tplForm.title_template}
              onChange={(e) => setTplForm((f) => ({ ...f, title_template: e.target.value }))}
              className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
            />
            <input
              type="text"
              required
              placeholder="Message ({{student_name}}...)"
              value={tplForm.message_template}
              onChange={(e) => setTplForm((f) => ({ ...f, message_template: e.target.value }))}
              className="px-2.5 py-1.5 rounded border border-slate-200 bg-white"
            />
            <button type="submit" className="px-3 py-1.5 rounded bg-indigo-600 text-white font-bold">
              Create Template
            </button>
          </form>
          {templates.map((t) => (
            <div key={t._id} className="p-2.5 rounded-lg border border-slate-200 bg-white">
              <b>{t.name}</b> — {t.title_template}
            </div>
          ))}
        </div>
      )}

      {subTab === "delivery" && isCoordinator && deliveryData?.summary && (
        <div className="space-y-3 text-xs">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">Total: <b>{deliveryData.summary.total}</b></div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">Sent: <b>{deliveryData.summary.sent}</b></div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">Pending: <b>{deliveryData.summary.pending}</b></div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">Failed: <b>{deliveryData.summary.failed}</b></div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">Cancelled: <b>{deliveryData.summary.cancelled}</b></div>
          </div>
          {(deliveryData.records || []).slice(0, 15).map((r) => (
            <div key={r._id} className="p-2.5 rounded-lg border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
              <div>
                <b>{r.event_type}</b> · {r.delivery_status}
                {r.retry_count > 0 && <span className="text-amber-700"> · Retries: {r.retry_count}</span>}
                {r.failure_reason && <span className="text-rose-600"> · {r.failure_reason}</span>}
              </div>
              <span className="text-slate-400">
                {r.scheduled_for ? `Scheduled: ${new Date(r.scheduled_for).toLocaleString()}` : new Date(r.createdAt).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TrainingNotificationPanel;
