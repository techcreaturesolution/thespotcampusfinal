/**
 * S3-12 — Job and Internship Search/Filtering
 * Shared query-string serializer & URL state parser for student job discovery.
 */

export const JOB_SORT_OPTIONS = Object.freeze([
  { value: "newest", label: "Newest First" },
  { value: "deadline", label: "Deadline Soonest" },
  { value: "stipend_desc", label: "Highest Stipend" },
  { value: "a-z", label: "Title A–Z" },
  { value: "z-a", label: "Title Z–A" },
  { value: "oldest", label: "Oldest First" },
]);

export const JOB_TYPE_FILTER_OPTIONS = Object.freeze([
  { value: "all", label: "All Types" },
  { value: "Full-Time", label: "Full-Time" },
  { value: "Internship", label: "Internship" },
  { value: "Part-Time", label: "Part-Time" },
  { value: "Contract", label: "Contract" },
]);

export const WORK_MODE_FILTER_OPTIONS = Object.freeze([
  { value: "all", label: "All Modes" },
  { value: "Remote", label: "Remote" },
  { value: "Hybrid", label: "Hybrid" },
  { value: "On-site", label: "On-site" },
]);

export function buildJobSearchQueryParams({
  search = "",
  job_type = "all",
  work_mode = "all",
  location = "",
  skills = "",
  sort = "newest",
  page = 1,
  limit = 20,
} = {}) {
  const params = new URLSearchParams();
  const trimmedSearch = String(search || "").trim();
  if (trimmedSearch) params.set("search", trimmedSearch);
  if (job_type && job_type !== "all") params.set("job_type", job_type);
  if (work_mode && work_mode !== "all") params.set("work_mode", work_mode);
  const trimmedLocation = String(location || "").trim();
  if (trimmedLocation) params.set("location", trimmedLocation);
  const trimmedSkills = String(skills || "").trim();
  if (trimmedSkills) params.set("skills", trimmedSkills);
  if (sort && sort !== "newest") params.set("sort", sort);
  if (page && Number(page) > 1) params.set("page", String(page));
  if (limit && Number(limit) !== 20) params.set("limit", String(limit));
  return params;
}

export function parseJobSearchParamsFromUrl(searchParams) {
  if (!searchParams) {
    return {
      search: "",
      job_type: "all",
      work_mode: "all",
      location: "",
      skills: "",
      sort: "newest",
      page: 1,
    };
  }
  const pageNum = Number(searchParams.get("page") || 1);
  return {
    search: searchParams.get("search") || searchParams.get("keyword") || "",
    job_type: searchParams.get("job_type") || searchParams.get("type") || "all",
    work_mode: searchParams.get("work_mode") || "all",
    location: searchParams.get("location") || "",
    skills: searchParams.get("skills") || "",
    sort: searchParams.get("sort") || "newest",
    page: Number.isInteger(pageNum) && pageNum >= 1 ? pageNum : 1,
  };
}
