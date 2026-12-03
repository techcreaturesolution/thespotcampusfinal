import {
  authorizeAnalyticsActor,
  getDepartmentWiseReport,
  getPlacementPercentage,
} from "./placementAnalytics.service.js";
import { getCompanyWiseRecruitmentReport } from "./companyRecruitment.service.js";
import { getPackageAnalytics } from "./packageAnalytics.service.js";
import { getUniqueStudentsPlaced } from "./uniqueStudentsPlaced.service.js";
import { getEligibleVsPlacedReport } from "./eligibleVsPlaced.service.js";
import { getPlacementTrends } from "./placementTrends.service.js";

/**
 * S9-09 — Consolidated TPO Dashboard Analytics
 * Composes authoritative S9-01 through S9-07 services in parallel with zero duplicate calculations.
 */
export async function getTpoDashboardAnalytics(filters = {}, actor = {}) {
  const instituteId = await authorizeAnalyticsActor(actor, filters);

  const [
    placementPercentageRaw,
    departmentReport,
    companyReport,
    packageReportRaw,
    uniquePlacedReport,
    eligibleVsPlacedRaw,
    trendsReport,
  ] = await Promise.all([
    getPlacementPercentage(filters, actor),
    getDepartmentWiseReport(filters, actor),
    getCompanyWiseRecruitmentReport(filters, actor),
    getPackageAnalytics(filters, actor),
    getUniqueStudentsPlaced(filters, actor),
    getEligibleVsPlacedReport(filters, actor),
    getPlacementTrends(filters, actor),
  ]);

  const { _sets: _pSets, ...placementPercentage } = placementPercentageRaw;
  const { _entries: _pkgEntries, ...packages } = packageReportRaw;
  const { _sets: _evpSets, ...eligibleVsPlaced } = eligibleVsPlacedRaw;

  const deptTotals = departmentReport.totals || {};
  const compSummary = companyReport.summary || {};
  const pkgSummary = packages.summary || {};

  const verification = {
    verifiedPlacements: uniquePlacedReport.supportingMetrics?.verifiedPlacements ?? 0,
    pendingVerification:
      uniquePlacedReport.supportingMetrics?.pendingVerificationPlacements ?? 0,
    requiresCorrection: (departmentReport.departments || []).reduce(
      (s, d) => s + (d.requires_correction || 0),
      0,
    ),
    revokedPlacements: (companyReport.companies || []).reduce(
      (s, c) => s + (c.revoked_placements || 0),
      0,
    ),
  };

  const offers = {
    totalOffers: compSummary.offers ?? 0,
    studentsWithOffers: compSummary.students_with_offers ?? 0,
    acceptedOffers: compSummary.accepted_offers ?? 0,
    studentsWithAcceptedOffers: compSummary.accepted_students ?? 0,
    declinedOffers: compSummary.declined_offers ?? 0,
    pendingOffers: compSummary.pending_offers ?? 0,
  };

  const joining = {
    joinedStudents: compSummary.joined_students ?? 0,
    expectedJoining: (companyReport.companies || []).reduce(
      (s, c) => s + (c.expected_joining || 0),
      0,
    ),
    notJoinedStudents: (companyReport.companies || []).reduce(
      (s, c) => s + (c.not_joined_students || 0),
      0,
    ),
    deferredJoining: (companyReport.companies || []).reduce(
      (s, c) => s + (c.deferred_joining || 0),
      0,
    ),
    joiningPending: (companyReport.companies || []).reduce(
      (s, c) => s + (c.joining_pending || 0),
      0,
    ),
  };

  return {
    instituteId: String(instituteId),
    lastUpdatedAt: new Date().toISOString(),
    summary: {
      eligibleStudents: eligibleVsPlaced.summary?.eligibleStudents ?? 0,
      uniqueStudentsPlaced: uniquePlacedReport.uniqueStudentsPlaced ?? 0,
      eligibleAndPlacedStudents:
        eligibleVsPlaced.summary?.eligibleAndPlacedStudents ?? 0,
      eligibleButNotPlaced: eligibleVsPlaced.summary?.eligibleButNotPlaced ?? 0,
      placementPercentage: placementPercentage.placement_percentage ?? 0,
      formattedPercentage: placementPercentage.formatted_percentage || "0.00%",
      studentsWithOffers: offers.studentsWithOffers,
      acceptedOffers: offers.acceptedOffers,
      joinedStudents: joining.joinedStudents,
      verifiedPlacements: verification.verifiedPlacements,
      averagePackage: pkgSummary.averagePackage ?? null,
      highestPackage: pkgSummary.highestPackage ?? null,
      medianPackage: pkgSummary.medianPackage ?? null,
      dreamPlacements: deptTotals.dream_placements ?? 0,
      superDreamPlacements: deptTotals.super_dream_placements ?? 0,
    },
    placementPercentage,
    eligibleVsPlaced,
    departments: departmentReport.departments || [],
    departmentTotals: deptTotals,
    companies: companyReport.companies || [],
    companySummary: compSummary,
    packages,
    trends: trendsReport.years || [],
    trendSummary: trendsReport.summary || {},
    offers,
    joining,
    verification,
  };
}
