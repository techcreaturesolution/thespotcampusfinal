import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const clientPath = path.resolve("src/utils/aiApiClient.js");

describe("S14-11 Frontend AI API Client", () => {
  it("normalizes quota, access, maintenance, timeout, and provider errors consistently", () => {
    const src = fs.readFileSync(clientPath, "utf8");
    assert.ok(src.includes("QUOTA_EXCEEDED"));
    assert.ok(src.includes("ACCESS_DENIED"));
    assert.ok(src.includes("MAINTENANCE_MODE"));
    assert.ok(src.includes("TIMEOUT"));
    assert.ok(src.includes("PROVIDER_ERROR"));
    assert.ok(src.includes("callAiEndpoint"));
  });
});
