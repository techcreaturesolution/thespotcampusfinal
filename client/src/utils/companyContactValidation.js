export const COMPANY_CONTACT_TYPES = [
  "Recruiter",
  "HR",
  "Hiring Manager",
  "Talent Acquisition",
  "Company Admin",
  "Placement Coordinator",
  "Technical Contact",
  "Business Contact",
  "Other",
];

export const COMPANY_CONTACT_STATUSES = [
  "Active",
  "Inactive",
  "Archived",
];

export const COMPANY_CONTACT_COMM_METHODS = [
  "Email",
  "Phone",
  "Both",
];

export const validateCompanyContactForm = (form = {}) => {
  const errors = {};
  const firstName = String(form.first_name || "").trim();
  const lastName = String(form.last_name || "").trim();
  const email = String(form.email || "").trim();
  const phoneDigits = String(form.phone || "").replace(/\D/g, "");

  if (!firstName || firstName.length > 60) {
    errors.first_name = "First name is required (max 60 characters).";
  }
  if (!lastName || lastName.length > 60) {
    errors.last_name = "Last name is required (max 60 characters).";
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = "A valid official email address is required.";
  }
  if (form.alternate_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(form.alternate_email).trim())) {
    errors.alternate_email = "Alternate email format is invalid.";
  }
  if (!phoneDigits || phoneDigits.length < 7 || phoneDigits.length > 15) {
    errors.phone = "Valid phone number (7 to 15 digits) is required.";
  }
  if (form.contact_type && !COMPANY_CONTACT_TYPES.includes(form.contact_type)) {
    errors.contact_type = "Invalid contact type.";
  }
  if (
    form.preferred_communication_method &&
    !COMPANY_CONTACT_COMM_METHODS.includes(form.preferred_communication_method)
  ) {
    errors.preferred_communication_method = "Invalid communication preference.";
  }
  return errors;
};
