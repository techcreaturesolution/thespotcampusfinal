import mongoose from "mongoose";
import * as XLSX from "xlsx";
import { recordAuditLog } from "../audit/audit.service.js";
import {
  authorizeAnalyticsActor,
  getDepartmentWiseReport,
  getPlacementPercentage,
  httpError,
} from "./placementAnalytics.service.js";
import { getCompanyWiseRecruitmentReport } from "./companyRecruitment.service.js";
import { getPackageAnalytics } from "./packageAnalytics.service.js";
import { getUniqueStudentsPlaced } from "./uniqueStudentsPlaced.service.js";
import { getEligibleVsPlacedReport } from "./eligibleVsPlaced.service.js";
import { getPlacementTrends } from "./placementTrends.service.js";
import { getInstitutionalDashboardAnalytics } from "./institutionalDashboard.service.js";

export const SUPPORTED_EXPORT_FORMATS = Object.freeze(["csv", "xlsx", "pdf"]);

function escapePdfText(text) {
  return String(text ?? "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function buildSimplePdfBuffer({ title, generatedAt, filterMeta = [], headers = [], rows = [] }) {
  const lines = [
    String(title || "Analytics Report"),
    `Generated At: ${generatedAt}`,
    ...filterMeta.filter(([, v]) => v && v !== "All").map(([k, v]) => `${k}: ${v}`),
    "------------------------------------------------------------",
    headers.join(" | "),
    "------------------------------------------------------------",
    ...(rows.length === 0
      ? ["No data available for the selected filters."]
      : rows.slice(0, 60).map((r) => r.map((c) => sanitizeSpreadsheetCell(c)).join(" | "))),
  ];

  const pageSize = 42;
  const pages = [];
  for (let i = 0; i < lines.length; i += pageSize) {
    pages.push(lines.slice(i, i + pageSize));
  }
  if (pages.length === 0) pages.push([title || "Report"]);

  const objects = [];
  const addObj = (body) => {
    objects.push(body);
    return objects.length;
  };

  const catalogId = addObj("");
  const pagesId = addObj("");
  const fontId = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const pageIds = [];

  for (const pageLines of pages) {
    const contentLines = ["BT", "/F1 9 Tf", "40 760 Td", "14 TL"];
    pageLines.forEach((line, idx) => {
      const safe = escapePdfText(line.slice(0, 105));
      contentLines.push(idx === 0 ? `(${safe}) Tj` : `T* (${safe}) Tj`);
    });
    contentLines.push("ET");
    const streamStr = contentLines.join("\n");
    const streamId = addObj(`<< /Length ${Buffer.byteLength(streamStr, "utf8")} >>\nstream\n${streamStr}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${streamId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, "utf8"));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

const FORMULA_INJECTION_RE = /^[=+\-@\t\r]/;

/**
 * Neutralize spreadsheet formula injection on string cells without altering numeric values.
 */
export function sanitizeSpreadsheetCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? value : "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  const str = String(value);
  if (FORMULA_INJECTION_RE.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function formatCsvCell(value) {
  const safe = sanitizeSpreadsheetCell(value);
  const str = String(safe);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function sanitizeFilenameSegment(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function buildAppliedFiltersMeta(filters = {}) {
  return [
    ["Academic Year", filters.academic_year || filters.academicYear || "All"],
    ["From Academic Year", filters.fromAcademicYear || filters.from_academic_year || "All"],
    ["To Academic Year", filters.toAcademicYear || filters.to_academic_year || "All"],
    ["Batch", filters.batch_id || filters.batch || filters.academic_batch || "All"],
    ["Department ID", filters.department_id || filters.departmentId || filters.branch_id || "All"],
    ["Course ID", filters.course_id || filters.degree_id || filters.program_id || "All"],
    ["Company ID", filters.company_id || filters.companyId || "All"],
    ["Placement Drive ID", filters.placement_drive_id || filters.driveId || "All"],
    ["Job ID", filters.job_id || filters.jobId || "All"],
    ["Placement Type", filters.placement_type || filters.placementType || "All"],
    ["Dream Classification", filters.dream_classification || filters.dream_company_type || "All"],
    ["Start Date", filters.start_date || filters.fromDate || "All"],
    ["End Date", filters.end_date || filters.toDate || "All"],
  ];
}

export const REPORT_EXPORT_REGISTRY = {
  placementPercentage: {
    title: "Placement Percentage Report (S9-01)",
    filePrefix: "placement-percentage",
    fetchAndShape: async (filters, actor) => {
      const res = await getPlacementPercentage(filters, actor);
      const summaryRows = [
        ["Eligible Students", res.eligible_students],
        ["Placed Students", res.placed_students],
        ["Not Placed Students", res.not_placed_students],
        ["Placement Percentage", res.formatted_percentage],
      ];
      const headers = [
        "Eligible Students",
        "Placed Students",
        "Not Placed Students",
        "Placement Percentage",
      ];
      const rows = [
        [
          res.eligible_students,
          res.placed_students,
          res.not_placed_students,
          res.formatted_percentage,
        ],
      ];
      return { summaryRows, headers, rows };
    },
  },
  departmentWise: {
    title: "Department-wise Placement Report (S9-02)",
    filePrefix: "department-wise-report",
    fetchAndShape: async (filters, actor) => {
      const res = await getDepartmentWiseReport(filters, actor);
      const t = res.totals || {};
      const summaryRows = [
        ["Departments", res.departments?.length || 0],
        ["Eligible Students", t.eligible_students ?? 0],
        ["Placed Students", t.placed_students ?? 0],
        ["Overall Placement Percentage", t.formatted_percentage || "0.00%"],
        ["Average Package", t.average_package ?? "N/A"],
        ["Highest Package", t.highest_package ?? "N/A"],
      ];
      const headers = [
        "Department",
        "Total Students",
        "Eligible Students",
        "Placed Students",
        "Not Placed Students",
        "Placement Percentage",
        "Students With Offers",
        "Total Offers",
        "Accepted Offers",
        "Joined Students",
        "Verified Placements",
        "Average Package",
        "Highest Package",
        "Lowest Package",
      ];
      const rows = (res.departments || []).map((d) => [
        d.department_name,
        d.total_students,
        d.eligible_students,
        d.placed_students,
        d.not_placed_students,
        d.formatted_percentage,
        d.students_with_offers,
        d.total_offers,
        d.accepted_offers,
        d.joined_students,
        d.verified_placements,
        d.average_package ?? "N/A",
        d.highest_package ?? "N/A",
        d.lowest_package ?? "N/A",
      ]);
      return { summaryRows, headers, rows };
    },
  },
  companyWiseRecruitment: {
    title: "Company-wise Recruitment Report (S9-03)",
    filePrefix: "company-wise-recruitment",
    fetchAndShape: async (filters, actor) => {
      const res = await getCompanyWiseRecruitmentReport(filters, actor);
      const s = res.summary || {};
      const summaryRows = [
        ["Companies", s.companies ?? 0],
        ["Applicants", s.applicants ?? 0],
        ["Selected Students", s.selected_students ?? 0],
        ["Offers", s.offers ?? 0],
        ["Accepted Students", s.accepted_students ?? 0],
        ["Joined Students", s.joined_students ?? 0],
        ["Placed Students", s.placed_students ?? 0],
        ["Overall Conversion %", `${Number(s.application_to_placement_percentage || 0).toFixed(2)}%`],
      ];
      const headers = [
        "Company",
        "Classification",
        "Applications",
        "Applicants",
        "Eligible Students",
        "Participated",
        "Selected Students",
        "Offers",
        "Students With Offers",
        "Accepted Offers",
        "Accepted Students",
        "Joined Students",
        "Placed Students",
        "Placement Conversion %",
        "Average Package",
        "Highest Package",
        "Lowest Package",
      ];
      const rows = (res.companies || []).map((c) => [
        c.company_name,
        c.dream_classification,
        c.applications,
        c.applicants,
        c.eligible_students,
        c.participated_students,
        c.selected_students,
        c.offers,
        c.students_with_offers,
        c.accepted_offers,
        c.accepted_students,
        c.joined_students,
        c.placed_students,
        `${Number(c.application_to_placement_percentage || 0).toFixed(2)}%`,
        c.average_package ?? "N/A",
        c.highest_package ?? "N/A",
        c.lowest_package ?? "N/A",
      ]);
      return { summaryRows, headers, rows };
    },
  },
  packageAnalytics: {
    title: "Package Analytics Report (S9-04)",
    filePrefix: "package-analytics",
    fetchAndShape: async (filters, actor) => {
      const res = await getPackageAnalytics(filters, actor);
      const s = res.summary || {};
      const summaryRows = [
        ["Population Mode", res.population_mode],
        ["Currency", res.currency],
        ["Average Package", s.averagePackage ?? "N/A"],
        ["Median Package", s.medianPackage ?? "N/A"],
        ["Highest Package", s.highestPackage ?? "N/A"],
        ["Lowest Package", s.lowestPackage ?? "N/A"],
        ["Students With Package", s.studentsWithPackage ?? 0],
        ["Offers With Package", s.offersWithPackage ?? 0],
        ["Placed Students With Package", s.placedStudentsWithPackage ?? 0],
      ];
      const headers = [
        "Dimension",
        "Name",
        "Records",
        "Students",
        "Average Package",
        "Highest Package",
        "Lowest Package",
        "Median Package",
      ];
      const rows = [
        ...(res.departmentWise || []).map((d) => [
          "DEPARTMENT",
          d.name,
          d.records_count,
          d.students_count,
          d.average_package ?? "N/A",
          d.highest_package ?? "N/A",
          d.lowest_package ?? "N/A",
          d.median_package ?? "N/A",
        ]),
        ...(res.companyWise || []).map((c) => [
          "COMPANY",
          c.name,
          c.records_count,
          c.students_count,
          c.average_package ?? "N/A",
          c.highest_package ?? "N/A",
          c.lowest_package ?? "N/A",
          c.median_package ?? "N/A",
        ]),
        ...(res.distribution || []).map((b) => [
          "DISTRIBUTION",
          b.range,
          b.count,
          b.student_count,
          `${b.percentage}%`,
          "N/A",
          "N/A",
          "N/A",
        ]),
      ];
      return { summaryRows, headers, rows };
    },
  },
  uniqueStudentsPlaced: {
    title: "Unique Students Placed Report (S9-05)",
    filePrefix: "unique-students-placed",
    fetchAndShape: async (filters, actor) => {
      const res = await getUniqueStudentsPlaced(filters, actor);
      const sm = res.supportingMetrics || {};
      const summaryRows = [
        ["Unique Students Placed", res.uniqueStudentsPlaced ?? 0],
        ["Eligible Students", res.eligibleStudents ?? 0],
        ["Placement Percentage", `${Number(res.placementPercentage || 0).toFixed(2)}%`],
        ["Total Placement Records", sm.totalPlacementRecords ?? 0],
        ["Total Offers", sm.totalOffers ?? 0],
        ["Students With Accepted Offers", sm.studentsWithAcceptedOffers ?? 0],
        ["Students Joined", sm.studentsJoined ?? 0],
      ];
      const headers = ["Dimension", "Name", "Unique Students Placed"];
      const rows = [
        ...(res.breakdown?.byDepartment || []).map((d) => [
          "DEPARTMENT",
          d.department_name,
          d.unique_students_placed,
        ]),
        ...(res.breakdown?.byCompany || []).map((c) => [
          "COMPANY",
          c.company_name,
          c.unique_students_placed,
        ]),
        ...(res.breakdown?.byAcademicYear || []).map((y) => [
          "ACADEMIC_YEAR",
          y.academic_year,
          y.unique_students_placed,
        ]),
      ];
      return { summaryRows, headers, rows };
    },
  },
  eligibleVsPlaced: {
    title: "Eligible vs Placed Report (S9-06)",
    filePrefix: "eligible-vs-placed",
    fetchAndShape: async (filters, actor) => {
      const res = await getEligibleVsPlacedReport(filters, actor);
      const s = res.summary || {};
      const summaryRows = [
        ["Eligible Students", s.eligibleStudents ?? 0],
        ["Unique Students Placed", s.uniqueStudentsPlaced ?? 0],
        ["Eligible & Placed", s.eligibleAndPlacedStudents ?? 0],
        ["Eligible But Not Placed", s.eligibleButNotPlaced ?? 0],
        ["Placed Outside Eligible", s.placedOutsideEligiblePopulation ?? 0],
        ["Placement Percentage", `${Number(s.placementPercentage || 0).toFixed(2)}%`],
      ];
      const headers = [
        "Dimension",
        "Name",
        "Eligible Students",
        "Unique Placed",
        "Eligible & Placed",
        "Eligible Not Placed",
        "Placed Outside Eligible",
        "Placement Percentage",
      ];
      const rows = [
        ...(res.departmentWise || []).map((d) => [
          "DEPARTMENT",
          d.name,
          d.eligible_students,
          d.placed_students,
          d.eligible_and_placed,
          d.eligible_but_not_placed,
          d.placed_outside_eligible,
          `${Number(d.placement_percentage || 0).toFixed(2)}%`,
        ]),
        ...(res.historicalTrend || []).map((y) => [
          "ACADEMIC_YEAR",
          y.name,
          y.eligible_students,
          y.placed_students,
          y.eligible_and_placed,
          y.eligible_but_not_placed,
          y.placed_outside_eligible,
          `${Number(y.placement_percentage || 0).toFixed(2)}%`,
        ]),
      ];
      return { summaryRows, headers, rows };
    },
  },
  placementTrends: {
    title: "Placement Trend Report (S9-07)",
    filePrefix: "placement-trends",
    fetchAndShape: async (filters, actor) => {
      const res = await getPlacementTrends(filters, actor);
      const s = res.summary || {};
      const summaryRows = [
        ["Years Covered", s.yearsCount ?? 0],
        ["Total Eligible", s.totalEligible ?? 0],
        ["Total Eligible & Placed", s.totalEligibleAndPlaced ?? 0],
        ["Overall Placement Percentage", `${Number(s.overallPlacementPercentage || 0).toFixed(2)}%`],
        ["YoY Change (pp)", s.yoyChangePercentagePoints ?? "N/A"],
        ["Trend Direction", s.trendDirection || "insufficient_data"],
      ];
      const headers = [
        "Academic Year",
        "Eligible Students",
        "Unique Students Placed",
        "Eligible & Placed",
        "Eligible Not Placed",
        "Placement %",
        "Total Offers",
        "Students With Offers",
        "Accepted Offers",
        "Joined Students",
        "Verified Placements",
        "Average Package",
        "Highest Package",
        "Lowest Package",
        "Median Package",
      ];
      const rows = (res.years || []).map((y) => [
        y.academicYear,
        y.eligibleStudents,
        y.uniqueStudentsPlaced,
        y.eligibleAndPlacedStudents,
        y.eligibleButNotPlaced,
        `${Number(y.placementPercentage || 0).toFixed(2)}%`,
        y.totalOffers,
        y.studentsWithOffers,
        y.acceptedOffers,
        y.joinedStudents,
        y.verifiedPlacements,
        y.averagePackage ?? "N/A",
        y.highestPackage ?? "N/A",
        y.lowestPackage ?? "N/A",
        y.medianPackage ?? "N/A",
      ]);
      return { summaryRows, headers, rows };
    },
  },
  institutionalDashboard: {
    title: "Institutional Placement Report (S9-10)",
    filePrefix: "institutional-placement-report",
    fetchAndShape: async (filters, actor) => {
      const res = await getInstitutionalDashboardAnalytics(filters, actor);
      const s = res.summary || {};
      const o = res.offers || {};
      const j = res.joining || {};
      const v = res.verification || {};
      const d = res.dreamCompanies || {};
      const summaryRows = [
        ["Eligible Students", s.eligibleStudents ?? 0],
        ["Unique Students Placed", s.uniqueStudentsPlaced ?? 0],
        ["Eligible & Placed", s.eligibleAndPlacedStudents ?? 0],
        ["Eligible But Not Placed", s.eligibleButNotPlaced ?? 0],
        ["Placement Percentage", s.formattedPercentage || "0.00%"],
        ["Total Offers", o.totalOffers ?? 0],
        ["Students With Offers", o.studentsWithOffers ?? 0],
        ["Accepted Offers", o.acceptedOffers ?? 0],
        ["Joined Students", j.joinedStudents ?? 0],
        ["Verified Placements", v.verifiedPlacements ?? 0],
        ["Pending Verification", v.pendingVerification ?? 0],
        ["Normal Placements", d.normalPlacements ?? 0],
        ["Dream Placements", d.dreamPlacements ?? 0],
        ["Super Dream Placements", d.superDreamPlacements ?? 0],
        ["Average Package", s.averagePackage ?? "N/A"],
        ["Median Package", s.medianPackage ?? "N/A"],
        ["Highest Package", s.highestPackage ?? "N/A"],
      ];
      const headers = [
        "Section",
        "Name",
        "Eligible / Applicants",
        "Placed",
        "Placement / Conversion %",
        "Offers",
        "Joined",
        "Verified",
        "Average Package",
        "Highest Package",
      ];
      const rows = [
        ...(res.departments || []).map((dept) => [
          "DEPARTMENT",
          dept.department_name,
          dept.eligible_students,
          dept.placed_students,
          dept.formatted_percentage,
          dept.total_offers,
          dept.joined_students,
          dept.verified_placements,
          dept.average_package ?? "N/A",
          dept.highest_package ?? "N/A",
        ]),
        ...(res.companies || []).map((comp) => [
          "COMPANY",
          comp.company_name,
          comp.applicants,
          comp.placed_students,
          `${Number(comp.application_to_placement_percentage || 0).toFixed(2)}%`,
          comp.offers,
          comp.joined_students,
          comp.verified_placements,
          comp.average_package ?? "N/A",
          comp.highest_package ?? "N/A",
        ]),
        ...(res.trends || []).map((yr) => [
          "TREND",
          yr.academicYear,
          yr.eligibleStudents,
          yr.eligibleAndPlacedStudents,
          `${Number(yr.placementPercentage || 0).toFixed(2)}%`,
          yr.totalOffers,
          yr.joinedStudents,
          yr.verifiedPlacements,
          yr.averagePackage ?? "N/A",
          yr.highestPackage ?? "N/A",
        ]),
      ];
      return { summaryRows, headers, rows };
    },
  },
};

export async function generateAnalyticsExport(query = {}, actor = {}) {
  const reportType = String(query.reportType || query.report_type || "").trim();
  const format = String(query.format || "csv").trim().toLowerCase();

  const definition = REPORT_EXPORT_REGISTRY[reportType];
  if (!definition) {
    throw httpError(
      400,
      `Invalid or unsupported reportType: ${reportType || "(missing)"}`,
      "INVALID_REPORT_TYPE",
    );
  }
  if (!SUPPORTED_EXPORT_FORMATS.includes(format)) {
    throw httpError(
      400,
      `Unsupported export format: ${format}. Supported: ${SUPPORTED_EXPORT_FORMATS.join(", ")}`,
      "UNSUPPORTED_EXPORT_FORMAT",
    );
  }

  const instituteId = await authorizeAnalyticsActor(actor, query);
  const generatedAt = new Date().toISOString();
  const filterMeta = buildAppliedFiltersMeta(query);
  const { summaryRows, headers, rows } = await definition.fetchAndShape(query, actor);

  const safeYear = sanitizeFilenameSegment(
    query.academic_year || query.academicYear || "",
  );
  const suffix = safeYear ? `-${safeYear}` : "";
  const filename = `${definition.filePrefix}${suffix}.${format}`;

  // Audit logging (non-blocking)
  if (mongoose.connection.readyState === 1) {
    try {
      await recordAuditLog({
        actorId: actor.userId,
        actorRole: actor.role,
        targetModel: "AnalyticsExport",
        action: "ANALYTICS_REPORT_EXPORTED",
        newValues: {
          instituteId: String(instituteId),
          reportType,
          format,
          academicYear: query.academic_year || query.academicYear || "All",
        },
      });
    } catch {
      // Non-blocking audit log
    }
  }

  if (format === "xlsx") {
    const wb = XLSX.utils.book_new();

    const summarySheetData = [
      ["Report", definition.title],
      ["Generated At", generatedAt],
      [],
      ["Metric", "Value"],
      ...summaryRows.map((r) => [sanitizeSpreadsheetCell(r[0]), sanitizeSpreadsheetCell(r[1])]),
    ];
    const wsSummary = XLSX.utils.aoa_to_sheet(summarySheetData);
    XLSX.utils.book_append_sheet(wb, wsSummary, "Summary");

    const detailSheetData =
      rows.length > 0
        ? [
            headers.map((h) => sanitizeSpreadsheetCell(h)),
            ...rows.map((r) => r.map((cell) => sanitizeSpreadsheetCell(cell))),
          ]
        : [
            headers.map((h) => sanitizeSpreadsheetCell(h)),
            ["No data available for the selected filters."],
          ];
    const wsDetail = XLSX.utils.aoa_to_sheet(detailSheetData);
    XLSX.utils.book_append_sheet(wb, wsDetail, "Detailed Report");

    const filterSheetData = [
      ["Filter", "Applied Value"],
      ...filterMeta.map((f) => [sanitizeSpreadsheetCell(f[0]), sanitizeSpreadsheetCell(f[1])]),
    ];
    const wsFilters = XLSX.utils.aoa_to_sheet(filterSheetData);
    XLSX.utils.book_append_sheet(wb, wsFilters, "Applied Filters");

    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return {
      format: "xlsx",
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      filename,
      body: buffer,
    };
  }

  if (format === "pdf") {
    const buffer = buildSimplePdfBuffer({
      title: definition.title,
      generatedAt,
      filterMeta,
      headers,
      rows,
    });
    return {
      format: "pdf",
      contentType: "application/pdf",
      filename,
      body: buffer,
    };
  }

  // CSV format with metadata header, formula injection protection, and safe empty handling
  const csvLines = [
    [formatCsvCell("Report"), formatCsvCell(definition.title)].join(","),
    [formatCsvCell("Generated At"), formatCsvCell(generatedAt)].join(","),
    ...filterMeta
      .filter(([, val]) => val !== "All")
      .map(([k, v]) => [formatCsvCell(`Filter: ${k}`), formatCsvCell(v)].join(",")),
    "",
    headers.map((h) => formatCsvCell(h)).join(","),
  ];

  if (rows.length === 0) {
    csvLines.push(formatCsvCell("No data available for the selected filters."));
  } else {
    for (const row of rows) {
      csvLines.push(row.map((cell) => formatCsvCell(cell)).join(","));
    }
  }

  return {
    format: "csv",
    contentType: "text/csv; charset=utf-8",
    filename,
    body: csvLines.join("\n"),
  };
}
