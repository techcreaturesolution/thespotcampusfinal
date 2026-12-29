import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { toast } from "react-toastify";
import {
  FiAward,
  FiBell,
  FiBriefcase,
  FiCalendar,
  FiCheck,
  FiCheckCircle,
  FiClock,
  FiCpu,
  FiExternalLink,
  FiMail,
  FiPlus,
  FiRefreshCw,
  FiSend,
  FiSliders,
  FiTrash2,
  FiVideo,
  FiZap,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { normalizeRole } from "../utils/roleUtils";

const TEMPLATE_MANAGER_ROLES = new Set([
  "Super Admin",
  "College Admin",
  "TPO / Placement Officer",
  "Academic & Training Coordinator",
]);

const CATEGORY_BADGES = {
  PLACEMENT: { icon: FiBriefcase, badge: "bg-indigo-100 text-indigo-700", border: "border-l-indigo-500" },
  DRIVE: { icon: FiCalendar, badge: "bg-sky-100 text-sky-700", border: "border-l-sky-500" },
  INTERVIEW: { icon: FiVideo, badge: "bg-violet-100 text-violet-700", border: "border-l-violet-500" },
  OFFER: { icon: FiAward, badge: "bg-emerald-100 text-emerald-700", border: "border-l-emerald-500" },
  TEST: { icon: FiCpu, badge: "bg-amber-100 text-amber-700", border: "border-l-amber-500" },
  TRAINING: { icon: FiZap, badge: "bg-teal-100 text-teal-700", border: "border-l-teal-500" },
  GENERAL: { icon: FiBell, badge: "bg-slate-100 text-slate-700", border: "border-l-slate-400" },
};

export default function NotificationsPage() {
  const navigate = useNavigate();
  const outlet = useOutletContext() || {};
  const canonicalRole = normalizeRole(outlet.canonicalRole || outlet.role);
  const canManageTemplates = TEMPLATE_MANAGER_ROLES.has(canonicalRole);

  const [activeTab, setActiveTab] = useState("inbox");
  const [inboxFilter, setInboxFilter] = useState("ALL");
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [prefs, setPrefs] = useState({
    in_app_enabled: true,
    email_enabled: true,
    push_enabled: true,
    sms_enabled: false,
    whatsapp_enabled: false,
    phone_number: "",
    reminders_enabled: true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [pushPermission, setPushPermission] = useState(
    typeof window !== "undefined" && "Notification" in window
      ? window.Notification.permission
      : "unsupported",
  );

  const [templates, setTemplates] = useState([]);
  const [newTpl, setNewTpl] = useState({
    name: "",
    category: "PLACEMENT",
    title_template: "",
    message_template: "",
    action_url_template: "/dashboard/notifications",
    priority: "NORMAL",
  });

  const [sendForm, setSendForm] = useState({
    template_id: "",
    title: "",
    message: "",
    category: "PLACEMENT",
    priority: "NORMAL",
    deep_link: "/dashboard/notifications",
    channels: ["IN_APP", "PUSH"],
  });
  const [sending, setSending] = useState(false);

  const loadInbox = async () => {
    setLoading(true);
    try {
      const { data } = await customFetch.get("/notifications?limit=60");
      setNotifications(data?.notifications || []);
      setUnreadCount(data?.unread_count || 0);
    } catch {
      toast.error("Failed to load notifications");
    } finally {
      setLoading(false);
    }
  };

  const loadPreferences = async () => {
    try {
      const { data } = await customFetch.get("/notifications/preferences");
      if (data?.preferences) {
        setPrefs((prev) => ({
          ...prev,
          in_app_enabled: data.preferences.in_app_enabled ?? true,
          email_enabled: data.preferences.email_enabled ?? true,
          push_enabled: data.preferences.push_enabled ?? true,
          sms_enabled: data.preferences.sms_enabled ?? false,
          whatsapp_enabled: data.preferences.whatsapp_enabled ?? false,
          phone_number: data.preferences.phone_number ?? "",
          reminders_enabled: data.preferences.reminders_enabled ?? true,
        }));
      }
    } catch {
      // keep defaults
    }
  };

  const loadTemplates = async () => {
    if (!canManageTemplates) return;
    try {
      const { data } = await customFetch.get("/notifications/templates");
      setTemplates(data?.templates || []);
    } catch {
      setTemplates([]);
    }
  };

  useEffect(() => {
    loadInbox();
    loadPreferences();
    loadTemplates();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManageTemplates]);

  const handleMarkRead = async (n) => {
    try {
      if (!n.is_read) {
        await customFetch.patch(`/notifications/${n._id}/read`);
        loadInbox();
      }
      if (n.deep_link && n.deep_link !== "/dashboard/notifications") {
        navigate(n.deep_link);
      }
    } catch {
      toast.error("Failed to mark notification as read");
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await customFetch.post("/notifications/read-all");
      toast.success("All notifications marked as read");
      loadInbox();
    } catch {
      toast.error("Failed to mark all as read");
    }
  };

  const handleSavePrefs = async (e) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      const { data } = await customFetch.patch("/notifications/preferences", prefs);
      if (data?.preferences) {
        setPrefs((prev) => ({ ...prev, ...data.preferences }));
      }
      toast.success("Notification preferences saved");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to save preferences");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleEnableBrowserPush = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast.info("Browser Push Notifications are not supported in this browser.");
      return;
    }
    const perm = await window.Notification.requestPermission();
    setPushPermission(perm);
    if (perm === "granted") {
      toast.success("Browser Push Alerts enabled!");
    } else {
      toast.warn("Browser Push permission was not granted.");
    }
  };

  const handleCreateTemplate = async (e) => {
    e.preventDefault();
    try {
      await customFetch.post("/notifications/templates", newTpl);
      toast.success("Notification template created");
      setNewTpl({
        name: "",
        category: "PLACEMENT",
        title_template: "",
        message_template: "",
        action_url_template: "/dashboard/notifications",
        priority: "NORMAL",
      });
      loadTemplates();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to create template");
    }
  };

  const handleDeleteTemplate = async (id) => {
    try {
      await customFetch.delete(`/notifications/templates/${id}`);
      toast.success("Template deleted");
      loadTemplates();
    } catch {
      toast.error("Failed to delete template");
    }
  };

  const handleTemplateSelectForSend = (tplId) => {
    const tpl = templates.find((t) => String(t._id) === String(tplId));
    if (!tpl) {
      setSendForm((prev) => ({ ...prev, template_id: "" }));
      return;
    }
    setSendForm((prev) => ({
      ...prev,
      template_id: tpl._id,
      title: tpl.title_template,
      message: tpl.message_template,
      category: tpl.category || "GENERAL",
      priority: tpl.priority || "NORMAL",
      deep_link: tpl.action_url_template || "/dashboard/notifications",
    }));
  };

  const toggleSendChannel = (ch) => {
    setSendForm((prev) => {
      const exists = prev.channels.includes(ch);
      const next = exists
        ? prev.channels.filter((c) => c !== ch)
        : [...prev.channels, ch];
      return { ...prev, channels: next.length ? next : ["IN_APP"] };
    });
  };

  const handleSendBroadcast = async (e) => {
    e.preventDefault();
    setSending(true);
    try {
      const { data } = await customFetch.post("/notifications/send", sendForm);
      toast.success(
        `Dispatched to ${data?.sent ?? 0} recipient(s) (${(data?.channels || []).join(", ")})`,
      );
      setSendForm((prev) => ({ ...prev, title: "", message: "" }));
      loadInbox();
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to send notification");
    } finally {
      setSending(false);
    }
  };

  const filteredInbox = useMemo(() => {
    if (inboxFilter === "UNREAD") return notifications.filter((n) => !n.is_read);
    if (inboxFilter === "PRIORITY") {
      return notifications.filter((n) => ["HIGH", "CRITICAL"].includes(n.priority));
    }
    return notifications;
  }, [notifications, inboxFilter]);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5 text-xs">
      {/* Rich Gradient Header */}
      <div className="rounded-2xl bg-gradient-to-r from-[#3730a3] via-indigo-700 to-violet-700 p-6 text-white shadow-md flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-full bg-white/15 text-[10px] font-bold uppercase tracking-wider mb-2">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Real-Time Push &amp; Email Center
          </div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2.5">
            <FiBell /> Notifications &amp; Alert Hub
          </h1>
          <p className="text-indigo-100 mt-1">
            Stay updated on placement drives, test schedules, interviews, and offers with live push alerts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadInbox}
            className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white font-bold inline-flex items-center gap-1.5 transition"
          >
            <FiRefreshCw /> Refresh
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="px-3.5 py-2 rounded-xl bg-white text-[#3730a3] font-extrabold inline-flex items-center gap-1.5 shadow-sm hover:bg-indigo-50 transition"
            >
              <FiCheckCircle /> Mark All Read ({unreadCount})
            </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: "inbox", label: `Inbox (${unreadCount} unread)`, icon: FiBell },
          { id: "preferences", label: "Channel Preferences", icon: FiSliders },
          ...(canManageTemplates
            ? [
                { id: "send", label: "Send / Broadcast", icon: FiSend },
                { id: "templates", label: "Notification Templates", icon: FiPlus },
              ]
            : []),
        ].map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-bold transition ${
                activeTab === tab.id
                  ? "bg-[#3730a3] text-white shadow-sm"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Icon /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* INBOX TAB */}
      {activeTab === "inbox" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {[
              { id: "ALL", label: `All (${notifications.length})` },
              { id: "UNREAD", label: `Unread (${unreadCount})` },
              { id: "PRIORITY", label: "High / Critical" },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setInboxFilter(f.id)}
                className={`px-3 py-1.5 rounded-xl font-bold transition ${
                  inboxFilter === f.id
                    ? "bg-indigo-100 text-[#3730a3]"
                    : "bg-white text-slate-500 border border-slate-200 hover:bg-slate-50"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500">
              Loading notifications...
            </div>
          ) : filteredInbox.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <FiBell className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="font-bold text-slate-600">No notifications in this filter.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredInbox.map((n) => {
                const catKey = String(n.category || "GENERAL").toUpperCase();
                const meta = CATEGORY_BADGES[catKey] || CATEGORY_BADGES.GENERAL;
                const Icon = meta.icon;
                return (
                  <div
                    key={n._id}
                    className={`rounded-2xl border border-slate-200 border-l-4 ${meta.border} p-4 flex items-start justify-between gap-4 transition hover:shadow-sm ${
                      n.is_read ? "bg-white" : "bg-indigo-50/35"
                    }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${meta.badge}`}>
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase ${meta.badge}`}>
                            {catKey}
                          </span>
                          {["HIGH", "CRITICAL"].includes(n.priority) && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase bg-rose-100 text-rose-700">
                              {n.priority}
                            </span>
                          )}
                          <h3 className="text-sm font-extrabold text-slate-900">{n.title}</h3>
                        </div>
                        <p className="text-slate-600 leading-relaxed">{n.message}</p>
                        <div className="flex items-center gap-3 pt-1 text-[10px] text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <FiClock />
                            {n.createdAt ? new Date(n.createdAt).toLocaleString() : ""}
                          </span>
                          {Array.isArray(n.channels) && (
                            <span>Channels: {n.channels.join(", ")}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {n.deep_link && n.deep_link !== "/dashboard/notifications" && (
                        <button
                          type="button"
                          onClick={() => handleMarkRead(n)}
                          className="px-3 py-1.5 rounded-xl bg-indigo-50 text-[#3730a3] font-bold hover:bg-indigo-100 inline-flex items-center gap-1"
                        >
                          Open <FiExternalLink />
                        </button>
                      )}
                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={() => handleMarkRead({ ...n, deep_link: null })}
                          className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-bold inline-flex items-center gap-1"
                        >
                          <FiCheck /> Mark Read
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PREFERENCES TAB (In-App, Email, Push Only — No SMS/WhatsApp) */}
      {activeTab === "preferences" && (
        <form
          onSubmit={handleSavePrefs}
          className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 max-w-2xl shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Delivery Channel Preferences
              </h2>
              <p className="text-slate-500 mt-0.5">
                Control how you receive placement, test, and interview notifications.
              </p>
            </div>
            <button
              type="button"
              onClick={handleEnableBrowserPush}
              className="px-3 py-1.5 rounded-xl bg-indigo-50 text-[#3730a3] font-bold hover:bg-indigo-100"
            >
              {pushPermission === "granted" ? "Push Active ✓" : "Enable Browser Push"}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { key: "in_app_enabled", label: "In-App Notification Center", icon: FiBell },
              { key: "push_enabled", label: "Live Push Alerts (Web & Socket)", icon: FiZap },
              { key: "email_enabled", label: "Email Notifications", icon: FiMail },
              { key: "sms_enabled", label: "SMS Notifications", icon: FiMail },
              { key: "whatsapp_enabled", label: "WhatsApp Notifications", icon: FiMail },
              { key: "reminders_enabled", label: "Deadline & Drive Reminders", icon: FiClock },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <label
                  key={item.key}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 hover:border-indigo-200 cursor-pointer"
                >
                  <span className="flex items-center gap-2 font-bold text-slate-700">
                    <Icon className="text-[#3730a3]" /> {item.label}
                  </span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[item.key])}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, [item.key]: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#3730a3]"
                  />
                </label>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={savingPrefs}
            className="px-5 py-2.5 rounded-xl bg-[#3730a3] text-white font-bold hover:bg-indigo-800 disabled:opacity-60"
          >
            {savingPrefs ? "Saving..." : "Save Preferences"}
          </button>
        </form>
      )}

      {/* SEND / BROADCAST TAB */}
      {activeTab === "send" && canManageTemplates && (
        <form
          onSubmit={handleSendBroadcast}
          className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 max-w-3xl shadow-sm"
        >
          <div>
            <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
              <FiSend className="text-[#3730a3]" /> Send / Broadcast Notification
            </h2>
            <p className="text-slate-500 mt-0.5">
              Dispatch real-time In-App, Push, and Email notifications to students in your institution.
            </p>
          </div>

          {templates.length > 0 && (
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Load from Template (optional)
              </label>
              <select
                value={sendForm.template_id}
                onChange={(e) => handleTemplateSelectForSend(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              >
                <option value="">-- Custom Message --</option>
                {templates.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.name} ({t.category})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Title *</label>
              <input
                type="text"
                required
                value={sendForm.title}
                onChange={(e) => setSendForm((s) => ({ ...s, title: e.target.value }))}
                placeholder="e.g. TCS Drive Registration Open"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Category &amp; Priority</label>
              <div className="flex gap-2">
                <select
                  value={sendForm.category}
                  onChange={(e) => setSendForm((s) => ({ ...s, category: e.target.value }))}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300"
                >
                  {Object.keys(CATEGORY_BADGES).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  value={sendForm.priority}
                  onChange={(e) => setSendForm((s) => ({ ...s, priority: e.target.value }))}
                  className="w-32 px-3 py-2 rounded-xl border border-slate-300"
                >
                  <option value="LOW">LOW</option>
                  <option value="NORMAL">NORMAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Message *</label>
            <textarea
              rows={3}
              required
              value={sendForm.message}
              onChange={(e) => setSendForm((s) => ({ ...s, message: e.target.value }))}
              placeholder="Write the notification message..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Deep Link (optional)</label>
              <input
                type="text"
                value={sendForm.deep_link}
                onChange={(e) => setSendForm((s) => ({ ...s, deep_link: e.target.value }))}
                placeholder="/dashboard/student/placement-drives"
                className="w-full px-3 py-2 rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Channels</label>
              <div className="flex flex-wrap gap-2">
                {["IN_APP", "PUSH", "EMAIL", "SMS", "WHATSAPP"].map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => toggleSendChannel(ch)}
                    className={`px-3 py-1.5 rounded-xl font-bold border transition ${
                      sendForm.channels.includes(ch)
                        ? "bg-[#3730a3] text-white border-[#3730a3]"
                        : "bg-white text-slate-600 border-slate-300"
                    }`}
                  >
                    {ch}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={sending}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-60 inline-flex items-center gap-2"
          >
            <FiSend /> {sending ? "Sending..." : "Send Notification"}
          </button>
        </form>
      )}

      {/* TEMPLATES TAB (SCR-SET-02) */}
      {activeTab === "templates" && canManageTemplates && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form
            onSubmit={handleCreateTemplate}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-sm"
          >
            <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <FiPlus className="text-[#3730a3]" /> Create Notification Template
            </h2>
            <p className="text-[11px] text-slate-500">
              Supported variables: <code>{"{{student_name}}"}</code>, <code>{"{{company_name}}"}</code>,{" "}
              <code>{"{{job_title}}"}</code>, <code>{"{{drive_date}}"}</code>, <code>{"{{deadline}}"}</code>
            </p>
            <input
              type="text"
              required
              placeholder="Template Name (e.g. Drive Published)"
              value={newTpl.name}
              onChange={(e) => setNewTpl((p) => ({ ...p, name: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <div className="flex gap-2">
              <select
                value={newTpl.category}
                onChange={(e) => setNewTpl((p) => ({ ...p, category: e.target.value }))}
                className="flex-1 px-3 py-2 rounded-xl border border-slate-300"
              >
                {Object.keys(CATEGORY_BADGES).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <select
                value={newTpl.priority}
                onChange={(e) => setNewTpl((p) => ({ ...p, priority: e.target.value }))}
                className="w-32 px-3 py-2 rounded-xl border border-slate-300"
              >
                <option value="LOW">LOW</option>
                <option value="NORMAL">NORMAL</option>
                <option value="HIGH">HIGH</option>
                <option value="CRITICAL">CRITICAL</option>
              </select>
            </div>
            <input
              type="text"
              required
              placeholder="Title Template"
              value={newTpl.title_template}
              onChange={(e) => setNewTpl((p) => ({ ...p, title_template: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <textarea
              required
              rows={3}
              placeholder="Message Template"
              value={newTpl.message_template}
              onChange={(e) => setNewTpl((p) => ({ ...p, message_template: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <input
              type="text"
              placeholder="Action URL (/dashboard/...)"
              value={newTpl.action_url_template}
              onChange={(e) =>
                setNewTpl((p) => ({ ...p, action_url_template: e.target.value }))
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#3730a3] text-white font-bold hover:bg-indigo-800"
            >
              Create Template
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-sm">
            <h2 className="text-sm font-extrabold text-slate-900">
              Saved Templates ({templates.length})
            </h2>
            {templates.length === 0 ? (
              <p className="text-slate-400">No notification templates created yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto">
                {templates.map((t) => (
                  <div
                    key={t._id}
                    className="p-3.5 rounded-xl border border-slate-200 flex items-start justify-between gap-2 hover:border-indigo-200"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-slate-900">{t.name}</span>
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-[#3730a3] text-[10px] font-bold">
                          {t.category}
                        </span>
                      </div>
                      <p className="font-semibold text-slate-700">{t.title_template}</p>
                      <p className="text-slate-500">{t.message_template}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteTemplate(t._id)}
                      className="text-rose-600 hover:text-rose-800 p-1.5 rounded-lg hover:bg-rose-50"
                      title="Delete template"
                    >
                      <FiTrash2 />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
