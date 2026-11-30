export const ACTIVITY_CATEGORIES = [
  { value: "", label: "All Categories" },
  { value: "COMPANY", label: "Company Profile" },
  { value: "CONTACT", label: "Contacts" },
  { value: "RECRUITER", label: "Recruiters" },
  { value: "PRIMARY_RECRUITER", label: "Primary Recruiter" },
  { value: "INVITATION", label: "Invitations" },
  { value: "REMINDER", label: "Reminders" },
  { value: "HIRING_HISTORY", label: "Hiring History" },
];

export const CATEGORY_BADGES = {
  COMPANY: "bg-indigo-50 text-[#3730a3] border-indigo-200",
  CONTACT: "bg-sky-50 text-sky-700 border-sky-200",
  RECRUITER: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PRIMARY_RECRUITER: "bg-amber-50 text-amber-800 border-amber-200",
  INVITATION: "bg-purple-50 text-purple-700 border-purple-200",
  REMINDER: "bg-rose-50 text-rose-700 border-rose-200",
  HIRING_HISTORY: "bg-teal-50 text-teal-800 border-teal-200",
  OTHER: "bg-slate-100 text-slate-600 border-slate-200",
};

export const formatCompanyActivityMessage = (item) => {
  if (!item) return "";
  const actorName = item.actor?.name || item.actor?.role || "User";
  const cur = item.metadata?.current || {};
  const prev = item.metadata?.previous || {};

  switch (item.event_type) {
    case "CREATE_COMPANY_MASTER":
      return `${actorName} registered company profile${cur.company_name ? ` (${cur.company_name})` : ""}.`;
    case "UPDATE_COMPANY_MASTER":
      return `${actorName} updated company details${item.metadata?.changed_fields?.length ? `: ${item.metadata.changed_fields.join(", ")}` : ""}.`;
    case "UPDATE_COMPANY_STATUS":
      return `${actorName} changed company lifecycle status${prev.lifecycle_status ? ` from ${prev.lifecycle_status}` : ""}${cur.lifecycle_status ? ` to ${cur.lifecycle_status}` : ""}.`;
    case "ARCHIVE_COMPANY_MASTER":
      return `${actorName} archived this company profile.`;
    case "REMOVE_COMPANY_LOGO":
      return `${actorName} removed the company logo.`;
    case "CONTACT_CREATED":
      return `${actorName} added a ${cur.contact_type || "company"} contact${cur.is_primary ? " as Primary Contact" : ""}.`;
    case "CONTACT_UPDATED":
      return `${actorName} updated company contact details.`;
    case "CONTACT_STATUS_CHANGED":
      return `${actorName} changed contact status${cur.status ? ` to ${cur.status}` : ""}.`;
    case "CONTACT_ARCHIVED":
      return `${actorName} archived a company contact.`;
    case "CONTACT_PRIMARY_CHANGED":
      return `${actorName} updated the primary company contact.`;
    case "CONTACT_LINKED_TO_USER":
      return `${actorName} linked a company contact to a user account.`;
    case "CONTACT_UNLINKED_FROM_USER":
      return `${actorName} unlinked a user account from a company contact.`;
    case "RECRUITER_CREATED":
      return `${actorName} associated a ${cur.recruiter_role || "Recruiter"} with the company${cur.is_primary ? " (Primary)" : ""}.`;
    case "RECRUITER_UPDATED":
      return `${actorName} updated recruiter metadata.`;
    case "RECRUITER_ROLE_CHANGED":
      return `${actorName} changed recruiter role${prev.recruiter_role ? ` from ${prev.recruiter_role}` : ""}${cur.recruiter_role ? ` to ${cur.recruiter_role}` : ""}.`;
    case "RECRUITER_STATUS_CHANGED":
      return `${actorName} changed recruiter status${cur.status ? ` to ${cur.status}` : ""}.`;
    case "RECRUITER_REACTIVATED":
      return `${actorName} reactivated recruiter access.`;
    case "RECRUITER_REMOVED":
      return `${actorName} removed recruiter access from this company.`;
    case "RECRUITER_PRIMARY_CHANGED":
    case "PRIMARY_RECRUITER_CHANGED":
      return `${actorName} reassigned primary recruiter ownership${cur.reason ? ` (${cur.reason})` : ""}.`;
    case "PRIMARY_RECRUITER_ASSIGNED":
      return `${actorName} assigned the primary recruiter${cur.reason ? ` (${cur.reason})` : ""}.`;
    case "PRIMARY_RECRUITER_UNASSIGNED":
      return `${actorName} unassigned the primary recruiter${cur.reason ? ` (${cur.reason})` : ""}.`;
    case "RECRUITER_INVITED":
      return `${actorName} invited a ${cur.recruiter_role || "Recruiter"} to join the team.`;
    case "RECRUITER_INVITATION_ACCEPTED":
      return `${actorName} accepted a recruiter invitation (${cur.recruiter_role || "Recruiter"}).`;
    case "RECRUITER_INVITATION_REVOKED":
      return `${actorName} revoked a pending recruiter invitation.`;
    case "REMINDER_CREATED":
      return `${actorName} scheduled a follow-up reminder${cur.title ? ` (${cur.title})` : ""}.`;
    case "REMINDER_COMPLETED":
      return `${actorName} completed follow-up reminder${cur.title ? ` (${cur.title})` : ""}.`;
    case "REMINDER_CANCELLED":
      return `${actorName} cancelled follow-up reminder${cur.title ? ` (${cur.title})` : ""}${cur.reason ? ` — ${cur.reason}` : ""}.`;
    case "REMINDER_RESCHEDULED":
      return `${actorName} rescheduled follow-up reminder${cur.title ? ` (${cur.title})` : ""}.`;
    case "REMINDER_REASSIGNED":
      return `${actorName} reassigned follow-up reminder${cur.title ? ` (${cur.title})` : ""}.`;
    case "HIRING_HISTORY_RECORDED":
    case "HIRING_HISTORY_FINALIZED":
      return `${actorName} finalized hiring history${cur.role_title ? ` for ${cur.role_title}` : ""}${cur.outcome ? ` (${cur.outcome})` : ""}.`;
    case "HIRING_HISTORY_CORRECTED":
      return `${actorName} applied an audited correction to hiring history${cur.role_title ? ` (${cur.role_title})` : ""}${cur.reason ? ` — ${cur.reason}` : ""}.`;
    case "HIRING_HISTORY_ARCHIVED":
      return `${actorName} archived a hiring history record${cur.reason ? ` (${cur.reason})` : ""}.`;
    case "COMPANY_ACTIVATED":
      return `${actorName} activated company${cur.reason ? ` — ${cur.reason}` : ""}.`;
    case "COMPANY_DEACTIVATED":
      return `${actorName} deactivated company${cur.reason ? ` — ${cur.reason}` : ""}.`;
    case "COMPANY_SUSPENDED":
      return `${actorName} suspended company${cur.reason ? ` — ${cur.reason}` : ""}.`;
    case "COMPANY_ARCHIVED":
      return `${actorName} archived company${cur.reason ? ` — ${cur.reason}` : ""}.`;
    case "COMPANY_RESTORED":
      return `${actorName} restored archived company to Inactive${cur.reason ? ` — ${cur.reason}` : ""}.`;
    default:
      return item.title || item.event_type || "Company activity recorded.";
  }
};
