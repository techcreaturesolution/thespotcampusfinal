import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";

const mocks = vi.hoisted(() => ({
  find: vi.fn(),
  findById: vi.fn(),
  findByIdAndUpdate: vi.fn(),
  findByIdAndDelete: vi.fn(),
  create: vi.fn(),
  isEmailExists: vi.fn(),
  jobFind: vi.fn(),
  jobDeleteMany: vi.fn(),
  appDeleteMany: vi.fn(),
  interviewDeleteMany: vi.fn(),
  roundDeleteMany: vi.fn(),
  examDeleteMany: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock("../src/modules/company/company.model.js", () => ({
  default: {
    find: mocks.find,
    findById: mocks.findById,
    findByIdAndUpdate: mocks.findByIdAndUpdate,
    findByIdAndDelete: mocks.findByIdAndDelete,
    create: mocks.create,
  },
}));
vi.mock("../src/modules/job/job.model.js", () => ({
  default: { find: mocks.jobFind, deleteMany: mocks.jobDeleteMany },
}));
vi.mock("../src/modules/application/application.model.js", () => ({
  default: { deleteMany: mocks.appDeleteMany },
}));
vi.mock("../src/modules/interview/interview.model.js", () => ({
  default: { deleteMany: mocks.interviewDeleteMany },
}));
vi.mock("../src/modules/interview/round.model.js", () => ({
  default: { deleteMany: mocks.roundDeleteMany },
}));
vi.mock("../src/modules/exam/exam.model.js", () => ({
  default: { deleteMany: mocks.examDeleteMany },
}));
vi.mock("../src/utils/emailCheck.js", () => ({
  isEmailExists: mocks.isEmailExists,
}));
vi.mock("cloudinary", () => ({
  default: { v2: { uploader: { destroy: mocks.destroy, upload: vi.fn() } } },
}));

import companyRouter from "../src/modules/company/company.route.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import { createJWT } from "../src/utils/tokenUtils.js";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/company", companyRouter);
  app.use(errorHandlerMiddleware);
  return app;
}

describe("Task 3: Company Security, Referential Integrity & Global Error Handler", () => {
  let app;
  const compId = new mongoose.Types.ObjectId().toString();
  const otherCompId = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();
  const jobId = new mongoose.Types.ObjectId().toString();

  beforeEach(() => {
    process.env.JWT_SECRET = "test_secret_company_v2";
    process.env.JWT_EXPIRES_IN = "1d";
    vi.clearAllMocks();
    app = buildApp();
    mocks.find.mockReturnValue({ sort: async () => [] });
    mocks.isEmailExists.mockResolvedValue(false);
    mocks.create.mockImplementation(async (d) => ({ _id: compId, ...d }));
    mocks.findById.mockResolvedValue({ _id: compId, company_name: "Acme", company_logoPublicID: "logo_1" });
    mocks.findByIdAndUpdate.mockImplementation(async (_id, upd) => ({ _id: compId, ...upd.$set }));
    mocks.findByIdAndDelete.mockResolvedValue({ _id: compId, company_logoPublicID: "logo_1" });
    mocks.jobFind.mockResolvedValue([{ _id: jobId }]);
    mocks.interviewDeleteMany.mockResolvedValue({ deletedCount: 1 });
    mocks.roundDeleteMany.mockResolvedValue({ deletedCount: 1 });
    mocks.appDeleteMany.mockResolvedValue({ deletedCount: 2 });
    mocks.examDeleteMany.mockResolvedValue({ deletedCount: 1 });
    mocks.jobDeleteMany.mockResolvedValue({ deletedCount: 1 });
    mocks.destroy.mockResolvedValue({ result: "ok" });
  });

  it("1-3: Unauthenticated GET /api/company returns 401, non-Admin returns 403, Admin returns 200", async () => {
    expect((await request(app).get("/api/company")).status).toBe(401);
    const compTok = createJWT({ userId: compId, role: "Company" });
    expect((await request(app).get("/api/company").set("Authorization", `Bearer ${compTok}`)).status).toBe(403);
    const adminTok = createJWT({ userId: adminId, role: "Admin" });
    expect((await request(app).get("/api/company").set("Authorization", `Bearer ${adminTok}`)).status).toBe(200);
  });

  it("4-5 & 8: Enforces IDOR on GET/PATCH and returns 400 on invalid ObjectIds", async () => {
    const compTok = createJWT({ userId: compId, role: "Company" });
    expect((await request(app).get("/api/company/invalid-id").set("Authorization", `Bearer ${compTok}`)).status).toBe(400);
    expect((await request(app).get(`/api/company/${otherCompId}`).set("Authorization", `Bearer ${compTok}`)).status).toBe(403);
    expect((await request(app).patch(`/api/company/${otherCompId}`).set("Authorization", `Bearer ${compTok}`).send({ company_name: "X" })).status).toBe(403);
    expect((await request(app).get(`/api/company/${compId}`).set("Authorization", `Bearer ${compTok}`)).status).toBe(200);
  });

  it("6-7: Company update blocks protected field mass assignment & role/verification changes", async () => {
    const compTok = createJWT({ userId: compId, role: "Company" });
    const res = await request(app)
      .patch(`/api/company/${compId}`)
      .set("Authorization", `Bearer ${compTok}`)
      .send({
        company_name: "Updated Corp",
        role: "Admin",
        company_verified: "Approved",
        company_status: "Inactive",
        company_password: "hacked",
        $set: { role: "Admin" },
      });
    expect(res.status).toBe(200);
    const setPayload = mocks.findByIdAndUpdate.mock.calls[0][1].$set;
    expect(setPayload).toEqual({ company_name: "Updated Corp" });
  });

  it("Admin update allows canonical company_verified & company_status changes", async () => {
    const adminTok = createJWT({ userId: adminId, role: "Admin" });
    const res = await request(app)
      .patch(`/api/company/${compId}`)
      .set("Authorization", `Bearer ${adminTok}`)
      .send({ company_verified: "Approved", company_status: "1" });
    expect(res.status).toBe(200);
    const setPayload = mocks.findByIdAndUpdate.mock.calls[0][1].$set;
    expect(setPayload).toEqual({ company_verified: "Approved", company_status: "1" });
  });

  it("9: Invalid verification statuses return 400 and legacy '1' normalizes to 'Approved'", async () => {
    const adminTok = createJWT({ userId: adminId, role: "Admin" });
    expect((await request(app).patch(`/api/company/${compId}/status/BadStatus`).set("Authorization", `Bearer ${adminTok}`)).status).toBe(400);
    const ok = await request(app).patch(`/api/company/${compId}/status/1`).set("Authorization", `Bearer ${adminTok}`);
    expect(ok.status).toBe(200);
    expect(mocks.findByIdAndUpdate.mock.calls[0][1].$set.company_verified).toBe("Approved");
  });

  it("10-11: Only Admin can delete companies and all dependent recruitment records are cleaned", async () => {
    const compTok = createJWT({ userId: compId, role: "Company" });
    const adminTok = createJWT({ userId: adminId, role: "Admin" });

    expect((await request(app).delete(`/api/company/${compId}`).set("Authorization", `Bearer ${compTok}`)).status).toBe(403);
    const del = await request(app).delete(`/api/company/${compId}`).set("Authorization", `Bearer ${adminTok}`);
    expect(del.status).toBe(200);
    expect(mocks.interviewDeleteMany).toHaveBeenCalledTimes(1);
    expect(mocks.roundDeleteMany).toHaveBeenCalledTimes(1);
    expect(mocks.appDeleteMany).toHaveBeenCalledTimes(1);
    expect(mocks.examDeleteMany).toHaveBeenCalledTimes(1);
    expect(mocks.jobDeleteMany).toHaveBeenCalledTimes(1);
    expect(mocks.findByIdAndDelete).toHaveBeenCalledTimes(1);
    expect(mocks.destroy).toHaveBeenCalledWith("logo_1");
  });

  it("12: Database failure during dependent cleanup does NOT delete tbl_company", async () => {
    const adminTok = createJWT({ userId: adminId, role: "Admin" });
    mocks.appDeleteMany.mockRejectedValueOnce(new Error("Simulated DB failure"));

    const del = await request(app).delete(`/api/company/${compId}`).set("Authorization", `Bearer ${adminTok}`);
    expect(del.status).toBe(500);
    expect(mocks.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it("13: Cloudinary failure after DB deletion is handled safely without 500", async () => {
    const adminTok = createJWT({ userId: adminId, role: "Admin" });
    mocks.destroy.mockRejectedValueOnce(new Error("Cloudinary timeout"));

    const del = await request(app).delete(`/api/company/${compId}`).set("Authorization", `Bearer ${adminTok}`);
    expect(del.status).toBe(200);
    expect(del.body.storageWarning).toBe("Cloudinary timeout");
  });

  it("14: Company registration validates inputs, hashes password, and forces Pending/Company", async () => {
    expect((await request(app).post("/api/company").send({ company_name: "X" })).status).toBe(400);
    const res = await request(app).post("/api/company").send({
      company_name: "New Co",
      company_email: "HR@NewCo.com",
      company_password: "secret123",
      role: "Admin",
      company_verified: "Approved",
    });
    expect(res.status).toBe(201);
    const created = mocks.create.mock.calls[0][0];
    expect(created.company_email).toBe("hr@newco.com");
    expect(created.company_password).not.toBe("secret123");
    expect(created.role).toBe("Company");
    expect(created.company_verified).toBe("Pending");
  });
});
