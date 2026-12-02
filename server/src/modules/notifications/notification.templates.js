export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const MANDATORY_EVENTS = new Set([
  "DRIVE_CANCELLED",
  "DRIVE_RESCHEDULED",
  "DRIVE_REGISTRATION_CONFIRMED",
  "DRIVE_CANDIDATE_SELECTED",
  "DRIVE_CANDIDATE_REJECTED",
  "DRIVE_CALENDAR_CANCELLED",
  "APPLICATION_SELECTED",
  "APPLICATION_REJECTED",
]);

export function renderDriveNotificationTemplate(eventType, context = {}) {
  const driveName = String(context.driveName || "Placement Drive").trim();
  const jobTitle = String(context.jobTitle || "Opportunity").trim();
  const companyName = String(context.companyName || "").trim();
  const stageName = String(context.stageName || "").trim();
  const newStatus = String(context.newStatus || "").trim();
  const attendanceStatus = String(context.attendanceStatus || "").trim();
  const whenText = String(context.whenText || "").trim();
  const prefix = companyName ? `${companyName} — ${driveName}` : driveName;
  const appTarget = companyName ? `${jobTitle} at ${companyName}` : jobTitle;

  let title = driveName;
  let message = `Update for ${prefix}.`;
  let deepLink = "/dashboard";

  switch (eventType) {
    case "DRIVE_PUBLISHED":
      title = `New Drive Published: ${driveName}`;
      message = `${prefix} is now open for eligible students.${whenText ? ` Schedule: ${whenText}.` : ""}`;
      break;
    case "DRIVE_RESCHEDULED":
      title = `Drive Rescheduled: ${driveName}`;
      message = `${prefix} has been rescheduled.${whenText ? ` New schedule: ${whenText}.` : ""}`;
      break;
    case "DRIVE_UPDATED":
      title = `Drive Updated: ${driveName}`;
      message = `Details for ${prefix} have been updated.`;
      break;
    case "DRIVE_CANCELLED":
      title = `Drive Cancelled: ${driveName}`;
      message = `${prefix} has been cancelled.`;
      break;
    case "DRIVE_INVITATION_SENT":
      title = `Drive Invitation: ${driveName}`;
      message = `You have been invited to ${prefix}. Review details and confirm your registration.`;
      break;
    case "DRIVE_INVITATION_DECLINED":
      title = `Invitation Declined: ${driveName}`;
      message = `A candidate declined the invitation for ${prefix}.`;
      break;
    case "DRIVE_REGISTRATION_CONFIRMED":
      title = `Registration Confirmed: ${driveName}`;
      message = `Your registration for ${prefix} is confirmed.${whenText ? ` Schedule: ${whenText}.` : ""}`;
      break;
    case "DRIVE_REGISTRATION_WITHDRAWN":
      title = `Registration Withdrawn: ${driveName}`;
      message = `Your registration for ${prefix} has been withdrawn.`;
      break;
    case "DRIVE_ATTENDANCE_MARKED":
    case "DRIVE_ATTENDANCE_CORRECTED":
      title = `Attendance ${eventType === "DRIVE_ATTENDANCE_CORRECTED" ? "Updated" : "Recorded"}: ${driveName}`;
      message = `Your attendance for ${prefix} is marked as ${attendanceStatus || "RECORDED"}.`;
      break;
    case "APPLICATION_SUBMITTED":
      title = `Application Submitted: ${jobTitle}`;
      message = `Your application for ${appTarget} has been submitted successfully.`;
      deepLink = "/dashboard/student/apply";
      break;
    case "APPLICATION_NEW_RECEIVED":
      title = `New Application Received: ${jobTitle}`;
      message = `A candidate submitted an application for ${appTarget}.`;
      deepLink = context.recipientRole === "TPO" ? "/dashboard/tpo/applications" : "/dashboard/company/applications";
      break;
    case "APPLICATION_SHORTLISTED":
      title = `Application Shortlisted: ${jobTitle}`;
      message = `Your application for ${appTarget} has been shortlisted.${stageName ? ` Next step: ${stageName}.` : ""}`;
      deepLink = "/dashboard/student/apply";
      break;
    case "APPLICATION_SELECTED":
      title = `Application Selected: ${jobTitle}`;
      message = `Congratulations! You have been selected for ${appTarget}.`;
      deepLink = "/dashboard/student/apply";
      break;
    case "APPLICATION_REJECTED":
      title = `Application Update: ${jobTitle}`;
      message = `Your application for ${appTarget} was not selected for further rounds.`;
      deepLink = "/dashboard/student/apply";
      break;
    case "APPLICATION_STAGE_CHANGED":
      title = `Stage Updated: ${jobTitle}`;
      message = `Your application for ${appTarget} moved to ${stageName || "the next recruitment stage"}.`;
      deepLink = "/dashboard/student/apply";
      break;
    case "APPLICATION_WITHDRAWN":
      title = `Application Withdrawn: ${jobTitle}`;
      message =
        context.recipientRole === "Student"
          ? `Your application for ${appTarget} has been withdrawn.`
          : `A candidate withdrew their application for ${appTarget}.`;
      deepLink =
        context.recipientRole === "Student"
          ? "/dashboard/student/apply"
          : context.recipientRole === "TPO"
            ? "/dashboard/tpo/applications"
            : "/dashboard/company/applications";
      break;
    case "APPLICATION_STATUS_CHANGED":
      title = `Application Status Updated: ${jobTitle}`;
      message = `Your application for ${appTarget} is now ${newStatus || "updated"}.`;
      deepLink = "/dashboard/student/apply";
      break;
    case "DRIVE_STAGE_UPDATED":
      title = `Recruitment Stage Update: ${driveName}`;
      message = `Your recruitment stage for ${prefix} is now ${stageName || "updated"}.`;
      break;
    case "DRIVE_CANDIDATE_SELECTED":
      title = `Congratulations! Selected for ${driveName}`;
      message = `You have been marked SELECTED for ${prefix}${stageName ? ` (${stageName})` : ""}.`;
      break;
    case "DRIVE_CANDIDATE_REJECTED":
      title = `Application Update: ${driveName}`;
      message = `Your status for ${prefix} has been updated to REJECTED${stageName ? ` at ${stageName}` : ""}.`;
      break;
    case "DRIVE_CALENDAR_SYNCED":
    case "DRIVE_CALENDAR_RESCHEDULED":
      title = `Calendar Updated: ${driveName}`;
      message = `Calendar schedule for ${prefix} has been synchronized.${whenText ? ` ${whenText}` : ""}`;
      break;
    case "DRIVE_CALENDAR_CANCELLED":
      title = `Calendar Event Cancelled: ${driveName}`;
      message = `A scheduled calendar event for ${prefix} has been cancelled.`;
      break;
    case "DRIVE_REMINDER":
      title = `Upcoming Reminder: ${driveName}`;
      message = `Reminder for ${prefix}.${whenText ? ` Starts: ${whenText}.` : ""}`;
      break;
    default:
      break;
  }

  const html = `<div style="font-family:sans-serif;line-height:1.5"><h3>${escapeHtml(title)}</h3><p>${escapeHtml(message)}</p></div>`;
  const text = `${title}\n\n${message}`;

  return {
    title: title.slice(0, 200),
    message: message.slice(0, 1000),
    html,
    text,
    isMandatory: MANDATORY_EVENTS.has(eventType),
    deepLink: deepLink !== "/dashboard" ? deepLink : "/placement-drives",
  };
}
