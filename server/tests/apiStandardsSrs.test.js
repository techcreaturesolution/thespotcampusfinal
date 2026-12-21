import test from "node:test";
import assert from "node:assert/strict";
import request from "supertest";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-key-for-unit-tests";

const { app } = await import("../src/app.js");
const { buildPaginationMeta } = await import("../src/utils/apiResponse.js");

test("buildPaginationMeta calculates total_pages accurately", () => {
  assert.deepEqual(buildPaginationMeta({ page: 1, limit: 20, total: 125 }), {
    page: 1,
    limit: 20,
    total: 125,
    total_pages: 7,
  });
  assert.deepEqual(buildPaginationMeta({ page: 1, limit: 20, total: 0 }), {
    page: 1,
    limit: 20,
    total: 0,
    total_pages: 0,
  });
});

test("GET /api/v1/campus/test returns SRS Success Envelope", async () => {
  const res = await request(app).get("/api/v1/campus/test");
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(typeof res.body.message, "string");
  assert.ok("data" in res.body);
  assert.ok("meta" in res.body);
});

test("GET /api/test preserves backward-compatible legacy response", async () => {
  const res = await request(app).get("/api/test");
  assert.equal(res.status, 200);
  assert.equal(res.body.message, "The Spot Campus Final API v2.0 - Running");
});

test("GET /api/v1/campus/jobs unauthenticated returns SRS Error Envelope", async () => {
  const res = await request(app).get("/api/v1/campus/jobs");
  assert.equal(res.status, 401);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error_code, "AUTH_UNAUTHENTICATED");
  assert.ok(Array.isArray(res.body.errors));
});

test("GET /api/v1/campus/nonexistent returns 404 SRS Error Envelope", async () => {
  const res = await request(app).get("/api/v1/campus/nonexistent-route-xyz");
  assert.equal(res.status, 404);
  assert.equal(res.body.success, false);
  assert.equal(res.body.error_code, "ROUTE_NOT_FOUND");
  assert.ok(Array.isArray(res.body.errors));
});
