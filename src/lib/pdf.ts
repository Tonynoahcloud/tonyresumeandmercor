// ─── Robust PDF text extraction ──────────────────────────────────────────────
// Fixes the classic Next.js "pdf-parse" failures:
//  • pdf-parse ships a debug/test file that breaks serverless builds
//  • pdfjs-dist requires a manually configured worker
//  • Encrypted / scanned / image-only PDFs silently return empty text
// We use `unpdf` (pdf.js under the hood, zero-config for Node) with layered
// validation, diagnostics, and user-actionable error messages.

import { extractText, getDocumentProxy } from "unpdf";
import { MAX_PDF_BYTES, MAX_PDF_LABEL } from "@/lib/limits";

export interface PdfDiagnostics {
  pages: number;
  chars: number;
  words: number;
  method: string;
  warnings: string[];
}

export interface PdfExtractResult {
  text: string;
  diagnostics: PdfDiagnostics;
}

export class PdfParseError extends Error {
  code: string;
  hint: string;
  constructor(code: string, message: string, hint: string) {
    super(message);
    this.code = code;
    this.hint = hint;
  }
}

const MAX_BYTES = MAX_PDF_BYTES;

export async function extractPdfText(buffer: Buffer, fileName = "resume.pdf"): Promise<PdfExtractResult> {
  const warnings: string[] = [];

  // ── 1. Validate magic bytes (%PDF) ──────────────────────────────────────
  if (buffer.length < 5 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new PdfParseError(
      "NOT_A_PDF",
      `"${fileName}" is not a valid PDF file.`,
      "Upload a real .pdf file. If your resume is a Word doc, export it as PDF first (File → Save As → PDF)."
    );
  }

  // ── 2. Validate size ────────────────────────────────────────────────────
  if (buffer.length > MAX_BYTES) {
    throw new PdfParseError(
      "FILE_TOO_LARGE",
      `File is ${(buffer.length / 1024 / 1024).toFixed(1)} MB — the limit is ${MAX_PDF_LABEL}.`,
      "Compress the PDF (e.g. with Smallpdf) or remove images, then try again."
    );
  }

  // ── 3. Detect encryption ────────────────────────────────────────────────
  const head = buffer.subarray(0, 8192).toString("latin1");
  if (/\/Encrypt\b/.test(head)) {
    throw new PdfParseError(
      "ENCRYPTED_PDF",
      "This PDF is password-protected / encrypted and cannot be read.",
      "Remove the password in your PDF editor (or re-export without protection) and upload again."
    );
  }

  // ── 4. Extract with unpdf ───────────────────────────────────────────────
  let text = "";
  let pages = 0;
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    pages = pdf.numPages;
    const result = await extractText(new Uint8Array(buffer), { mergePages: true });
    text = (result.text || "").trim();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Corrupt / truncated PDFs often throw here
    if (/password|encrypt/i.test(msg)) {
      throw new PdfParseError("ENCRYPTED_PDF", "This PDF is password-protected.", "Remove the password and re-upload.");
    }
    throw new PdfParseError(
      "CORRUPT_PDF",
      `Could not read this PDF (${msg.slice(0, 120)}). It may be corrupted or use an unsupported feature.`,
      "Try opening the PDF in a reader, then re-export / print-to-PDF and upload the new file."
    );
  }

  // ── 5. Normalize whitespace ─────────────────────────────────────────────
  text = text
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const words = text.split(/\s+/).filter(Boolean).length;

  // ── 6. Scanned / image-only PDF detection ───────────────────────────────
  // Very short text with no recognizable structure → likely a scanned image.
  // (A real resume has 100+ words; short-but-structured text is still accepted.)
  const hasStructure = /[\w.+-]+@[\w-]+\.[\w.]+/.test(text) || /\b(experience|education|skills|summary)\b/i.test(text);
  if (words < 10 || (words < 20 && !hasStructure)) {
    throw new PdfParseError(
      "SCANNED_PDF",
      "This PDF appears to be a scanned image with no selectable text layer — there's nothing for the parser to read.",
      "Options: (1) upload the original Word/Google Docs file exported as PDF, (2) run it through a free OCR tool like OCR.space, or (3) paste your resume text directly using the text fallback below."
    );
  }

  if (pages > 10) warnings.push(`This PDF has ${pages} pages — resumes are usually 1–2 pages. Consider trimming it.`);
  if (words < 80) warnings.push("Very little text was extracted. If sections look missing, the PDF may use embedded fonts or a complex layout.");
  if (/�/.test(text)) warnings.push("Some characters could not be decoded (embedded font issue). The analysis may be slightly incomplete.");

  return {
    text,
    diagnostics: { pages, chars: text.length, words, method: "unpdf (pdf.js) — server-side", warnings },
  };
}

export function validateUpload(file: { name: string; type: string; size: number }) {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (ext !== "pdf" && file.type !== "application/pdf") {
    throw new PdfParseError(
      "WRONG_TYPE",
      `Unsupported file type: "${file.name}". Only PDF resumes are accepted.`,
      "Export your resume as PDF, or use the 'Paste text instead' option."
    );
  }
  if (file.size === 0) throw new PdfParseError("EMPTY_FILE", "The file is empty.", "Choose a non-empty PDF file.");
  if (file.size > MAX_BYTES) {
    throw new PdfParseError("FILE_TOO_LARGE", `File is ${(file.size / 1024 / 1024).toFixed(1)} MB — limit is ${MAX_PDF_LABEL}.`, "Compress the PDF or paste your resume text and try again.");
  }
}
