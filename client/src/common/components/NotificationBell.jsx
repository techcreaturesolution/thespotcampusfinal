import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { io as socketIOClient } from "socket.io-client";
import { toast } from "react-toastify";
import {
  FiAward,
  FiBell,
  FiBriefcase,
  FiCalendar,
  FiCheckCircle,
  FiClock,
  FiCpu,
  FiExternalLink,
  FiVideo,
  FiZap,
} from "react-icons/fi";
import customFetch from "../../utils/customFetch";

const CATEGORY_META = {
  PLACEMENT: { icon: FiBriefcase, bg: "bg-indigo-100 text-indigo-700", bar: "border-l-indigo-500" },
  DRIVE: { icon: FiCalendar, bg: "bg-sky-100 text-sky-700", bar: "border-l-sky-500" },
  INTERVIEW: { icon: FiVideo, bg: "bg-violet-100 text-violet-700", bar: "border-l-violet-500" },
  OFFER: { icon: FiAward, bg: "bg-emerald-100 text-emerald-700", bar: "border-l-emerald-500" },
  TEST: { icon: FiCpu, bg: "bg-amber-100 text-amber-700", bar: "border-l-amber-500" },
  TRAINING: { icon: FiZap, bg: "bg-teal-100 text-teal-700", bar: "border-l-teal-500" },
  GENERAL: { icon: FiBell, bg: "bg-slate-100 text-slate-700", bar: "border-l-slate-400" },
};

function formatRelativeTime(dateInput) {
  if (!dateInput) return "";
  const diffMs = Date.now() - new Date(dateInput).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(dateInput).toLocaleDateString();
}

const NotificationBell = ({ userId = null }) => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchNotifications = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await customFetch.get("/notifications?limit=20");
      setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
      setUnreadCount(Number(data?.unread_count || 0));
    } catch {
      setError("Unable to load notifications.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    customFetch
      .get("/notifications/unread-count")
      .then((res) => setUnreadCount(Number(res.data?.unread_count || 0)))
      .catch(() => {});
  }, []);

  // Real-time Socket.IO Push Notification listener
  useEffect(() => {
    let resolvedUserId = userId;
    if (!resolvedUserId) {
      try {
        const token = localStorage.getItem("token");
        if (token && token.includes(".")) {
          const payload = JSON.parse(atob(token.split(".")[1]));
          resolvedUserId = payload?.userId || null;
        }
      } catch {
        resolvedUserId = null;
      }
    }
    if (!resolvedUserId) return undefined;

    const socketOrigin = (
      import.meta.env.VITE_API_BASE_URL || window.location.origin
    ).replace(/\/api\/?$/, "");

    const socket = socketIOClient(socketOrigin, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      reconnectionAttempts: 5,
      reconnectionDelay: 3000,
    });

    socket.on("connect_error", () => {
      // Suppress transient connection errors during backend restarts
    });

    socket.on("connect", () => {
      socket.emit("join-notifications", { userId: resolvedUserId });
    });

    socket.on("notification:new", (payload) => {
      if (!payload) return;
      setUnreadCount((c) => c + 1);
      setNotifications((prev) => [payload, ...prev].slice(0, 20));
      toast.info(
        <div className="space-y-0.5">
          <div className="text-xs font-extrabold text-slate-900">{payload.title}</div>
          <div className="text-[11px] text-slate-600 line-clamp-2">{payload.message}</div>
        </div>,
        { icon: "🔔" },
      );
      if (typeof window !== "undefined" && "Notification" in window && window.Notification.permission === "granted") {
        try {
          new window.Notification(payload.title || "TheSpot Campus", {
            body: payload.message || "",
          });
        } catch {
          // ignore browser notification error
        }
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [userId]);

  const handleToggle = () => {
    const next = !open;
    setOpen(next);
    if (next) {
      fetchNotifications();
    }
  };

  const handleMarkRead = async (notification) => {
    if (!notification?._id) return;
    if (!notification.is_read) {
      try {
        await customFetch.patch(`/notifications/${notification._id}/read`);
        setNotifications((prev) =>
          prev.map((n) => (n._id === notification._id ? { ...n, is_read: true } : n)),
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        // Non-fatal
      }
    }
    if (notification.deep_link) {
      setOpen(false);
      navigate(notification.deep_link);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await customFetch.post("/notifications/read-all");
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      // Non-fatal
    }
  };

  const filteredNotifications = useMemo(() => {
    if (filter === "UNREAD") return notifications.filter((n) => !n.is_read);
    if (filter === "HIGH") {
      return notifications.filter((n) => ["HIGH", "CRITICAL"].includes(n.priority));
    }
    return notifications;
  }, [notifications, filter]);

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Notifications"
        onClick={handleToggle}
        className={`relative p-2.5 rounded-xl border transition-all ${
          unreadCount > 0
            ? "border-indigo-200 bg-indigo-50/60 text-[#3730a3] hover:bg-indigo-100/70 shadow-xs"
            : "border-slate-200 bg-white hover:bg-slate-50 text-slate-600"
        }`}
      >
        <FiBell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-[20px] px-1 rounded-full bg-gradient-to-r from-rose-500 to-pink-600 text-white text-[10px] font-black flex items-center justify-center shadow-sm ring-2 ring-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2.5 w-80 sm:w-[400px] rounded-2xl bg-white shadow-2xl border border-slate-200/90 z-50 overflow-hidden">
          <div className="px-4 py-3.5 bg-gradient-to-r from-[#3730a3] via-indigo-700 to-violet-700 text-white flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-extrabold tracking-wide uppercase">
                Live Alerts
              </span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10px] font-bold">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                onClick={handleMarkAllRead}
                className="text-[11px] font-bold text-indigo-100 hover:text-white inline-flex items-center gap-1"
              >
                <FiCheckCircle className="w-3.5 h-3.5" /> Mark all read
              </button>
            )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close notifications"
                className="p-1 rounded-lg text-indigo-100 hover:text-white hover:bg-white/10 transition-colors"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center gap-1.5">
            {[
              { id: "ALL", label: "All" },
              { id: "UNREAD", label: "Unread" },
              { id: "HIGH", label: "Priority" },
            ].map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setFilter(chip.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                  filter === chip.id
                    ? "bg-[#3730a3] text-white shadow-xs"
                    : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
            {loading ? (
              <div className="p-6 text-center text-xs text-slate-500">
                Loading notifications...
              </div>
            ) : error ? (
              <div className="p-4 text-xs font-semibold text-rose-600">{error}</div>
            ) : filteredNotifications.length === 0 ? (
              <div className="p-8 text-center space-y-1.5">
                <FiBell className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-xs font-semibold text-slate-500">
                  No notifications in this view.
                </p>
              </div>
            ) : (
              filteredNotifications.map((n) => {
                const catKey = String(n.category || "GENERAL").toUpperCase();
                const meta = CATEGORY_META[catKey] || CATEGORY_META.GENERAL;
                const Icon = meta.icon;
                return (
                  <button
                    key={n._id}
                    type="button"
                    onClick={() => handleMarkRead(n)}
                    className={`w-full text-left px-4 py-3 hover:bg-slate-50/90 transition flex items-start gap-3 border-l-4 ${meta.bar} ${
                      n.is_read ? "bg-white opacity-85" : "bg-indigo-50/35"
                    }`}
                  >
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${meta.bg}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-extrabold text-slate-900 truncate">
                          {n.title}
                        </p>
                        <span className="text-[10px] font-medium text-slate-400 shrink-0 inline-flex items-center gap-0.5">
                          <FiClock className="w-2.5 h-2.5" />
                          {formatRelativeTime(n.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 line-clamp-2 mt-0.5">
                        {n.message}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {catKey}
                        </span>
                        {["HIGH", "CRITICAL"].includes(n.priority) && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                            {n.priority}
                          </span>
                        )}
                        {n.deep_link && (
                          <span className="text-[10px] font-bold text-[#3730a3] inline-flex items-center gap-0.5 ml-auto">
                            Open <FiExternalLink className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate("/dashboard/notifications");
              }}
              className="w-full text-center text-xs font-extrabold text-[#3730a3] hover:underline"
            >
              Open Notification Center →
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
