import { describe, it } from "node:test";
import assert from "node:assert/strict";
import zlib from "zlib";
import mongoose from "mongoose";
import { parseResumeDocument } from "../src/modules/resumeAnalysis/resumeParser.service.js";
import {
  analyzeResume,
  approveSectionRewrite,
  deleteMyResume,
  generateSectionRewrite,
  uploadOrReplaceResume,
} from "../src/modules/resumeAnalysis/resumeAnalysis.service.js";
import {
  tbl_resume_analysis,
  tbl_resume_rewrite,
  tbl_uploaded_resume,
} from "../src/modules/resumeAnalysis/resumeAnalysis.model.js";
import { setCareerAiProviderForTest } from "../src/modules/careerAssistant/aiProvider.service.js";
import tbl_student from "../src/modules/student/student.model.js";
import { tbl_readiness_config, tbl_student_readiness_history } from "../src/modules/readiness/readiness.model.js";
import tbl_student_readiness_score from "../src/modules/readiness/readiness.model.js";
import tbl_skill_gap_snapshot from "../src/modules/readiness/skillGap.model.js";
import tbl_improvement_recommendation from "../src/modules/readiness/recommendation.model.js";
import tbl_job from "../src/modules/job/job.model.js";
import { tbl_career_preference } from "../src/modules/careerAssistant/careerAssistant.model.js";

function makeChain(result) {
  const c = {
    select() { return c; },
    populate() { return c; },
    sort() { return c; },
    limit() { return c; },
    lean: async () => result,
    then(onFulfilled, onRejected) {
      return Promise.resolve(result).then(onFulfilled, onRejected);
    },
  };
  return c;
}

async function withMocks(mocks, fn) {
  const saved = [];
  for (const [obj, key, impl] of mocks) {
    saved.push([obj, key, Object.getOwnPropertyDescriptor(obj, key)]);
    obj[key] = impl;
  }
  try {
    return await fn();
  } finally {
    setCareerAiProviderForTest(null);
    for (const [obj, key, desc] of saved.reverse()) {
      if (desc) Object.defineProperty(obj, key, desc);
      else delete obj[key];
    }
  }
}

function buildMinimalPdfBuffer(lines = []) {
  const content = lines.map((l) => `(${l}) Tj`).join("\n");
  const compressed = zlib.deflateSync(Buffer.from(`BT\n${content}\nET`, "latin1"));
  return Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj << /Type /Page >> endobj\nstream\n", "latin1"),
    compressed,
    Buffer.from("\nendstream\n%%EOF", "latin1"),
  ]);
}

function buildMinimalDocxBuffer(xmlBody) {
  const name = Buffer.from("word/document.xml", "utf8");
  const compressed = zlib.deflateRawSync(Buffer.from(xmlBody, "utf8"));
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(8, 8);
  header.writeUInt32LE(compressed.length, 18);
  header.writeUInt32LE(Buffer.byteLength(xmlBody, "utf8"), 22);
  header.writeUInt16LE(name.length, 26);
  return Buffer.concat([header, name, compressed]);
}

describe("S14-02 Resume Analysis", () => {
  it("parses PDF and DOCX resumes and rejects invalid or encrypted files", () => {
    const pdfBuf = buildMinimalPdfBuffer([
      "Professional Summary",
      "Backend developer experienced in Node.js and MongoDB",
      "Technical Skills",
      "Node.js, MongoDB, React, Docker",
      "Projects",
      "Campus Placement Portal built with Express and React",
    ]);
    const parsedPdf = parseResumeDocument(pdfBuf, "resume.pdf", "application/pdf");
    assert.equal(parsedPdf.format, "PDF");
    assert.equal(parsedPdf.sections.technical_skills.present, true);
    assert.equal(parsedPdf.sections.projects.present, true);

    const docxBuf = buildMinimalDocxBuffer(
      "<w:document><w:body><w:p>Education</w:p><w:p>B.Tech Computer Engineering</w:p><w:p>Technical Skills</w:p><w:p>Python, SQL</w:p></w:body></w:document>"
    );
    const parsedDocx = parseResumeDocument(
      docxBuf,
      "resume.docx",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    assert.equal(parsedDocx.format, "DOCX");
    assert.equal(parsedDocx.sections.education.present, true);

    assert.throws(() => parseResumeDocument(Buffer.from("MZ_EXE"), "evil.exe", "application/octet-stream"));
    assert.throws(() => parseResumeDocument(Buffer.from("%PDF-1.4 /Encrypt << >>", "latin1"), "locked.pdf", "application/pdf"));
  });

  it("enforces student ownership (IDOR) on resume delete, analyze, and rewrite", async () => {
    const stuA = new mongoose.Types.ObjectId();
    const stuB = new mongoose.Types.ObjectId();
    const resId = new mongoose.Types.ObjectId();

    await withMocks(
      [[tbl_uploaded_resume, "findById", () => makeChain({ _id: resId, student_id: stuB, is_deleted: false })]],
      async () => {
        await assert.rejects(() => deleteMyResume(resId, { userId: stuA, role: "Student" }), (e) => e.statusCode === 403);
        await assert.rejects(() => analyzeResume(resId, { userId: stuA, role: "Student" }), (e) => e.statusCode === 403);
        await assert.rejects(
          () => generateSectionRewrite(resId, { userId: stuA, role: "Student" }, { original_text: "Hello" }),
          (e) => e.statusCode === 403,
        );
      },
    );
  });

  it("uploads, replaces, analyzes against JD & Step 13 verified skills, and requires approval for rewrites", async () => {
    const stuId = new mongoose.Types.ObjectId();
    const resId = new mongoose.Types.ObjectId();
    const rwId = new mongoose.Types.ObjectId();
    const actor = { userId: stuId, role: "Student" };

    setCareerAiProviderForTest(async () => ({
      text: "Structured resume feedback grounded in verified skills.",
      provider: "mock-ai",
      model: "mock-gpt",
      fallback_used: false,
    }));

    const pdfBuf = buildMinimalPdfBuffer([
      "Education",
      "B.Tech CS",
      "Technical Skills",
      "Node.js, React",
      "Projects",
      "Built REST API in Node.js",
    ]);

    const storedResume = {
      _id: resId,
      student_id: stuId,
      version_number: 2,
      extracted_text: "Education\nB.Tech CS\nTechnical Skills\nNode.js, React\nProjects\nBuilt REST API in Node.js",
      extracted_sections: {
        education: { label: "Education", present: true, line_count: 1, source_text: "B.Tech CS" },
        technical_skills: { label: "Technical Skills", present: true, line_count: 1, source_text: "Node.js, React" },
        projects: { label: "Projects", present: true, line_count: 1, source_text: "Built REST API in Node.js" },
      },
      extraction_confidence: "HIGH",
      extraction_warnings: [],
      is_deleted: false,
    };

    await withMocks(
      [
        [tbl_uploaded_resume, "findOne", () => makeChain({ _id: new mongoose.Types.ObjectId(), version_number: 1 })],
        [tbl_uploaded_resume, "updateMany", async () => ({ modifiedCount: 1 })],
        [tbl_uploaded_resume, "create", async (doc) => ({ _id: resId, ...doc })],
        [tbl_uploaded_resume, "findById", () => makeChain(storedResume)],
        [tbl_resume_analysis, "findOne", () => makeChain(null)],
        [tbl_resume_analysis, "create", async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc })],
        [tbl_resume_rewrite, "create", async (doc) => ({ _id: rwId, ...doc })],
        [tbl_resume_rewrite, "findById", () => makeChain({ _id: rwId, student_id: stuId, status: "PENDING_REVIEW" })],
        [tbl_resume_rewrite, "findOneAndUpdate", () => makeChain({ _id: rwId, student_id: stuId, status: "APPROVED" })],
        [tbl_student, "findById", () => makeChain({ _id: stuId, student_name: "Aarav", student_skills: "React" })],
        [tbl_career_preference, "findOne", () => makeChain(null)],
        [tbl_readiness_config, "findOne", () => makeChain({ config_version: 1 })],
        [tbl_student_readiness_score, "findOne", () => makeChain({ overall_score: 74, readiness_level: "Ready", calculation_status: "CALCULATED" })],
        [tbl_student_readiness_history, "find", () => makeChain([])],
        [tbl_skill_gap_snapshot, "findOne", () => makeChain({ possessed_skills: [{ skill_name: "Python" }] })],
        [tbl_improvement_recommendation, "find", () => makeChain([])],
        [tbl_job, "find", () => makeChain([])],
      ],
      async () => {
        const up = await uploadOrReplaceResume(actor, {
          originalname: "aarav.pdf",
          mimetype: "application/pdf",
          buffer: pdfBuf,
        });
        assert.equal(up.resume.version_number, 2);

        const an = await analyzeResume(resId, actor, {
          job_description: "Looking for Node.js, Python, Docker developer",
          target_role: "Backend Engineer",
        });
        assert.ok(an.analysis.quality_score > 0);
        assert.ok(an.analysis.skill_classification.resume_mentioned.includes("Node.js"));
        assert.equal(an.analysis.job_match.source, "USER_PROVIDED_JD");
        assert.ok(an.analysis.ats_analysis.disclaimer.includes("differs across platforms"));

        const rw = await generateSectionRewrite(resId, actor, {
          section_name: "Professional Summary",
          original_text: "Final year CS student.",
        });
        assert.equal(rw.approval_required, true);
        assert.equal(rw.rewrite.status, "PENDING_REVIEW");

        const app = await approveSectionRewrite(rwId, actor);
        assert.equal(app.rewrite.status, "APPROVED");
      },
    );
  });
});
