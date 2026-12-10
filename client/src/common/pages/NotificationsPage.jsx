import React, { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "react-toastify";
import { FiBell, FiCheck, FiPlus, FiRefreshCw, FiSliders, FiTrash2 } from "react-icons/fi";
import customFetch from "../../utils/customFetch";
import { normalizeRole } from "../utils/roleUtils";

const TEMPLATE_MANAGER_ROLES = new Set([
  "Super Admin",
  "College Admin",
  "TPO / Placement Officer",
  "Academic & Training Coordinator",
]);

export default function NotificationsPage() {
  const outlet = useOutletContext() || {};
  const canonicalRole = normalizeRole(outlet.canonicalRole || outlet.role);
  const canManageTemplates = TEMPLATE_MANAGER_ROLES.has(canonicalRole);

  const [activeTab, setActiveTab] = useState("inbox");
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [prefs, setPrefs] = useState({
    in_app_enabled: true,
    email_enabled: true,
    sms_enabled: false,
    whatsapp_enabled: false,
    push_enabled: true,
    phone_number: "",
    reminders_enabled: true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [templates, setTemplates] = useState([]);
  const [newTpl, setNewTpl] = useState({
    name: "",
    category: "PLACEMENT",
    title_template: "",
    message_template: "",
    priority: "NORMAL",
  });

  const loadInbox = async () => {
    setLoading(true);
    try {
      const { data } = await customFetch.get("/notifications?limit=50");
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
        setPrefs((prev) => ({ ...prev, ...data.preferences }));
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

  const handleMarkRead = async (id) => {
    try {
      await customFetch.patch(`/notifications/${id}/read`);
      loadInbox();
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
      if (data?.preferences) setPrefs((prev) => ({ ...prev, ...data.preferences }));
      toast.success("Notification preferences saved");
    } catch (err) {
      toast.error(err?.response?.data?.msg || "Failed to save preferences");
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleCreateTemplate = async (e) => {
    e.preventDefault();
    if (!newTpl.name.trim() || !newTpl.title_template.trim() || !newTpl.message_template.trim()) {
      toast.error("Name, title, and message template are required");
      return;
    }
    try {
      await customFetch.post("/notifications/templates", newTpl);
      setNewTpl({
        name: "",
        category: "PLACEMENT",
        title_template: "",
        message_template: "",
        priority: "NORMAL",
      });
      toast.success("Template created");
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

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <FiBell className="text-indigo-600" /> Notifications Center
          </h1>
          <p className="text-slate-500">
            Manage your alerts across In-App, Email, SMS, WhatsApp, and Push channels.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {["inbox", "preferences", ...(canManageTemplates ? ["templates"] : [])].map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1.5 rounded-xl font-bold capitalize border transition ${
                activeTab === tab
                  ? "bg-indigo-600 text-white border-indigo-600"
                  : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
              }`}
            >
              {tab === "inbox" ? `Inbox (${unreadCount})` : tab}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "inbox" && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-bold text-sm text-slate-800">Recent Notifications</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadInbox}
                className="px-3 py-1.5 rounded-lg border border-slate-300 font-semibold inline-flex items-center gap-1"
              >
                <FiRefreshCw /> Refresh
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold inline-flex items-center gap-1"
                >
                  <FiCheck /> Mark all read
                </button>
              )}
            </div>
          </div>

          {loading ? (
            <div className="py-8 text-center text-slate-500">Loading notifications...</div>
          ) : notifications.length === 0 ? (
            <div className="py-8 text-center text-slate-500">No notifications yet.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {notifications.map((n) => (
                <div
                  key={n._id}
                  className={`py-3 flex items-start justify-between gap-3 ${!n.is_read ? "bg-indigo-50/40 px-3 rounded-xl" : ""}`}
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {n.title}{" "}
                      <span className="ml-2 px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600">
                        {n.channel || "IN_APP"}
                      </span>
                    </div>
                    <p className="text-slate-600 mt-0.5">{n.message}</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {n.createdAt ? new Date(n.createdAt).toLocaleString() : ""}
                    </p>
                  </div>
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n._id)}
                      className="px-2.5 py-1 rounded-lg border border-indigo-200 text-indigo-700 font-bold shrink-0"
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

      {activeTab === "preferences" && (
        <form onSubmit={handleSavePrefs} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <h2 className="font-bold text-sm text-slate-900 flex items-center gap-2">
            <FiSliders className="text-indigo-600" /> Channel Preferences
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[
              { key: "in_app_enabled", label: "In-App Notifications" },
              { key: "email_enabled", label: "Email Notifications" },
              { key: "sms_enabled", label: "SMS Notifications" },
              { key: "whatsapp_enabled", label: "WhatsApp Notifications" },
              { key: "push_enabled", label: "Push Notifications" },
              { key: "reminders_enabled", label: "Scheduled Drive & Test Reminders" },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between p-3 rounded-xl border border-slate-200 cursor-pointer"
              >
                <span className="font-semibold text-slate-800">{item.label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(prefs[item.key])}
                  onChange={(e) => setPrefs((p) => ({ ...p, [item.key]: e.target.checked }))}
                  className="w-4 h-4 accent-indigo-600"
                />
              </label>
            ))}
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Mobile Number (for SMS / WhatsApp)
            </label>
            <input
              type="text"
              placeholder="+91 98765 43210"
              value={prefs.phone_number || ""}
              onChange={(e) => setPrefs((p) => ({ ...p, phone_number: e.target.value }))}
              className="w-full sm:w-80 px-3 py-2 rounded-xl border border-slate-300"
            />
          </div>

          <button
            type="submit"
            disabled={savingPrefs}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 disabled:opacity-50"
          >
            {savingPrefs ? "Saving..." : "Save Preferences"}
          </button>
        </form>
      )}

      {activeTab === "templates" && canManageTemplates && (
        <div className="space-y-4">
          <form onSubmit={handleCreateTemplate} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <FiPlus className="text-indigo-600" /> Create Notification Template
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="Template Name"
                value={newTpl.name}
                onChange={(e) => setNewTpl((t) => ({ ...t, name: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
              <input
                type="text"
                placeholder="Category (e.g. PLACEMENT, TRAINING)"
                value={newTpl.category}
                onChange={(e) => setNewTpl((t) => ({ ...t, category: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300"
              />
              <select
                value={newTpl.priority}
                onChange={(e) => setNewTpl((t) => ({ ...t, priority: e.target.value }))}
                className="px-3 py-2 rounded-xl border border-slate-300 bg-white"
              >
                <option value="LOW">LOW</option>
                <option value="NORMAL">NORMAL</option>
                <option value="HIGH">HIGH</option>
                <option value="CRITICAL">CRITICAL</option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Title Template"
              value={newTpl.title_template}
              onChange={(e) => setNewTpl((t) => ({ ...t, title_template: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <textarea
              rows={3}
              placeholder="Message Template"
              value={newTpl.message_template}
              onChange={(e) => setNewTpl((t) => ({ ...t, message_template: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold">
              Save Template
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
            <h3 className="font-bold text-sm text-slate-900">Saved Templates</h3>
            {templates.length === 0 ? (
              <div className="text-slate-500 py-4">No custom templates created yet.</div>
            ) : (
              templates.map((tpl) => (
                <div key={tpl._id} className="border border-slate-200 rounded-xl p-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-900">
                      {tpl.name} <span className="text-slate-400">({tpl.category} • {tpl.priority})</span>
                    </div>
                    <div className="font-semibold text-slate-700 mt-0.5">{tpl.title_template}</div>
                    <div className="text-slate-500 mt-0.5">{tpl.message_template}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteTemplate(tpl._id)}
                    className="p-2 rounded-lg text-rose-600 hover:bg-rose-50"
                    title="Delete template"
                  >
                    <FiTrash2 />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
