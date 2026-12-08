import zlib from "zlib";
import crypto from "crypto";

export const MAX_RESUME_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const SECTION_PATTERNS = [
  { key: "personal_contact", label: "Personal and Contact Information", regex: /^(personal\s+details|contact|contact\s+information)$/i },
  { key: "professional_summary", label: "Professional Summary", regex: /^(summary|professional\s+summary|career\s+objective|objective|profile|about\s+me)$/i },
  { key: "education", label: "Education", regex: /^(education|academic\s+background|qualifications|academics)$/i },
  { key: "technical_skills", label: "Technical Skills", regex: /^(skills|technical\s+skills|core\s+competencies|technologies)$/i },
  { key: "programming_languages", label: "Programming Languages", regex: /^(programming\s+languages|languages)$/i },
  { key: "projects", label: "Projects", regex: /^(projects|academic\s+projects|personal\s+projects|key\s+projects)$/i },
  { key: "internships", label: "Internship Experience", regex: /^(internships?|internship\s+experience)$/i },
  { key: "work_experience", label: "Work Experience", regex: /^(experience|work\s+experience|employment\s+history)$/i },
  { key: "certifications", label: "Certifications", regex: /^(certifications?|licenses?\s+&\s+certifications?)$/i },
  { key: "achievements", label: "Achievements", regex: /^(achievements?|awards?|honors?)$/i },
  { key: "training", label: "Training", regex: /^(training|workshops?|bootcamps?)$/i },
  { key: "extracurricular", label: "Extracurricular Activities", regex: /^(extracurricular(\s+activities)?|activities|leadership)$/i },
  { key: "publications", label: "Publications", regex: /^(publications?|research\s+papers?)$/i },
];

export function validateResumeFileBuffer(buffer, originalName = "", mimeType = "") {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("Uploaded resume file is empty or unreadable.");
  }
  if (buffer.length > MAX_RESUME_SIZE_BYTES) {
    throw new Error("Resume file exceeds maximum allowed size of 5 MB.");
  }

  const ext = String(originalName).toLowerCase().split(".").pop();
  const isPdf = buffer.subarray(0, 5).toString("latin1") === "%PDF-";
  const isZip = buffer[0] === 0x50 && buffer[1] === 0x4b && (buffer[2] === 0x03 || buffer[2] === 0x05);

  if (ext === "pdf" || mimeType === "application/pdf") {
    if (!isPdf) throw new Error("Invalid or corrupted PDF file (missing %PDF- signature).");
    const raw = buffer.toString("latin1");
    if (/\/Encrypt\b/.test(raw)) {
      throw new Error("Password-protected or encrypted PDFs are not supported. Please upload an unlocked PDF.");
    }
    return { format: "PDF", checksum: crypto.createHash("sha256").update(buffer).digest("hex") };
  }

  if (ext === "docx" || mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    if (!isZip) throw new Error("Invalid or corrupted DOCX file (missing ZIP signature).");
    return { format: "DOCX", checksum: crypto.createHash("sha256").update(buffer).digest("hex") };
  }

  throw new Error("Unsupported file format. Only PDF and DOCX resumes are supported.");
}

function extractTextFromPdfBuffer(buffer) {
  const raw = buffer.toString("latin1");
  const pageMatches = raw.match(/\/Type\s*\/Page\b/g);
  const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1);

  const chunks = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match;
  while ((match = streamRegex.exec(raw)) !== null) {
    const streamBytes = Buffer.from(match[1], "latin1");
    let decoded = "";
    try {
      decoded = zlib.inflateSync(streamBytes).toString("latin1");
    } catch {
      try {
        decoded = zlib.inflateRawSync(streamBytes).toString("latin1");
      } catch {
        decoded = match[1];
      }
    }

    // Extract PDF text operators: (text) Tj or [(text)] TJ
    const tjMatches = decoded.match(/\(([^()]*)\)\s*Tj/g) || [];
    for (const tj of tjMatches) {
      const inner = tj.replace(/^\(/, "").replace(/\)\s*Tj$/, "");
      if (inner.trim()) chunks.push(inner.replace(/\\([()\\])/g, "$1"));
    }
    const tjArrMatches = decoded.match(/\[([^\]]*)\]\s*TJ/g) || [];
    for (const arr of tjArrMatches) {
      const parts = arr.match(/\(([^()]*)\)/g) || [];
      const joined = parts.map((p) => p.slice(1, -1).replace(/\\([()\\])/g, "$1")).join("");
      if (joined.trim()) chunks.push(joined);
    }
  }

  // Fallback for plain text streams if no Tj operators found
  let text = chunks.join("\n").trim();
  if (!text) {
    const fallbackMatches = raw.match(/\(([^()\r\n]{3,})\)/g) || [];
    text = fallbackMatches
      .map((s) => s.slice(1, -1))
      .filter((s) => /[a-zA-Z]{2,}/.test(s))
      .join("\n")
      .trim();
  }

  return {
    text,
    pageCount,
    hasHeaderFooterRisk: false,
    hasTableLayoutRisk: false,
  };
}

function extractTextFromDocxBuffer(buffer) {
  // Parse ZIP local file headers to locate word/document.xml, word/header*.xml, word/footer*.xml
  let offset = 0;
  let documentXml = "";
  let hasHeaderFooterRisk = false;

  while (offset + 30 <= buffer.length) {
    const sig = buffer.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;

    const compression = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const fileName = buffer.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > buffer.length) break;

    if (fileName === "word/document.xml") {
      const payload = buffer.subarray(dataStart, dataEnd);
      if (compression === 0) documentXml = payload.toString("utf8");
      else if (compression === 8) documentXml = zlib.inflateRawSync(payload).toString("utf8");
    } else if (/^word\/(header|footer)\d*\.xml$/i.test(fileName)) {
      hasHeaderFooterRisk = true;
    }

    offset = dataEnd;
  }

  if (!documentXml) {
    throw new Error("Could not extract word/document.xml from DOCX file. The file may be corrupted.");
  }

  const hasTableLayoutRisk = /<w:tbl\b/.test(documentXml);
  const text = documentXml
    .replace(/<\/w:p>/g, "\n")
    .replace(/<\/w:tr>/g, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();

  return {
    text,
    pageCount: Math.max(1, Math.ceil(text.length / 2600)),
    hasHeaderFooterRisk,
    hasTableLayoutRisk,
  };
}

export function extractStructuredSections(text = "") {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const sections = {};
  let currentKey = "personal_contact";
  sections[currentKey] = [];

  for (const line of lines) {
    const cleanHeading = line.replace(/[:\-–]+$/, "").trim();
    const matched = SECTION_PATTERNS.find((sp) => sp.regex.test(cleanHeading));
    if (matched) {
      currentKey = matched.key;
      if (!sections[currentKey]) sections[currentKey] = [];
      continue;
    }
    if (!sections[currentKey]) sections[currentKey] = [];
    sections[currentKey].push(line);
  }

  const structured = {};
  for (const sp of SECTION_PATTERNS) {
    const contentLines = sections[sp.key] || [];
    if (contentLines.length > 0) {
      structured[sp.key] = {
        label: sp.label,
        present: true,
        source_text: contentLines.join("\n").slice(0, 3000),
        line_count: contentLines.length,
      };
    } else {
      structured[sp.key] = {
        label: sp.label,
        present: false,
        source_text: "",
        line_count: 0,
      };
    }
  }

  return structured;
}

export function parseResumeDocument(buffer, originalName = "", mimeType = "") {
  const { format, checksum } = validateResumeFileBuffer(buffer, originalName, mimeType);
  const extracted = format === "PDF" ? extractTextFromPdfBuffer(buffer) : extractTextFromDocxBuffer(buffer);
  const sections = extractStructuredSections(extracted.text);

  const warnings = [];
  let confidence = "HIGH";
  if (!extracted.text || extracted.text.length < 80) {
    confidence = "LOW";
    warnings.push("Low text extraction confidence. Manual review may be required if your resume uses scanned images or complex graphics.");
  } else if (extracted.hasTableLayoutRisk || extracted.hasHeaderFooterRisk) {
    confidence = "MEDIUM";
    warnings.push("Complex tables or header/footer elements detected; verify extracted sections.");
  }

  return {
    format,
    checksum,
    pageCount: extracted.pageCount,
    text: extracted.text,
    sections,
    confidence,
    warnings,
    atsLayoutSignals: {
      hasTableLayoutRisk: extracted.hasTableLayoutRisk,
      hasHeaderFooterRisk: extracted.hasHeaderFooterRisk,
    },
  };
}
