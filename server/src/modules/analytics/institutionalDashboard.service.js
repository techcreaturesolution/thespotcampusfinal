import { getTpoDashboardAnalytics } from "./tpoDashboard.service.js";

/**
 * S9-10 — Institutional Placement Analytics Dashboard
 * Executive presentation composition over S9-01..S9-09 with zero duplicate calculations.
 */
export async function getInstitutionalDashboardAnalytics(filters = {}, actor = {}) {
  const base = await getTpoDashboardAnalytics(filters, actor);

  const departments = base.departments || [];
  const companies = base.companies || [];

  // Best performing department (must have eligible_students > 0)
  const eligibleDepts = departments.filter((d) => (d.eligible_students || 0) > 0);
  const bestDept =
    eligibleDepts.length > 0
      ? [...eligibleDepts].sort(
          (a, b) =>
            (b.placement_percentage || 0) - (a.placement_percentage || 0) ||
            (b.placed_students || 0) - (a.placed_students || 0),
        )[0]
      : null;

  const topCompany =
    companies.length > 0
      ? [...companies].sort(
          (a, b) =>
            (b.placed_students || 0) - (a.placed_students || 0) ||
            (b.selected_students || 0) - (a.selected_students || 0),
        )[0]
      : null;

  const normalPlacements = departments.reduce(
    (s, d) => s + (d.normal_placements || 0),
    0,
  );

  return {
    instituteId: base.instituteId,
    lastUpdatedAt: base.lastUpdatedAt,
    summary: base.summary,
    executiveSummary: {
      placementPercentage: base.summary.placementPercentage,
      formattedPercentage: base.summary.formattedPercentage,
      uniqueStudentsPlaced: base.summary.uniqueStudentsPlaced,
      eligibleStudents: base.summary.eligibleStudents,
      averagePackage: base.summary.averagePackage,
      highestPackage: base.summary.highestPackage,
      topRecruitingCompany: topCompany
        ? {
            company_id: topCompany.company_id,
            company_name: topCompany.company_name,
            placed_students: topCompany.placed_students,
          }
        : null,
      bestPerformingDepartment: bestDept
        ? {
            department_id: bestDept.department_id,
            department_name: bestDept.department_name,
            placement_percentage: bestDept.placement_percentage,
            placed_students: bestDept.placed_students,
          }
        : null,
      dreamPlacements: base.summary.dreamPlacements,
      superDreamPlacements: base.summary.superDreamPlacements,
    },
    placementPerformance: {
      eligible: base.eligibleVsPlaced?.summary?.eligibleStudents ?? 0,
      eligibleAndPlaced: base.eligibleVsPlaced?.summary?.eligibleAndPlacedStudents ?? 0,
      eligibleButNotPlaced: base.eligibleVsPlaced?.summary?.eligibleButNotPlaced ?? 0,
      uniquePlaced: base.summary.uniqueStudentsPlaced,
      placementPercentage: base.summary.placementPercentage,
      formattedPercentage: base.summary.formattedPercentage,
    },
    eligibleVsPlaced: base.eligibleVsPlaced,
    recruitmentFunnel: {
      applications: base.companySummary?.applications ?? 0,
      applicants: base.companySummary?.applicants ?? 0,
      eligible: base.companySummary?.eligible_students ?? 0,
      participated: base.companySummary?.participated_students ?? 0,
      selected: base.companySummary?.selected_students ?? 0,
      offers: base.companySummary?.offers ?? 0,
      accepted: base.companySummary?.accepted_students ?? 0,
      joined: base.companySummary?.joined_students ?? 0,
      placed: base.companySummary?.placed_students ?? 0,
    },
    dreamCompanies: {
      normalPlacements,
      dreamPlacements: base.summary.dreamPlacements,
      superDreamPlacements: base.summary.superDreamPlacements,
    },
    departments,
    departmentTotals: base.departmentTotals,
    companies,
    companySummary: base.companySummary,
    packages: base.packages,
    offers: base.offers,
    joining: base.joining,
    verification: base.verification,
    trends: base.trends,
    trendSummary: base.trendSummary,
  };
}
