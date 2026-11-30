export const COMPANY_TYPE_OPTIONS = [
  "Private",
  "Public",
  "Government",
  "Startup",
  "Non-profit",
  "Partnership",
  "LLP",
  "Other",
];

export const COMPANY_SIZE_OPTIONS = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-1000",
  "1000+",
];

export const COMPANY_LIFECYCLE_STATUSES = [
  "Active",
  "Inactive",
  "Suspended",
  "Archived",
];

export const isSafeCompanyUrl = (raw) => {
  if (!raw || !String(raw).trim()) return true;
  try {
    const parsed = new URL(String(raw).trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

export const validateCompanyMasterForm = (form = {}, { isCreate = false } = {}) => {
  const errors = {};
  const name = String(form.company_name || "").trim();
  if (!name || name.length < 2) {
    errors.company_name = "Company name must be at least 2 characters.";
  } else if (name.length > 160) {
    errors.company_name = "Company name must not exceed 160 characters.";
  }

  if (isCreate) {
    const email = String(form.company_email || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.company_email = "Valid official company email is required.";
    }
  }

  if (form.company_website && !isSafeCompanyUrl(form.company_website)) {
    errors.company_website = "Website must start with http:// or https://.";
  }

  if (form.founded_year !== "" && form.founded_year !== null && form.founded_year !== undefined) {
    const y = Number(form.founded_year);
    const maxYear = new Date().getFullYear();
    if (!Number.isInteger(y) || y < 1800 || y > maxYear) {
      errors.founded_year = `Founded year must be between 1800 and ${maxYear}.`;
    }
  }

  if (form.company_type && !COMPANY_TYPE_OPTIONS.includes(form.company_type)) {
    errors.company_type = "Invalid company type.";
  }

  if (form.company_size && !COMPANY_SIZE_OPTIONS.includes(form.company_size)) {
    errors.company_size = "Invalid company size.";
  }

  return errors;
};

export const COMPANY_SEARCH_SORT_OPTIONS = [
  { value: "newest", label: "Newest First" },
  { value: "oldest", label: "Oldest First" },
  { value: "relevance", label: "Relevance" },
  { value: "a-z", label: "Name (A-Z)" },
  { value: "z-a", label: "Name (Z-A)" },
  { value: "updated_desc", label: "Recently Updated" },
  { value: "lifecycle_asc", label: "Lifecycle Status" },
];

export const DEFAULT_COMPANY_SEARCH_FILTERS = Object.freeze({
  search: "",
  company_type: "",
  lifecycle_status: "",
  company_verified: "",
  industry: "",
  location: "",
  created_from: "",
  created_to: "",
  has_recruiter: "",
  has_hiring_history: "",
  followup_status: "",
  sort: "newest",
  include_archived: false,
});

export const buildCompanySearchQueryParams = (filters = {}, page = 1, limit = 10) => {
  const params = new URLSearchParams({
    page: String(Math.max(1, Number(page) || 1)),
    limit: String(Math.min(50, Math.max(1, Number(limit) || 10))),
    sort: filters.sort || "newest",
    include_facets: "true",
  });
  if (filters.search?.trim()) params.set("search", filters.search.trim());
  if (filters.company_type) params.set("company_type", filters.company_type);
  if (filters.lifecycle_status) params.set("lifecycle_status", filters.lifecycle_status);
  if (filters.company_verified) params.set("company_verified", filters.company_verified);
  if (filters.industry?.trim()) params.set("industry", filters.industry.trim());
  if (filters.location?.trim()) params.set("location", filters.location.trim());
  if (filters.created_from) params.set("created_from", filters.created_from);
  if (filters.created_to) params.set("created_to", filters.created_to);
  if (filters.has_recruiter) params.set("has_recruiter", filters.has_recruiter);
  if (filters.has_hiring_history) params.set("has_hiring_history", filters.has_hiring_history);
  if (filters.followup_status) params.set("followup_status", filters.followup_status);
  if (filters.include_archived || filters.lifecycle_status === "Archived") {
    params.set("include_archived", "true");
  }
  return params;
};

export const buildCompanyFilterChips = (filters = {}) => {
  const chips = [];
  if (filters.search?.trim()) chips.push({ key: "search", label: `Search: "${filters.search.trim()}"` });
  if (filters.company_type) chips.push({ key: "company_type", label: `Type: ${filters.company_type}` });
  if (filters.lifecycle_status) chips.push({ key: "lifecycle_status", label: `Status: ${filters.lifecycle_status}` });
  if (filters.company_verified) chips.push({ key: "company_verified", label: `Verified: ${filters.company_verified}` });
  if (filters.industry?.trim()) chips.push({ key: "industry", label: `Industry: ${filters.industry.trim()}` });
  if (filters.location?.trim()) chips.push({ key: "location", label: `Location: ${filters.location.trim()}` });
  if (filters.created_from) chips.push({ key: "created_from", label: `From: ${filters.created_from}` });
  if (filters.created_to) chips.push({ key: "created_to", label: `To: ${filters.created_to}` });
  if (filters.has_recruiter === "true") chips.push({ key: "has_recruiter", label: "Has Recruiter" });
  if (filters.has_recruiter === "false") chips.push({ key: "has_recruiter", label: "No Recruiter" });
  if (filters.has_hiring_history === "true") chips.push({ key: "has_hiring_history", label: "Has Hiring History" });
  if (filters.followup_status) chips.push({ key: "followup_status", label: `Follow-up: ${filters.followup_status}` });
  if (filters.include_archived) chips.push({ key: "include_archived", label: "Including Archived" });
  return chips;
};
