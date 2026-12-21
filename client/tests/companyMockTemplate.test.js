import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(__dirname, "..");

describe("S10-04 Company-Specific Mock Templates Frontend Wiring", () => {
  test("CompanyMockTemplateManager is wired into TpoDashboard and CollegeDashboard", () => {
    const mgrSrc = fs.readFileSync(
      path.join(clientRoot, "src/tpo/components/CompanyMockTemplateManager.jsx"),
      "utf8",
    );
    const tpoDash = fs.readFileSync(
      path.join(clientRoot, "src/tpo/pages/TpoPracticeHubPage.jsx"),
      "utf8",
    );
    const collegeDash = fs.readFileSync(
      path.join(clientRoot, "src/college/pages/CollegeDashboard.jsx"),
      "utf8",
    );
    assert.ok(mgrSrc.includes("/company-mock-templates"));
    assert.ok(mgrSrc.includes("/company-mock-templates/analytics"));
    assert.ok(tpoDash.includes("CompanyMockTemplateManager"));
    assert.ok(collegeDash.includes("CompanyMockTemplateManager"));
  });

  test("StudentCompanyMocks is wired into App.jsx and PreparationDashboard.jsx", () => {
    const stuSrc = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/StudentCompanyMocks.jsx"),
      "utf8",
    );
    const appSrc = fs.readFileSync(path.join(clientRoot, "src/App.jsx"), "utf8");
    const prepDash = fs.readFileSync(
      path.join(clientRoot, "src/student/pages/preparation/PreparationDashboard.jsx"),
      "utf8",
    );
    assert.ok(stuSrc.includes("/company-mock-templates/student/dashboard"));
    assert.ok(stuSrc.includes("/dashboard/student/preparation/take-test/"));
    assert.ok(appSrc.includes("student/preparation/company-mocks"));
    assert.ok(prepDash.includes("/dashboard/student/preparation/company-mocks"));
  });
});
