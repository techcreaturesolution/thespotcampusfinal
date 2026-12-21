import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import tbl_offer from "../src/modules/offer/offer.model.js";
import tbl_offer_history_event from "../src/modules/offer/offerHistory.model.js";
import { tbl_offer_letter_template } from "../src/modules/offer/offerLetter.model.js";
import tbl_round_history_event from "../src/modules/interview/roundHistoryEvent.model.js";
import tbl_tpo from "../src/modules/tpo/tpo.model.js";
import { listOfferLetterTemplates } from "../src/modules/offer/offerLetter.service.js";
import { getOfferHistory } from "../src/modules/offer/offerHistory.service.js";
import {
  OFFER_HISTORY_CATEGORIES,
  OFFER_STATUS,
  ROUND_HISTORY_EVENT_SOURCE,
  ROUND_HISTORY_VISIBILITY,
} from "../src/utils/constants.js";

const originals = {
  templateFind: tbl_offer_letter_template.find,
  offerFindById: tbl_offer.findById,
  offerHistoryFind: tbl_offer_history_event.find,
  roundHistoryFind: tbl_round_history_event.find,
  tpoFindById: tbl_tpo.findById,
};

afterEach(() => {
  tbl_offer_letter_template.find = originals.templateFind;
  tbl_offer.findById = originals.offerFindById;
  tbl_offer_history_event.find = originals.offerHistoryFind;
  tbl_round_history_event.find = originals.roundHistoryFind;
  tbl_tpo.findById = originals.tpoFindById;
});

function oid() {
  return new mongoose.Types.ObjectId();
}

describe("Step 8 Gap Completion & Route Consistency", () => {
  test("1. listOfferLetterTemplates enforces institute scope and returns sorted templates", async () => {
    const instId = oid();
    const tpoId = oid();
    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer_letter_template.find = (filter) => {
      assert.equal(String(filter.institute_id), String(instId));
      return {
        sort: () => ({
          lean: async () => [
            { _id: oid(), title: "Standard v2", version: 2, is_active: true },
            { _id: oid(), title: "Standard v1", version: 1, is_active: false },
          ],
        }),
      };
    };

    const list = await listOfferLetterTemplates({}, { userId: String(tpoId), role: "TPO" });
    assert.equal(list.length, 2);
    assert.equal(list[0].version, 2);
  });

  test("2. getOfferHistory merges upstream OFFER, PACKAGE, and OFFER_LETTER events from roundHistory", async () => {
    const instId = oid();
    const tpoId = oid();
    const studentId = oid();
    const appId = oid();
    const offerId = oid();

    tbl_tpo.findById = async () => ({ _id: tpoId, institute_id: instId });
    tbl_offer.findById = async () => ({
      _id: offerId,
      institute_id: instId,
      student_id: studentId,
      application_id: appId,
      company_id: oid(),
      offer_number: "OFF-2026-999",
      status: OFFER_STATUS.SENT,
      response_history: [],
    });
    tbl_offer_history_event.find = async () => [];
    tbl_round_history_event.find = async (filter) => {
      assert.equal(filter.event_source, ROUND_HISTORY_EVENT_SOURCE.OFFER);
      return [
        {
          _id: oid(),
          application_id: appId,
          event_type: "OFFER_CREATED",
          event_status: "CREATED",
          title: "Offer Created",
          event_timestamp: new Date("2026-06-01T10:00:00Z"),
          actor_role: "TPO",
          visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
        },
        {
          _id: oid(),
          application_id: appId,
          event_type: "PACKAGE_CREATED",
          event_status: "CONFIGURED",
          title: "Package Added",
          event_timestamp: new Date("2026-06-01T10:05:00Z"),
          actor_role: "TPO",
          visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
        },
        {
          _id: oid(),
          application_id: appId,
          event_type: "OFFER_LETTER_ISSUED",
          event_status: "ISSUED",
          title: "Offer Letter Issued",
          event_timestamp: new Date("2026-06-01T10:10:00Z"),
          actor_role: "TPO",
          visibility: ROUND_HISTORY_VISIBILITY.CANDIDATE,
        },
      ];
    };

    const timeline = await getOfferHistory(
      String(offerId),
      {},
      { userId: String(studentId), role: "Student" },
    );
    assert.equal(timeline.items.length, 3);
    assert.equal(timeline.items[0].event_category, OFFER_HISTORY_CATEGORIES.OFFER);
    assert.equal(timeline.items[1].event_category, OFFER_HISTORY_CATEGORIES.PACKAGE);
    assert.equal(timeline.items[2].event_category, OFFER_HISTORY_CATEGORIES.LETTER);
  });

  test("3. routes.js mounts all canonical Step 8 route prefixes", () => {
    const routesSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/config/routes.js"),
      "utf8",
    );
    const appSrc = fs.readFileSync(
      path.resolve(process.cwd(), "src/app.js"),
      "utf8",
    );
    assert.match(routesSrc, /["']\/offers["']/);
    assert.match(routesSrc, /["']\/placement-policy["']/);
    assert.match(routesSrc, /["']\/placements["']/);
    assert.match(routesSrc, /["']\/offer-history["']/);
    assert.match(routesSrc, /["']\/student\/offers["']/);
    assert.match(appSrc, /app\.use\(["']\/api\/v1\/campus["']/);
    assert.match(appSrc, /app\.use\(["']\/api["']/);
  });
});
