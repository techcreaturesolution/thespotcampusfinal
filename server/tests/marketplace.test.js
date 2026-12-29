import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import mongoose from "mongoose";
import Opportunity from "../src/modules/marketplace/opportunity.model.js";
import opportunityRouter from "../src/modules/marketplace/opportunity.route.js";

test("Marketplace enforces institute_id tenant isolation on list and apply", async () => {
  const instA = new mongoose.Types.ObjectId();
  const instB = new mongoose.Types.ObjectId();
  const tpoA = new mongoose.Types.ObjectId();
  const studentB = new mongoose.Types.ObjectId();

  const origFind = Opportunity.find;
  const origFindById = Opportunity.findById;

  let capturedFilter = null;
  Opportunity.find = (filter) => {
    capturedFilter = filter;
    return {
      sort: () => ({
        lean: async () => [],
      }),
    };
  };

  Opportunity.findById = async () => ({
    _id: new mongoose.Types.ObjectId(),
    institute_id: instA,
    status: "PUBLISHED",
    applicants: [],
  });

  const makeApp = (user) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
    app.use("/api/opportunities", opportunityRouter);
    return app;
  };

  try {
    const appB = makeApp({ userId: String(studentB), role: "Student", institute_id: String(instB) });
    const listRes = await request(appB).get("/api/opportunities");
    assert.equal(listRes.status, 200);
    assert.equal(String(capturedFilter.institute_id), String(instB));

    const applyRes = await request(appB).post(`/api/opportunities/${new mongoose.Types.ObjectId()}/apply`).send({});
    assert.equal(applyRes.status, 403);

    const appA = makeApp({ userId: String(tpoA), role: "TPO", institute_id: String(instA) });
    assert.ok(appA);
  } finally {
    Opportunity.find = origFind;
    Opportunity.findById = origFindById;
  }
});
