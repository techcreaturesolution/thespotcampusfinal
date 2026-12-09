import assert from "node:assert/strict";
import test from "node:test";
import {
  listApiProducts,
  listApiVersions,
  validateWebhookUrl,
} from "../src/modules/enterpriseApi/enterpriseApi.service.js";

test("validateWebhookUrl blocks localhost and private IP ranges (SSRF protection)", () => {
  assert.throws(() => validateWebhookUrl("http://localhost:8080/hook"), /SSRF protection/i);
  assert.throws(() => validateWebhookUrl("http://127.0.0.1/hook"), /SSRF protection/i);
  assert.throws(() => validateWebhookUrl("http://192.168.1.10/hook"), /SSRF protection/i);
  assert.equal(validateWebhookUrl("https://hooks.example.com/events"), "https://hooks.example.com/events");
});

test("listApiProducts and listApiVersions return catalog and v1", () => {
  assert.ok(listApiProducts().length >= 5);
  assert.equal(listApiVersions()[0].version, "v1");
});

import { getEnterpriseApiAnalytics, updateClientStatus } from "../src/modules/enterpriseApi/enterpriseApi.service.js";

test("enterpriseApi enforces institution context for non-SuperAdmin", async () => {
  await assert.rejects(
    () => updateClientStatus({ user: { _id: "u1", role: "Admin" }, clientId: "c1", status: "ACTIVE" }),
    /missing institution context/i,
  );
  await assert.rejects(
    () => getEnterpriseApiAnalytics({ user: { _id: "u1", role: "Admin" } }),
    /missing institution context/i,
  );
});
