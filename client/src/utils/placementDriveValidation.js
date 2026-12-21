export const PLACEMENT_DRIVE_TYPE_OPTIONS = [
  { value: "ON_CAMPUS", label: "On-Campus Drive" },
  { value: "OFF_CAMPUS", label: "Off-Campus Drive" },
  { value: "VIRTUAL", label: "Virtual Drive" },
  { value: "POOL", label: "Pool Drive" },
];

export const PLACEMENT_DRIVE_MODE_OPTIONS = [
  { value: "PHYSICAL", label: "Physical (In-Person)" },
  { value: "VIRTUAL", label: "Virtual (Online)" },
  { value: "HYBRID", label: "Hybrid" },
];

export const COMMON_TIMEZONES = [
  "Asia/Kolkata",
  "UTC",
  "Asia/Dubai",
  "Asia/Singapore",
  "Europe/London",
  "America/New_York",
];

export function canCreatePlacementDrive(role) {
  return ["TPO", "TPO / Placement Officer", "Placement Officer"].includes(role);
}

export function validatePlacementDriveForm(form = {}) {
  const fieldErrors = {};

  const name = typeof form.name === "string" ? form.name.trim() : "";
  if (name.length < 3 || name.length > 160) {
    fieldErrors.name = "Drive name must be between 3 and 160 characters";
  }

  const driveCode = typeof form.drive_code === "string" ? form.drive_code.trim().toUpperCase() : "";
  if (driveCode && !/^[A-Z0-9_-]{2,40}$/.test(driveCode)) {
    fieldErrors.drive_code = "Code must be 2-40 chars (A-Z, 0-9, -, _)";
  }

  if (!form.drive_type) {
    fieldErrors.drive_type = "Drive type is required";
  }

  if (!form.company_id) {
    fieldErrors.company_id = "Company selection is required";
  }

  if (!form.start_date) {
    fieldErrors.start_date = "Start date is required";
  }
  if (!form.end_date) {
    fieldErrors.end_date = "End date is required";
  }
  if (form.start_date && form.end_date && form.end_date < form.start_date) {
    fieldErrors.end_date = "End date cannot be before start date";
  }

  if (!form.start_time) {
    fieldErrors.start_time = "Start time is required";
  }
  if (!form.end_time) {
    fieldErrors.end_time = "End time is required";
  }
  if (
    form.start_date &&
    form.end_date &&
    form.start_date === form.end_date &&
    form.start_time &&
    form.end_time &&
    form.end_time <= form.start_time
  ) {
    fieldErrors.end_time = "End time must be after start time";
  }

  if (!form.timezone || !String(form.timezone).trim()) {
    fieldErrors.timezone = "Timezone is required";
  }

  if (!form.mode) {
    fieldErrors.mode = "Mode is required";
  } else if (form.drive_type === "VIRTUAL" && form.mode === "PHYSICAL") {
    fieldErrors.mode = "Virtual drive cannot use Physical mode";
  } else if (form.drive_type === "ON_CAMPUS" && form.mode === "VIRTUAL") {
    fieldErrors.mode = "On-campus drive requires Physical or Hybrid mode";
  }

  if (form.mode === "PHYSICAL" || form.mode === "HYBRID") {
    const hasVenue = Boolean(form.venue?.trim() || form.address?.trim());
    if (!hasVenue) {
      fieldErrors.venue = "Venue or address is required for Physical/Hybrid mode";
    }
  }

  if (form.mode === "VIRTUAL" || form.mode === "HYBRID") {
    const link = form.meeting_link?.trim() || "";
    if (!/^https?:\/\/.+/i.test(link)) {
      fieldErrors.meeting_link = "Valid http/https meeting link is required";
    }
    const assessLink = form.assessment_link?.trim() || "";
    if (assessLink && !/^https?:\/\/.+/i.test(assessLink)) {
      fieldErrors.assessment_link = "Assessment link must be a valid http/https URL";
    }
  }

  if (
    form.registration_deadline &&
    form.end_date &&
    form.registration_deadline > form.end_date
  ) {
    fieldErrors.registration_deadline = "Registration deadline cannot be after end date";
  }

  if (
    form.maximum_candidates !== undefined &&
    form.maximum_candidates !== null &&
    String(form.maximum_candidates).trim() !== ""
  ) {
    const cap = Number(form.maximum_candidates);
    if (!Number.isInteger(cap) || cap < 1 || cap > 50000) {
      fieldErrors.maximum_candidates = "Capacity must be an integer between 1 and 50000";
    }
  }

  const firstError = Object.values(fieldErrors)[0] || null;
  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    error: firstError,
  };
}

export function buildPlacementDrivePayload(form = {}) {
  const payload = {
    name: String(form.name || "").trim(),
    description: String(form.description || "").trim(),
    drive_type: form.drive_type,
    company_id: form.company_id,
    start_date: form.start_date,
    end_date: form.end_date,
    start_time: form.start_time,
    end_time: form.end_time,
    timezone: String(form.timezone || "Asia/Kolkata").trim(),
    mode: form.mode,
    location: {
      venue: String(form.venue || "").trim(),
      address: String(form.address || "").trim(),
      city: String(form.city || "").trim(),
      state: String(form.state || "").trim(),
    },
    meeting_link: String(form.meeting_link || "").trim(),
    virtual_platform: String(form.virtual_platform || "").trim(),
    assessment_link: String(form.assessment_link || "").trim(),
    joining_instructions: String(form.joining_instructions || "").trim(),
  };

  if (form.registration_deadline && String(form.registration_deadline).trim()) {
    payload.registration_deadline = String(form.registration_deadline).trim();
  }

  if (form.drive_code && String(form.drive_code).trim()) {
    payload.drive_code = String(form.drive_code).trim().toUpperCase();
  }
  const primaryJobId = form.job_id && String(form.job_id).trim() ? String(form.job_id).trim() : null;
  const mergedJobIds = [
    ...new Set([
      ...(primaryJobId ? [primaryJobId] : []),
      ...(Array.isArray(form.job_ids) ? form.job_ids.filter(Boolean).map(String) : []),
    ]),
  ];
  payload.job_id = primaryJobId || mergedJobIds[0] || null;
  payload.job_ids = mergedJobIds;
  if (typeof form.recruitment_stages_text === "string" && form.recruitment_stages_text.trim()) {
    payload.recruitment_stages = form.recruitment_stages_text
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (
    form.maximum_candidates !== undefined &&
    form.maximum_candidates !== null &&
    String(form.maximum_candidates).trim() !== ""
  ) {
    payload.maximum_candidates = Number(form.maximum_candidates);
  }

  return payload;
}

export function filterJobsByCompany(jobs = [], companyId = "") {
  if (!Array.isArray(jobs)) return [];
  if (!companyId) return jobs;
  return jobs.filter((j) => {
    const jComp = typeof j?.job_company_id === "object" ? j.job_company_id?._id : j?.job_company_id;
    return !jComp || String(jComp) === String(companyId);
  });
}

export function getStudentDriveRegistrationAction(drive = {}) {
  const regStatus = drive?.my_registration?.status || null;
  if (drive?.status === "CANCELLED") {
    return { canRegister: false, canWithdraw: false, label: "Drive Cancelled", tone: "danger" };
  }
  if (drive?.status === "COMPLETED" || drive?.status === "ARCHIVED") {
    return { canRegister: false, canWithdraw: false, label: "Registration Closed", tone: "muted" };
  }
  if (regStatus === "INVITED") {
    if (drive?.registration_deadline_passed) {
      return { canRegister: false, canWithdraw: false, label: "Registration Closed", tone: "muted" };
    }
    return {
      canRegister: true,
      canWithdraw: false,
      label: "Accept Invite & Register",
      tone: "primary",
    };
  }
  if (regStatus === "WITHDRAWN") {
    if (drive?.registration_deadline_passed || drive?.status !== "PUBLISHED") {
      return { canRegister: false, canWithdraw: false, label: "Withdrawn", tone: "muted" };
    }
    return { canRegister: true, canWithdraw: false, label: "Re-register", tone: "primary" };
  }
  if (regStatus) {
    const canWithdraw =
      regStatus === "REGISTERED" &&
      drive?.status === "PUBLISHED" &&
      !drive?.registration_deadline_passed;
    return { canRegister: false, canWithdraw, label: `Status: ${regStatus}`, tone: "success" };
  }
  if (drive?.registration_deadline_passed || drive?.registration_open === false) {
    if (
      drive?.maximum_candidates &&
      (drive?.registration_count || 0) >= drive.maximum_candidates &&
      !drive?.registration_deadline_passed
    ) {
      return { canRegister: false, canWithdraw: false, label: "Capacity Full", tone: "muted" };
    }
    return { canRegister: false, canWithdraw: false, label: "Registration Closed", tone: "muted" };
  }
  return { canRegister: true, canWithdraw: false, label: "Register", tone: "primary" };
}
