function getTimeZoneOffsetMs(dateUtc, timeZone) {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = {};
  for (const part of dtf.formatToParts(dateUtc)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  const hour = parts.hour === "24" ? "00" : parts.hour;
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - dateUtc.getTime();
}

export function zonedDateTimeToUtcDate(dateInput, timeHHmm = "00:00", timeZone = "Asia/Kolkata") {
  const dateStr =
    dateInput instanceof Date
      ? dateInput.toISOString().slice(0, 10)
      : String(dateInput || "").slice(0, 10);
  const dateMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) return null;

  const timeMatch = String(timeHHmm || "00:00").trim().match(/^(\d{2}):(\d{2})$/);
  const hour = timeMatch ? Number(timeMatch[1]) : 0;
  const minute = timeMatch ? Number(timeMatch[2]) : 0;

  const naiveUtcMs = Date.UTC(
    Number(dateMatch[1]),
    Number(dateMatch[2]) - 1,
    Number(dateMatch[3]),
    hour,
    minute,
    0,
  );
  const tz = String(timeZone || "Asia/Kolkata").trim() || "Asia/Kolkata";
  const guess = new Date(naiveUtcMs);
  const offset1 = getTimeZoneOffsetMs(guess, tz);
  const adjusted = new Date(naiveUtcMs - offset1);
  const offset2 = getTimeZoneOffsetMs(adjusted, tz);
  return offset2 !== offset1 ? new Date(naiveUtcMs - offset2) : adjusted;
}

function formatIcsUtc(dateVal) {
  const dt = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function escapeIcsText(val) {
  return String(val || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

export function buildIcsCalendar(events = [], calendarName = "Placement Drives") {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TheSpotCampus//PlacementDriveCalendar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  const stamp = formatIcsUtc(new Date());
  for (const ev of events) {
    const startStr = formatIcsUtc(ev.start_at);
    const endStr = formatIcsUtc(ev.end_at || ev.start_at);
    if (!startStr || !endStr) continue;

    const uid = ev.ics_uid || `${ev.event_id || ev.drive_id}@thespotcampus`;
    const icsStatus = ev.status === "CANCELLED" ? "CANCELLED" : "CONFIRMED";

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${escapeIcsText(uid)}`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART:${startStr}`);
    lines.push(`DTEND:${endStr}`);
    lines.push(`SUMMARY:${escapeIcsText(ev.title || "Placement Drive")}`);
    if (ev.description) lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    if (ev.location_text) lines.push(`LOCATION:${escapeIcsText(ev.location_text)}`);
    if (ev.meeting_url) lines.push(`URL:${escapeIcsText(ev.meeting_url)}`);
    lines.push(`STATUS:${icsStatus}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
