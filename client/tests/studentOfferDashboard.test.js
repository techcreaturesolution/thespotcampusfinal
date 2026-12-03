import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  getClassificationBadge,
  getFriendlyOfferError,
  isDeadlineApproaching,
  isDeadlinePassed,
} from "../src/utils/studentOfferDashboard.js";

describe("S8-12 Client Student Offer Dashboard Helpers & Wiring", () => {
  test("classification badges and deadline helpers behave accurately", () => {
    assert.equal(getClassificationBadge("SUPER_DREAM").label, "SUPER DREAM");
    assert.equal(getClassificationBadge("DREAM_COMPANY").label, "DREAM");
    assert.equal(getClassificationBadge("NORMAL").label, "NORMAL");

    const now = new Date("2026-12-03T10:00:00Z");
    assert.equal(isDeadlineApproaching("2026-12-05T10:00:00Z", now), true);
    assert.equal(isDeadlinePassed("2026-12-01T10:00:00Z", now), true);
    assert.equal(isDeadlinePassed("2026-12-10T10:00:00Z", now), false);
    assert.match(getFriendlyOfferError({ response: { status: 403 } }), /not authorized/i);
  });

  test("StudentOffersPortfolioPage and StudentOffersPage are wired for S8-12", () => {
    const portfolioSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/student/pages/StudentOffersPortfolioPage.jsx"),
      "utf8",
    );
    assert.match(portfolioSrc, /My Offers Dashboard/);
    assert.match(portfolioSrc, /Placement Confirmed/);
    assert.match(portfolioSrc, /\/offers\/\$\{actionOffer\._id\}\/accept/);

    const detailSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/student/pages/StudentOffersPage.jsx"),
      "utf8",
    );
    assert.match(detailSrc, /StudentOffersPortfolioPage/);
  });
});
