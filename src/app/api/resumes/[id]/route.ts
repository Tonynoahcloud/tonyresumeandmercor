import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { resumes } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { parseResumeText, analyzeATS } from "@/lib/ats";
import { getBrowserSession, withBrowserSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = getBrowserSession(req);
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  try {
    const [row] = await db.select().from(resumes)
      .where(and(eq(resumes.id, id), eq(resumes.ownerId, session.ownerId))).limit(1);
    if (!row) return withBrowserSession(NextResponse.json({ error: "NOT_FOUND" }, { status: 404 }), req, session);
    const { ownerId: _ownerId, ...resume } = row;
    const parsed = parseResumeText(row.rawText);
    const ats = analyzeATS(row.rawText, row.jobDescription || "");
    return withBrowserSession(NextResponse.json({ ok: true, resume, parsed, ats }), req, session);
  } catch (error) {
    console.error("Resume retrieval failed:", error);
    return NextResponse.json({ error: "HISTORY_UNAVAILABLE" }, { status: 503 });
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = getBrowserSession(req);
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  try {
    const deleted = await db.delete(resumes)
      .where(and(eq(resumes.id, id), eq(resumes.ownerId, session.ownerId)))
      .returning({ id: resumes.id });
    const response = deleted.length
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
    return withBrowserSession(response, req, session);
  } catch (error) {
    console.error("Resume deletion failed:", error);
    return NextResponse.json({ error: "HISTORY_UNAVAILABLE" }, { status: 503 });
  }
}
