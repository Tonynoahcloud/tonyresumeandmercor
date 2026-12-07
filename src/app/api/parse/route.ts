import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { resumes } from "@/db/schema";
import { extractPdfText, validateUpload, PdfParseError } from "@/lib/pdf";
import { parseResumeText, analyzeATS } from "@/lib/ats";
import { fetchMercorJobs, matchResumeToJobs } from "@/lib/mercor";
import { MAX_JOB_DESCRIPTION_CHARS, MAX_RESUME_TEXT_CHARS } from "@/lib/limits";
import { getBrowserSession, withBrowserSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const session = getBrowserSession(req);
  try {
    const form = await req.formData();
    const fileValue = form.get("file");
    const file = fileValue && typeof fileValue !== "string" ? fileValue : null;
    const jdValue = form.get("jobDescription");
    const textValue = form.get("text");
    const jobDescription = typeof jdValue === "string" ? jdValue : "";
    const pastedText = typeof textValue === "string" ? textValue : "";

    if (jobDescription.length > MAX_JOB_DESCRIPTION_CHARS || pastedText.length > MAX_RESUME_TEXT_CHARS) {
      return NextResponse.json({ error: "TEXT_TOO_LONG", message: "The resume or job description is too long.", hint: "Shorten the text and try again." }, { status: 413 });
    }

    let rawText = "";
    let fileName: string | null = null;
    let diagnostics: unknown = null;

    if (file) {
      validateUpload({ name: file.name, type: file.type, size: file.size });
      fileName = file.name;
      const result = await extractPdfText(Buffer.from(await file.arrayBuffer()), file.name);
      rawText = result.text;
      diagnostics = result.diagnostics;
    } else if (pastedText.trim().length >= 50) {
      rawText = pastedText.trim();
      fileName = "pasted-text.txt";
      diagnostics = {
        pages: 1,
        chars: rawText.length,
        words: rawText.split(/\s+/).filter(Boolean).length,
        method: "direct text input",
        warnings: ["Used pasted text; no PDF parsing was needed."],
      };
    } else {
      return NextResponse.json({ error: "NO_FILE", message: "Please upload a PDF resume or paste your resume text.", hint: "Choose a PDF or use the Paste text tab." }, { status: 400 });
    }

    if (rawText.length > MAX_RESUME_TEXT_CHARS) {
      return NextResponse.json({ error: "TEXT_TOO_LONG", message: "The extracted PDF text is too long to analyze.", hint: "Upload a shorter resume or paste the relevant sections." }, { status: 413 });
    }

    const parsed = parseResumeText(rawText);
    const ats = analyzeATS(rawText, jobDescription);
    let mercorMatches: ReturnType<typeof matchResumeToJobs> = [];
    try {
      const { jobs } = await fetchMercorJobs();
      mercorMatches = matchResumeToJobs(rawText, jobs, 6);
    } catch (error) {
      console.error("Mercor matching failed:", error);
    }

    // Analysis still works if the database is temporarily unavailable. A null
    // id tells the UI to warn that this particular result was not saved.
    let savedId: string | null = null;
    try {
      const [row] = await db.insert(resumes)
        .values({ ownerId: session.ownerId, fileName, rawText, parsed, atsScore: ats.score, jobDescription: jobDescription || null })
        .returning({ id: resumes.id });
      savedId = row?.id ?? null;
    } catch (error) {
      console.error("Resume history save failed:", error);
    }

    return withBrowserSession(NextResponse.json({ ok: true, id: savedId, rawText, parsed, ats, diagnostics, mercorMatches }), req, session);
  } catch (error) {
    if (error instanceof PdfParseError) {
      return NextResponse.json({ error: error.code, message: error.message, hint: error.hint }, { status: 422 });
    }
    console.error("Parse error:", error);
    return NextResponse.json({ error: "PARSE_FAILED", message: "Something went wrong while parsing your resume.", hint: "Try another PDF export, or paste your resume text directly." }, { status: 500 });
  }
}
