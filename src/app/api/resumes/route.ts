import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { resumes } from "@/db/schema";
import { desc, eq } from "drizzle-orm";
import { getBrowserSession, withBrowserSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = getBrowserSession(req);
  try {
    const rows = await db.select({
      id: resumes.id,
      fileName: resumes.fileName,
      atsScore: resumes.atsScore,
      optimizedScore: resumes.optimizedScore,
      createdAt: resumes.createdAt,
    }).from(resumes)
      .where(eq(resumes.ownerId, session.ownerId))
      .orderBy(desc(resumes.createdAt))
      .limit(30);
    return withBrowserSession(NextResponse.json({ ok: true, resumes: rows }), req, session);
  } catch (error) {
    console.error("Resume history unavailable:", error);
    return withBrowserSession(NextResponse.json({ ok: false, message: "History is unavailable. Check the database connection and schema." }, { status: 503 }), req, session);
  }
}
