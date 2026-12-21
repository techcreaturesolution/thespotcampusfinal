import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-jwt-secret-key-for-unit-tests";
process.env.JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "1d";

const { createJWT } = await import("../src/utils/tokenUtils.js");
const { authenticateUser, requireTenantContext } = await import(
  "../src/middleware/authMiddleware.js"
);
const { resolveUserInstituteId, resolveCanonicalTpoInstituteId } = await import("../src/utils/instituteScope.js");
const { computeNeedsProfileSetup } = await import(
  "../src/modules/auth/user.controller.js"
);

function createMockReq({ token, headers = {} }) {
  return {
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    cookies: {},
  };
}

test("authenticateUser accepts matching X-Institution-ID for Student", async () => {
  const instId = new mongoose.Types.ObjectId().toString();
  const userId = new mongoose.Types.ObjectId().toString();
  const token = createJWT({
    userId,
    role: "Student",
    canonicalRole: "Student",
    permissions: [],
    scope: {},
    instituteId: instId,
  });

  const req = createMockReq({
    token,
    headers: { "x-institution-id": instId },
  });
  let nextCalled = false;
  await authenticateUser(req, {}, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.user.instituteId, instId);
});

test("authenticateUser rejects cross-institution X-Institution-ID for Student", async () => {
  const instId = new mongoose.Types.ObjectId().toString();
  const otherInstId = new mongoose.Types.ObjectId().toString();
  const userId = new mongoose.Types.ObjectId().toString();
  const token = createJWT({
    userId,
    role: "Student",
    canonicalRole: "Student",
    permissions: [],
    scope: {},
    instituteId: instId,
  });

  const req = createMockReq({
    token,
    headers: { "x-institution-id": otherInstId },
  });

  let capturedErr = null;
  await authenticateUser(req, {}, (err) => {
    capturedErr = err;
  });
  assert.match(capturedErr?.message || "", /Cross-institution access denied via X-Institution-ID/);
});

test("authenticateUser rejects invalid X-Institution-ID format", async () => {
  const instId = new mongoose.Types.ObjectId().toString();
  const token = createJWT({
    userId: new mongoose.Types.ObjectId().toString(),
    role: "TPO",
    canonicalRole: "TPO / Placement Officer",
    permissions: [],
    scope: {},
    instituteId: instId,
  });

  const req = createMockReq({
    token,
    headers: { "x-institution-id": "not-an-object-id" },
  });

  let capturedErr = null;
  await authenticateUser(req, {}, (err) => {
    capturedErr = err;
  });
  assert.match(capturedErr?.message || "", /Invalid X-Institution-ID header/);
});

test("authenticateUser allows Super Admin to scope via X-Institution-ID", async () => {
  const targetInstId = new mongoose.Types.ObjectId().toString();
  const token = createJWT({
    userId: new mongoose.Types.ObjectId().toString(),
    role: "Admin",
    canonicalRole: "Super Admin",
    permissions: [],
    scope: {},
    instituteId: null,
  });

  const req = createMockReq({
    token,
    headers: { "x-institution-id": targetInstId },
  });
  let nextCalled = false;
  await authenticateUser(req, {}, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.user.instituteId, targetInstId);
});

test("requireTenantContext enforces instituteId for non-Super-Admin", () => {
  assert.throws(
    () =>
      requireTenantContext(
        { user: { userId: "1", role: "TPO", canonicalRole: "TPO / Placement Officer" } },
        {},
        () => {},
      ),
    /Tenant institution context is required/,
  );

  let ok = false;
  requireTenantContext(
    { user: { userId: "1", role: "Admin", canonicalRole: "Super Admin" } },
    {},
    () => {
      ok = true;
    },
  );
  assert.equal(ok, true);
});

test("resolveUserInstituteId & computeNeedsProfileSetup behave as expected", () => {
  const cid = new mongoose.Types.ObjectId().toString();
  assert.equal(
    resolveUserInstituteId({ college_id: cid }, "Student", {}),
    cid,
  );
  assert.equal(
    resolveUserInstituteId({ _id: cid }, "College Admin", {}),
    cid,
  );
  assert.equal(
    resolveCanonicalTpoInstituteId({ tpo_college_id: { _id: new mongoose.Types.ObjectId(cid), college_name: "ABC" } }),
    cid,
  );
  assert.equal(
    resolveUserInstituteId({ tpo_college_id: { _id: new mongoose.Types.ObjectId(cid), college_name: "ABC" } }, "TPO / Placement Officer", {}),
    cid,
  );
  assert.equal(
    computeNeedsProfileSetup({ provisioning_mode: "INVITATION", profile_setup_completed: false }, "Recruiter / Company HR"),
    true,
  );
  assert.equal(
    computeNeedsProfileSetup({ provisioning_mode: "INVITATION", profile_setup_completed: true }, "Recruiter / Company HR"),
    false,
  );
  assert.equal(
    computeNeedsProfileSetup({ profile_setup_completed: false }, "Super Admin"),
    false,
  );
});
