import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import * as XLSX from "xlsx";
import tbl_student from "../src/modules/student/student.model.js";
import tbl_branch from "../src/modules/branch/branch.model.js";
import tbl_company from "../src/modules/company/company.model.js";
import tbl_placement_record from "../src/modules/offer/placementRecord.model.js";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_joining_status from "../src/modules/offer/joiningStatus.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import {
  generateAnalyticsExport,
  REPORT_EXPORT_REGISTRY,
  sanitizeSpreadsheetCell,
} from "../src/modules/analytics/reportExport.service.js";
import {
  ACADEMIC_STATUS,
  PLACEMENT_RECORD_STATUS,
  PLACEMENT_VERIFICATION_STATUS,
  STATUS,
} from "../src/utils/constants.js";

const originals = {
  studentFind: tbl_student.find,
  branchFind: tbl_branch.find,
  companyFind: tbl_company.find,
  placementFind: tbl_placement_record.find,
  offerFind: tbl_offer.find,
  joiningFind: tbl_joining_status.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_student.find = originals.studentFind;
  tbl_branch.find = originals.branchFind;
  tbl_company.find = originals.companyFind;
  tbl_placement_record.find = originals.placementFind;
  tbl_offer.find = originals.offerFind;
  tbl_joining_status.find = originals.joiningFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("S9-08 Exportable Reports", () => {
  test("1. CSV & XLSX export for all 7 S9 report types, multi-sheet XLSX structure, and formula injection protection", async () => {
    const instId = oid();
    const tpoId = oid();
    const deptId = oid();
    const compId = oid();
    const s1 = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    const actor = { userId: String(tpoId), role: "TPO" };

    // Include formula-injection attempt in department name (=cmd|'/C calc'!A0)
    tbl_branch.find = async () => [{ _id: deptId, branch_name: "=SUM(A1:A2)" }];
    tbl_company.find = async () => [{ _id: compId, company_name: "Acme Corp" }];
    tbl_student.find = async () => [
      {
        _id: s1,
        institute_id: instId,
        branch_id: deptId,
        academic_year: "2025-26",
        academic_batch: "2026",
        academic_status: ACADEMIC_STATUS.ACTIVE,
        student_status: STATUS.ACTIVE,
      },
    ];
    tbl_placement_record.find = async () => [
      {
        _id: oid(),
        institute_id: instId,
        company_id: compId,
        student_id: s1,
        placement_status: PLACEMENT_RECORD_STATUS.CONFIRMED,
        verification_status: PLACEMENT_VERIFICATION_STATUS.VERIFIED,
        package_snapshot: { total_ctc: 900000, fixed_ctc: 800000, variable_ctc: 100000 },
      },
    ];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];

    // Formula injection neutralization without altering numeric values
    assert.equal(sanitizeSpreadsheetCell("=1+1"), "'=1+1");
    assert.equal(sanitizeSpreadsheetCell("+cmd"), "'+cmd");
    assert.equal(sanitizeSpreadsheetCell("@SUM"), "'@SUM");
    assert.equal(sanitizeSpreadsheetCell(900000), 900000);

    // Test CSV & XLSX across all 7 registered report types
    for (const reportType of Object.keys(REPORT_EXPORT_REGISTRY)) {
      const csvRes = await generateAnalyticsExport(
        { reportType, format: "csv", academic_year: "2025-26" },
        actor,
      );
      assert.equal(csvRes.format, "csv");
      assert.ok(csvRes.filename.endsWith("-2025-26.csv"));
      assert.ok(csvRes.body.includes("Report,"));
      assert.ok(csvRes.body.includes("Filter: Academic Year,2025-26"));

      const xlsxRes = await generateAnalyticsExport(
        { reportType, format: "xlsx", academic_year: "2025-26" },
        actor,
      );
      assert.equal(xlsxRes.format, "xlsx");
      assert.ok(xlsxRes.filename.endsWith("-2025-26.xlsx"));
      assert.ok(Buffer.isBuffer(xlsxRes.body));

      const wb = XLSX.read(xlsxRes.body, { type: "buffer" });
      assert.deepEqual(wb.SheetNames, ["Summary", "Detailed Report", "Applied Filters"]);
    }

    // Verify formula injection escaped in departmentWise CSV
    const deptCsv = await generateAnalyticsExport(
      { reportType: "departmentWise", format: "csv", academic_year: "2025-26" },
      actor,
    );
    assert.ok(deptCsv.body.includes("'=SUM(A1:A2)"));
  });

  test("2. Empty report handling, invalid reportType/format rejection, and security isolation", async () => {
    const instA = oid();
    const instB = oid();
    const tpoA = oid();
    tbl_tpo.findById = async () => ({ _id: tpoA, institute_id: instA });
    const actor = { userId: String(tpoA), role: "TPO" };

    tbl_student.find = async () => [];
    tbl_branch.find = async () => [];
    tbl_company.find = async () => [];
    tbl_placement_record.find = async () => [];
    tbl_offer.find = async () => [];
    tbl_joining_status.find = async () => [];

    // Empty report returns valid CSV & XLSX with safe empty message
    const emptyCsv = await generateAnalyticsExport(
      { reportType: "departmentWise", format: "csv" },
      actor,
    );
    assert.ok(emptyCsv.body.includes("No data available for the selected filters."));

    const emptyXlsx = await generateAnalyticsExport(
      { reportType: "departmentWise", format: "xlsx" },
      actor,
    );
    const wb = XLSX.read(emptyXlsx.body, { type: "buffer" });
    assert.ok(wb.SheetNames.includes("Detailed Report"));

    // Invalid reportType & unsupported format
    await assert.rejects(
      () => generateAnalyticsExport({ reportType: "unknownReport", format: "csv" }, actor),
      (err) => err.statusCode === 400,
    );
    await assert.rejects(
      () => generateAnalyticsExport({ reportType: "departmentWise", format: "exe" }, actor),
      (err) => err.statusCode === 400,
    );

    // RBAC & cross-institute
    await assert.rejects(
      () =>
        generateAnalyticsExport(
          { reportType: "departmentWise", format: "csv" },
          { userId: String(oid()), role: "Student" },
        ),
      (err) => err.statusCode === 403,
    );
    await assert.rejects(
      () =>
        generateAnalyticsExport(
          { reportType: "departmentWise", format: "csv", institute_id: String(instB) },
          actor,
        ),
      (err) => err.statusCode === 403,
    );
  });
});
