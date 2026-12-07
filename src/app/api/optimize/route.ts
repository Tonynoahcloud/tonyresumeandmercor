import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { resumes } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { optimizeResume, analyzeATS } from "@/lib/ats";
import { MAX_JOB_DESCRIPTION_CHARS, MAX_RESUME_TEXT_CHARS } from "@/lib/limits";
import { getBrowserSession, withBrowserSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const session = getBrowserSession(req);
  try {
    const body = await req.json();
    const rawText = typeof body.rawText === "string" ? body.rawText : "";
    const jobDescription = typeof body.jobDescription === "string" ? body.jobDescription : "";
    const resumeId = typeof body.resumeId === "string" ? body.resumeId : undefined;
    const targetRole = typeof body.targetRole === "string" ? body.targetRole.slice(0, 300) : undefined;

    if (rawText.trim().length < 50) return NextResponse.json({ error: "TOO_SHORT", message: "Resume text is too short to optimize." }, { status: 400 });
    if (rawText.length > MAX_RESUME_TEXT_CHARS || jobDescription.length > MAX_JOB_DESCRIPTION_CHARS) {
      return NextResponse.json({ error: "TEXT_TOO_LONG", message: "Resume or job description is too long." }, { status: 413 });
    }
    if (resumeId && !UUID.test(resumeId)) return NextResponse.json({ error: "NOT_FOUND", message: "Resume not found." }, { status: 404 });

    const { optimized, changes } = optimizeResume(rawText, jobDescription);
    const before = analyzeATS(rawText, jobDescription);
    const after = analyzeATS(optimized, jobDescription);
    let historySaved = false;
    try {
      if (resumeId) {
        const updated = await db.update(resumes)
          .set({ optimizedText: optimized, optimizedScore: after.score, targetRole: targetRole || null, jobDescription: jobDescription || null })
          .where(and(eq(resumes.id, resumeId), eq(resumes.ownerId, session.ownerId)))
          .returning({ id: resumes.id });
        if (!updated.length) return withBrowserSession(NextResponse.json({ error: "NOT_FOUND", message: "Resume not found in this browser." }, { status: 404 }), req, session);
        historySaved = true;
      } else {
        await db.insert(resumes).values({ ownerId: session.ownerId, fileName: "optimized", rawText, atsScore: before.score, jobDescription: jobDescription || null, targetRole: targetRole || null, optimizedText: optimized, optimizedScore: after.score });
        historySaved = true;
      }
    } catch (error) {
      console.error("Optimized resume history save failed:", error);
    }
    return withBrowserSession(NextResponse.json({ ok: true, optimized, changes, before, after, historySaved }), req, session);
  } catch (error) {
    console.error("Optimize error:", error);
    return NextResponse.json({ error: "OPTIMIZE_FAILED", message: "Optimization failed. Please try again." }, { status: 500 });
  }
}
