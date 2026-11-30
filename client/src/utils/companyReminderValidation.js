export const REMINDER_STATUS_TABS = [
  { key: "", label: "All" },
  { key: "UPCOMING", label: "Upcoming" },
  { key: "OVERDUE", label: "Overdue" },
  { key: "COMPLETED", label: "Completed" },
  { key: "CANCELLED", label: "Cancelled" },
];

export const REMINDER_NOTIFICATION_OFFSETS = [
  { value: 0, label: "At due time" },
  { value: 15, label: "15 minutes before" },
  { value: 30, label: "30 minutes before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

export const REMINDER_CHANNELS = [
  { value: "BOTH", label: "In-App + Email" },
  { value: "IN_APP", label: "In-App only" },
  { value: "EMAIL", label: "Email only" },
];

export const REMINDER_TARGET_TYPE_OPTIONS = [
  { value: "COMPANY", label: "Company" },
  { value: "CONTACT", label: "Company Contact" },
  { value: "RECRUITER", label: "Company Recruiter" },
];

export const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Singapore",
  "Asia/Dubai",
  "Australia/Sydney",
];

export const getBrowserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

export const isValidIanaTimeZone = (timezone) => {
  if (typeof timezone !== "string" || !timezone.trim()) return false;
  try {
    Intl.DateTimeFormat("en-US", { timeZone: timezone.trim() });
    return true;
  } catch {
    return false;
  }
};

const getTimeZoneParts = (date, timezone) => {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour === "24" ? 0 : map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
};

/**
 * Converts wall-clock date (YYYY-MM-DD) and time (HH:mm) in a target IANA timezone
 * into a canonical UTC ISO-8601 timestamp cleanly across DST transitions.
 */
export const zonedDateTimeToUtcIso = (dateStr, timeStr, timezone = "UTC") => {
  if (!dateStr || !timeStr || !isValidIanaTimeZone(timezone)) return null;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr).trim());
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(String(timeStr).trim());
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;

  const desiredUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guessMs = desiredUtcMs;

  for (let i = 0; i < 3; i += 1) {
    const actual = getTimeZoneParts(new Date(guessMs), timezone);
    const observedMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      0,
      0,
    );
    const diff = desiredUtcMs - observedMs;
    if (diff === 0) break;
    guessMs += diff;
  }

  return new Date(guessMs).toISOString();
};

export const utcIsoToZonedInputs = (isoStr, timezone = "UTC") => {
  if (!isoStr) return { date: "", time: "" };
  const dateObj = new Date(isoStr);
  if (Number.isNaN(dateObj.getTime())) return { date: "", time: "" };
  const tz = isValidIanaTimeZone(timezone) ? timezone : "UTC";
  const parts = getTimeZoneParts(dateObj, tz);
  const pad = (n) => String(n).padStart(2, "0");
  return {
    date: `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`,
    time: `${pad(parts.hour)}:${pad(parts.minute)}`,
  };
};

export const formatDueDateInTimezone = (isoStr, timezone = "UTC") => {
  if (!isoStr) return "—";
  const dateObj = new Date(isoStr);
  if (Number.isNaN(dateObj.getTime())) return "—";
  const tz = isValidIanaTimeZone(timezone) ? timezone : "UTC";
  try {
    return `${new Intl.DateTimeFormat("en-IN", {
      timeZone: tz,
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(dateObj)} (${tz})`;
  } catch {
    return dateObj.toISOString();
  }
};

export const isReminderOverdue = (reminder, now = new Date()) => {
  if (!reminder || reminder.status !== "PENDING" || !reminder.due_at) return false;
  const dueMs = new Date(reminder.due_at).getTime();
  return !Number.isNaN(dueMs) && dueMs < now.getTime();
};

export const validateReminderForm = (values, now = new Date()) => {
  const errors = {};
  const title = typeof values?.title === "string" ? values.title.trim() : "";
  if (!title) errors.title = "Reminder title is required.";
  else if (title.length > 200) errors.title = "Title must be at most 200 characters.";

  const timezone = values?.timezone || getBrowserTimeZone();
  if (!isValidIanaTimeZone(timezone)) {
    errors.timezone = "Please select a valid IANA timezone.";
  }

  let dueAtIso = values?.due_at || "";
  if (!dueAtIso && values?.dueDate && values?.dueTime) {
    dueAtIso = zonedDateTimeToUtcIso(values.dueDate, values.dueTime, timezone);
  }

  if (!dueAtIso) {
    errors.dueDate = "Valid follow-up date and time are required.";
  } else {
    const parsed = new Date(dueAtIso);
    if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= now.getTime()) {
      errors.dueDate = "Follow-up due date and time must be in the future.";
    }
  }

  const offset = Number(values?.notify_before_minutes ?? 30);
  if (!Number.isInteger(offset) || offset < 0 || offset > 10080) {
    errors.notify_before_minutes = "Select a valid notification lead time.";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    dueAtIso,
    timezone,
  };
};
