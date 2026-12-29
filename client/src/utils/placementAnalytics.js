export const PLACEMENT_ANALYTICS_TYPE_OPTIONS = [
  { value: "", label: "All Placement Types" },
  { value: "FULL_TIME", label: "Full Time" },
  { value: "INTERNSHIP", label: "Internship" },
  { value: "INTERNSHIP_TO_FULL_TIME", label: "Internship to Full Time" },
  { value: "CONTRACT", label: "Contract" },
  { value: "OTHER", label: "Other" },
];

export function formatPlacementPercentage(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return "0.00%";
  return `${num.toFixed(2)}%`;
}

export function formatPackageOrNA(amount, currency = "INR") {
  if (amount === null || amount === undefined || Number.isNaN(Number(amount))) {
    return "N/A";
  }
  return `${currency} ${Number(amount).toLocaleString("en-IN")}`;
}

export const DEPARTMENT_SORT_OPTIONS = [
  { value: "placement_percentage", label: "Placement % (High → Low)" },
  { value: "placed_students", label: "Placed Students" },
  { value: "eligible_students", label: "Eligible Students" },
  { value: "total_offers", label: "Total Offers" },
  { value: "joined_students", label: "Joined Students" },
  { value: "average_package", label: "Average Package" },
  { value: "department_name", label: "Department Name (A → Z)" },
];

export const COMPANY_SORT_OPTIONS = [
  { value: "placed_students", label: "Placed Students (High → Low)" },
  { value: "applicants", label: "Applicants" },
  { value: "eligible_students", label: "Eligible Candidates" },
  { value: "selected_students", label: "Selected Students" },
  { value: "offers", label: "Total Offers" },
  { value: "accepted_students", label: "Accepted Students" },
  { value: "joined_students", label: "Joined Students" },
  { value: "application_to_placement_percentage", label: "Placement Conversion %" },
  { value: "average_package", label: "Average Package" },
  { value: "company_name", label: "Company Name (A → Z)" },
];

export const COMPANY_RECRUITMENT_FUNNEL_STEPS = [
  { key: "applications", label: "Applications" },
  { key: "eligible_students", label: "Eligible" },
  { key: "participated_students", label: "Participated" },
  { key: "selected_students", label: "Selected" },
  { key: "offers", label: "Offers" },
  { key: "accepted_students", label: "Accepted" },
  { key: "joined_students", label: "Joined" },
  { key: "placed_students", label: "Placed" },
];

export const PACKAGE_POPULATION_OPTIONS = [
  { value: "FINAL_PLACEMENT", label: "Final Placements (Confirmed)" },
  { value: "OFFER", label: "Valid Offers (S8-02)" },
];

export const DREAM_CLASSIFICATION_OPTIONS = [
  { value: "", label: "All Classifications" },
  { value: "NORMAL", label: "Normal" },
  { value: "DREAM_COMPANY", label: "Dream Company" },
  { value: "SUPER_DREAM", label: "Super Dream" },
];

export const EXPORT_REPORT_TYPES = [
  { value: "placementPercentage", label: "S9-01 Placement Percentage" },
  { value: "departmentWise", label: "S9-02 Department-wise Report" },
  { value: "companyWiseRecruitment", label: "S9-03 Company-wise Recruitment" },
  { value: "packageAnalytics", label: "S9-04 Package Analytics" },
  { value: "uniqueStudentsPlaced", label: "S9-05 Unique Students Placed" },
  { value: "eligibleVsPlaced", label: "S9-06 Eligible vs Placed" },
  { value: "placementTrends", label: "S9-07 Placement Trend Reports" },
  { value: "institutionalDashboard", label: "S9-10 Institutional Placement Report" },
];

export const VERIFICATION_STATUS_OPTIONS = [
  { value: "", label: "All Verification States" },
  { value: "VERIFIED", label: "Verified" },
  { value: "PENDING", label: "Pending Verification" },
  { value: "REQUIRES_CORRECTION", label: "Requires Correction" },
];

export const EXPORT_FORMAT_OPTIONS = [
  { value: "csv", label: "CSV (.csv)" },
  { value: "xlsx", label: "Excel (.xlsx)" },
  { value: "pdf", label: "PDF (.pdf)" },
];
