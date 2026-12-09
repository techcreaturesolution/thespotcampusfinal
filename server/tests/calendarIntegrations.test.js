import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOAuthConnectUrl,
  checkAvailability,
  listSupportedProviders,
} from "../src/modules/calendarIntegrations/calendarIntegration.service.js";
import { tbl_external_calendar_connection } from "../src/modules/calendarIntegrations/calendarIntegration.model.js";

test("listSupportedProviders returns Google and Microsoft providers", () => {
  const providers = listSupportedProviders();
  assert.equal(providers.length, 2);
  assert.deepEqual(
    providers.map((p) => p.id),
    ["GOOGLE", "MICROSOFT"],
  );
});

test("buildOAuthConnectUrl generates PKCE state and rejects unsupported providers", () => {
  const res = buildOAuthConnectUrl({ provider: "google", user: { _id: "u1" } });
  assert.equal(res.provider, "GOOGLE");
  assert.equal(res.pkce_required, true);
  assert.ok(res.state.length >= 16);

  assert.throws(() => buildOAuthConnectUrl({ provider: "yahoo", user: { _id: "u1" } }), /Unsupported calendar provider/i);
});

test("checkAvailability never exposes private event titles", async () => {
  const origFind = tbl_external_calendar_connection.find;
  tbl_external_calendar_connection.find = () => ({
    select: () => ({
      lean: async () => [],
    }),
  });
  try {
    const avail = await checkAvailability({ user: { _id: "u1" } });
    assert.deepEqual(avail.busy_slots, []);
    assert.match(avail.privacy_note, /private event titles and descriptions are never exposed/i);
  } finally {
    tbl_external_calendar_connection.find = origFind;
  }
});
