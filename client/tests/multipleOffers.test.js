import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildComparisonRows,
  sortOffersList,
  summarizeOffersPortfolio,
} from "../src/utils/multipleOffers.js";

describe("S8-05 Client Multiple Offers Utilities & Route Wiring", () => {
  test("summarizeOffersPortfolio computes counts and accepted lock state", () => {
    const summary = summarizeOffersPortfolio([
      { _id: "1", status: "SENT", response_status: "PENDING" },
      { _id: "2", status: "ACCEPTED", response_status: "ACCEPTED" },
      { _id: "3", status: "DECLINED", response_status: "DECLINED" },
      { _id: "4", status: "EXPIRED" },
    ]);

    assert.equal(summary.total, 4);
    assert.equal(summary.pending, 1);
    assert.equal(summary.accepted, 1);
    assert.equal(summary.declined, 1);
    assert.equal(summary.expired, 1);
    assert.equal(summary.has_accepted_offer, true);
    assert.equal(summary.has_accepted_conflict, false);
  });

  test("sortOffersList sorts by highest_ctc and lowest_ctc using package_breakdown", () => {
    const offers = [
      { _id: "a", ctc: 900000 },
      { _id: "b", ctc: 1000000, package_breakdown: { total_ctc: 1600000 } },
      { _id: "c", ctc: 1200000 },
    ];

    const highest = sortOffersList(offers, "highest_ctc");
    assert.deepEqual(
      highest.map((o) => o._id),
      ["b", "c", "a"],
    );

    const lowest = sortOffersList(offers, "lowest_ctc");
    assert.deepEqual(
      lowest.map((o) => o._id),
      ["a", "c", "b"],
    );
  });

  test("buildComparisonRows formats comparison metrics from package_breakdown", () => {
    const rows = buildComparisonRows([
      {
        _id: "o1",
        offer_number: "OFF-101",
        company_name: "Alpha",
        job_title: "SDE",
        status: "SENT",
        package_breakdown: {
          total_ctc: 1500000,
          fixed_ctc: 1200000,
          variable_pay: 200000,
          joining_bonus: 100000,
          currency: "INR",
        },
      },
    ]);

    assert.equal(rows[0].ctc, 1500000);
    assert.equal(rows[0].fixed_compensation, 1200000);
    assert.equal(rows[0].bonus, 100000);
  });

  test("App.jsx wires StudentOffersPortfolioPage at student/offers-portfolio", () => {
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/App.jsx"),
      "utf8",
    );
    assert.match(appSource, /StudentOffersPortfolioPage/);
    assert.match(appSource, /student\/offers-portfolio/);
  });
});
